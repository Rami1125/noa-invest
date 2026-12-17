/**
 * נרמול ואימון הזמנות חופשיות מול מילון_לוגיסט + פרופיל לקוח + הצלבת היגיון
 * משתמש בחיבורים הקיימים: loadLogisticsDict, realDeps.loadNotes, loadCustomerIndex/History, geminiRequest.
 */
import { createServerFn } from "@tanstack/react-start";
import { geminiRequest, realDeps, resolveGeminiApiKeys } from "./ai.functions";
import { loadLogisticsDict, type LogisticsDictItem } from "./logistics-dict.server";
import {
  loadCustomerHistory,
  loadCustomerIndex,
  type CustomerSummary,
} from "./customer-history.server";
import { normalizeHebrew } from "./new-order/hebrew-normalize";

export type CustomerProfileKind =
  | "קבלן שלד"
  | "קבלן גמר"
  | "לקוח פרטי"
  | "אתר קבוע"
  | "לא זוהה";

export type TrainingRule = {
  id: string;
  slang: string;
  sku: string; // מק"ט מאומת במילון או "NOT_FOUND"
  note?: string;
};

export type NormalizeOrderInput = {
  message: string;
  customerNo?: string;
  customerQuery?: string;
  trainingRules?: TrainingRule[];
  useAi?: boolean;
};

export type NormalizedOrderLine = {
  lineIndex: number;
  rawLine: string;
  originalName: string;
  quantity: number | null;
  requestedUnit: string;
  status: "matched" | "not_found";
  sku: string | null;
  officialName: string; // "לא נמצא" כאשר status === "not_found"
  category: string;
  dictUnit: string;
  unitWeightKg: number | null;
  totalWeightKg: number | null;
  deposit: string;
  warehouse: string;
  matchSource: "training_rule" | "exact_sku" | "dict_exact" | "dict_slang" | "ai_verified" | "not_found";
  note?: string;
  isComplementary?: boolean;
};

export type CoherenceFlag = {
  severity: "check" | "info";
  title: string;
  detail: string;
};

export type DetectedCustomerProfile = {
  customerNo: string | null;
  customerName: string | null;
  detectionSource: "explicit" | "message_auto" | "none";
  primaryProfile: CustomerProfileKind;
  profileTags: CustomerProfileKind[];
  isFixedSite: boolean;
  fixedSiteAddress: string | null;
  preferredDriver: string | null;
  historyNotesCount: number;
  topHistoricalCategories: string[];
  adaptationNote: string;
};

export type NormalizeOrderResult = {
  engine: "gemini_plus_dict" | "dict_only";
  dictTotalItems: number;
  dictSource: string;
  customerProfile: DetectedCustomerProfile;
  lines: NormalizedOrderLine[];
  coherenceFlags: CoherenceFlag[];
  summary: {
    totalLines: number;
    matchedCount: number;
    notFoundCount: number;
    totalWeightKg: number;
    depositsEstimate: {
      bags60002: number;
      pallets60060: number;
      blocks60006: number;
    };
  };
  formattedText: string;
};

type Rec = Record<string, unknown>;

const HEBREW_QTY_WORDS: Record<string, number> = {
  אחד: 1,
  אחת: 1,
  שני: 2,
  שתי: 2,
  שניים: 2,
  שתיים: 2,
  זוג: 2,
  שלוש: 3,
  שלושה: 3,
  ארבע: 4,
  ארבעה: 4,
  חמש: 5,
  חמישה: 5,
  שש: 6,
  שישה: 6,
  שבע: 7,
  שבעה: 7,
  שמונה: 8,
  תשע: 9,
  תשעה: 9,
  עשר: 10,
  עשרה: 10,
  חצי: 0.5,
};

const UNIT_WORDS = [
  "שק גד",
  "שק גדול",
  "שקים",
  "שק",
  "בלות",
  "בלה",
  "משטחים",
  "משטח",
  "יחידות",
  "יחידה",
  "יח'",
  "יח׳",
  "יח",
  "דליים",
  "דלי",
  "פחים",
  "פח",
  "גלילים",
  "גליל",
  "חבילות",
  "חבילה",
  "קרטונים",
  "קרטון",
  "מטרים",
  "מטר",
  "מ'",
  "טון",
  "ק\"ג",
  "קג",
  "ליטר",
];

const COMPLEMENTARY_RE =
  /נייר טואלט|קפה|נס קפה|סוכר|תה|כוסות|מים מינרלים|בקבוקי מים|שקיות אשפה|כפפות|סבון|מגבונים/;

const SKELETON_RE =
  /מלט|בטון|ברזל|חול|סומסום|כוכר|בלוק|קלקר|רשת|חצץ|אגרגט|כלונס|קורה|טפסנות|60002|60006/;

const FINISH_RE =
  /גבס|ניצב|מסלול|פרופיל|דבק|קרמיקה|רובה|צבע|שליכט|שפכטל|פריימר|סיקה|איטום|זפת|פוליאוריטן|טיח גבס|בורג|דיבל|שיש|גרניט/;

const GREETING_NOISE_RE =
  /^(אהלן|שלום|היי|בוקר טוב|צהריים טובים|ערב טוב|תודה|בבקשה|אחי|ראמי|הראל|נועה|להזמין|הזמנה|דחוף|למחר|להיום|לשעה|בבוקר|בצהריים|אחרי צהריים|לאתר|לכתובת)\b/;

function tokenize(s: string): string[] {
  return normalizeHebrew(s)
    .split(/[\s\-_/.,:;()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/** מילים נרדפות לוגיסטיות נפוצות בעברית לצורך העשרת חיפוש מועמדים מתוך המילון בלבד */
const SLANG_ALIASES: Array<[RegExp, string[]]> = [
  [/מלט\s*שחור|מלט\s*רגיל/, ["מלט אפור", "מלט"]],
  [/בלה|בלות/, ["שק גדול", "שק גד"]],
  [/קלקר/, ["לוחות קלקר", "פוליסטירן"]],
  [/איטונג/, ["בלוק איטונג", "בלוק"]],
  [/גבס\s*ירוק/, ["גבס עמיד מים", "לוח גבס ירוק"]],
  [/גבס\s*אדום|גבס\s*ורוד/, ["גבס חסין אש", "לוח גבס"]],
];

function scoreCandidate(phrase: string, requestedUnit: string, item: LogisticsDictItem, profileKind: CustomerProfileKind): number {
  const normPhrase = normalizeHebrew(phrase);
  if (!normPhrase) return 0;

  if (item.sku === phrase.trim()) return 200;

  const normName = normalizeHebrew(item.name);
  const normKeywords = normalizeHebrew(item.keywords || "");
  const normCat = normalizeHebrew(item.category || "");
  const combined = `${normName} ${normKeywords}`.trim();

  if (normName === normPhrase) return 160;
  if (normKeywords) {
    const kwList = item.keywords
      .split(/[,;|/]+/)
      .map((k) => normalizeHebrew(k))
      .filter(Boolean);
    if (kwList.some((k) => k === normPhrase)) return 150;
  }

  let s = 0;
  if (normName.includes(normPhrase) && normPhrase.length >= 4) s += 110;
  else if (normKeywords.includes(normPhrase) && normPhrase.length >= 4) s += 98;

  const tokens = tokenize(phrase);
  if (!tokens.length) return s;

  // התאמת מספרים קריטיים (למשל 20 בבלוק 20, 50 בניצב 50, 25 במלט 25)
  const numTokens = tokens.filter((t) => /^\d+$/.test(t));
  for (const nt of numTokens) {
    const re = new RegExp(`(^|\\D)${nt}(\\D|$)`);
    if (re.test(normName) || re.test(normKeywords)) s += 26;
    else s -= 28; // מניעת בלבול בין מידה 20 למידה 10 או 50 מול 70
  }

  let hits = 0;
  for (const tok of tokens) {
    if (normName.includes(tok)) {
      hits += 1;
      s += 28;
    } else if (normKeywords.includes(tok)) {
      hits += 1;
      s += 22;
    } else if (normCat.includes(tok)) {
      s += 8;
    }
  }

  // בדיקת סלנג מוכר רק אם עדיין מתאים לשם/מילות המפתח בפועל
  for (const [re, expansions] of SLANG_ALIASES) {
    if (re.test(normPhrase)) {
      for (const exp of expansions) {
        if (combined.includes(normalizeHebrew(exp))) s += 24;
      }
    }
  }

  if (hits === 0) return 0;

  // בונוס קטן להתאמת יחידה או פרופיל (מבלי לאלץ התאמה כשאין חפיפת מילים)
  const normUnit = normalizeHebrew(requestedUnit);
  const normDictUnit = normalizeHebrew(item.unit || "");
  if (normUnit && normDictUnit && (normDictUnit.includes(normUnit) || normUnit.includes(normDictUnit))) {
    s += 10;
  }
  if (profileKind === "קבלן שלד" && SKELETON_RE.test(item.name + " " + item.category)) s += 6;
  if (profileKind === "קבלן גמר" && FINISH_RE.test(item.name + " " + item.category)) s += 6;

  const coverage = hits / tokens.length;
  if (coverage === 1 && tokens.length >= 2) s += 20;
  if (coverage < 0.5 && tokens.length >= 2) s -= 20;

  return s;
}

function findCandidates(
  phrase: string,
  requestedUnit: string,
  items: LogisticsDictItem[],
  profileKind: CustomerProfileKind,
  limit = 6,
): Array<{ item: LogisticsDictItem; score: number }> {
  const scored: Array<{ item: LogisticsDictItem; score: number }> = [];
  for (const it of items) {
    const sc = scoreCandidate(phrase, requestedUnit, it, profileKind);
    if (sc >= 28) scored.push({ item: it, score: sc });
  }
  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "he"));
  return scored.slice(0, limit);
}

/** בדיקת אימות קשיחה: מוודא שהמוצר מהמילון באמת תואם לטקסט המקורי (חוסם ניחושים) */
function isVerifiedMatch(phrase: string, item: LogisticsDictItem): boolean {
  if (item.sku === phrase.trim()) return true;
  const tokens = tokenize(phrase);
  if (!tokens.length) return false;
  const target = normalizeHebrew(`${item.name} ${item.keywords} ${item.sku}`);
  const nonNumTokens = tokens.filter((t) => !/^\d+$/.test(t));
  const numTokens = tokens.filter((t) => /^\d+$/.test(t));

  // אם יש מספר מידה בטקסט (כמו 20 / 50 / 70), חובה שיופיע בפריט המילון
  for (const nt of numTokens) {
    const re = new RegExp(`(^|\\D)${nt}(\\D|$)`);
    if (!re.test(target)) return false;
  }

  // חובה שלפחות מילה משמעותית אחת מהשם המקורי תופיע בשם/מילות מפתח של הפריט במילון
  const hits = nonNumTokens.filter((t) => target.includes(t));
  if (nonNumTokens.length === 0) return numTokens.length > 0 && target.includes(numTokens[0]!);
  if (hits.length === 0) {
    // בדיקת כינויי סלנג מפורשים
    const np = normalizeHebrew(phrase);
    for (const [re, expansions] of SLANG_ALIASES) {
      if (re.test(np) && expansions.some((e) => target.includes(normalizeHebrew(e)))) {
        return true;
      }
    }
    return false;
  }
  return true;
}

function deterministicSplitMessage(message: string): Array<{
  rawLine: string;
  originalName: string;
  quantity: number | null;
  requestedUnit: string;
}> {
  const rawChunks = message
    .replace(/\r/g, "\n")
    .split(/[\n,;•]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  // פיצול חיבורי " ו..." כשיש מספר אחרי "ו" (למשל "30 מלט ו-5 חול")
  const chunks: string[] = [];
  for (const chunk of rawChunks) {
    const splitAnd = chunk.split(/\s+ו(?:-|\s*)(?=\d+\s+)/);
    for (const part of splitAnd) {
      const p = part.trim();
      if (p) chunks.push(p);
    }
  }

  const parsed: Array<{
    rawLine: string;
    originalName: string;
    quantity: number | null;
    requestedUnit: string;
  }> = [];

  for (const rawLine of chunks) {
    let work = rawLine.replace(/^[-*•\d.)\s]+(?=\D)/, "").trim();
    if (!work || (GREETING_NOISE_RE.test(work) && !/\d/.test(work) && work.split(/\s+/).length <= 5)) {
      continue;
    }

    let quantity: number | null = null;
    let requestedUnit = "";

    // כמות מספרית בהתחלה: "30 שקי מלט" / "5 בלות חול"
    let m = work.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
    if (m) {
      quantity = Number(m[1]!.replace(",", "."));
      work = m[2]!.trim();
    } else {
      // כמות מספרית בסוף: "מלט שחור 30"
      m = work.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)$/);
      if (m && !/^(10|15|20|25|50|70|100)$/.test(m[2]!)) {
        quantity = Number(m[2]!.replace(",", "."));
        work = m[1]!.trim();
      } else {
        // כמות במילים: "שני דליים דבק" / "חצי בלה חול"
        const wm = work.match(/^([^\s]+)\s+(.+)$/);
        if (wm && HEBREW_QTY_WORDS[wm[1]!] != null) {
          quantity = HEBREW_QTY_WORDS[wm[1]!]!;
          work = wm[2]!.trim();
        }
      }
    }

    // חילוץ יחידת מידה בתחילת שם המוצר (למשל "בלות חול" -> יחידה "בלה", שם "חול")
    for (const u of UNIT_WORDS) {
      const escaped = u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const reStart = new RegExp(`^${escaped}(?:\\s+של)?\\s+(.+)$`, "i");
      const um = work.match(reStart);
      if (um) {
        requestedUnit = u;
        work = um[1]!.trim();
        break;
      }
    }

    parsed.push({
      rawLine,
      originalName: work || rawLine,
      quantity,
      requestedUnit,
    });
  }

  return parsed;
}

async function resolveCustomerProfile(params: {
  message: string;
  customerNo?: string;
  customerQuery?: string;
  notes: Record<string, unknown>[];
}): Promise<DetectedCustomerProfile> {
  let indexCustomers: CustomerSummary[] = [];
  try {
    indexCustomers = await loadCustomerIndex();
  } catch {
    indexCustomers = [];
  }

  // איחוד רשימת לקוחות גם מהערות GAS החיות (למקרה שאין Service Account)
  const customerMap = new Map<string, { customerNo: string; name: string; address: string; preferredDriver: string }>();
  for (const c of indexCustomers) {
    customerMap.set(c.customerNo, {
      customerNo: c.customerNo,
      name: c.name,
      address: c.address,
      preferredDriver: c.preferredDriver,
    });
  }
  for (const n of params.notes) {
    const no = String(n["customerNo"] || "").trim();
    const name = String(n["customer"] || "").trim();
    if (!no && !name) continue;
    const key = no || name;
    if (!customerMap.has(key)) {
      customerMap.set(key, {
        customerNo: no,
        name: name || no,
        address: String(n["address"] || "").trim(),
        preferredDriver: String(n["driver"] || "").trim(),
      });
    }
  }

  let matchedNo: string | null = null;
  let matchedName: string | null = null;
  let detectionSource: DetectedCustomerProfile["detectionSource"] = "none";

  const explicitNo = String(params.customerNo || "").trim();
  const query = String(params.customerQuery || "").trim();

  if (explicitNo) {
    matchedNo = explicitNo;
    const hit = customerMap.get(explicitNo);
    matchedName = hit?.name || null;
    detectionSource = "explicit";
  } else if (query) {
    const qNorm = normalizeHebrew(query);
    for (const c of customerMap.values()) {
      if (c.customerNo === query || (qNorm.length >= 2 && normalizeHebrew(c.name).includes(qNorm))) {
        matchedNo = c.customerNo || null;
        matchedName = c.name || null;
        detectionSource = "explicit";
        break;
      }
    }
    if (!matchedNo && !matchedName) {
      matchedName = query;
      detectionSource = "explicit";
    }
  } else {
    // זיהוי אוטומטי מתוך הודעת ההזמנה: מס' לקוח / שם לקוח / כתובת אתר קבועה
    const msgNorm = normalizeHebrew(params.message);
    const idCandidates = params.message.match(/\b\d{4,8}\b/g) || [];
    for (const id of idCandidates) {
      if (customerMap.has(id)) {
        const hit = customerMap.get(id)!;
        matchedNo = hit.customerNo || id;
        matchedName = hit.name || null;
        detectionSource = "message_auto";
        break;
      }
    }
    if (detectionSource === "none") {
      let bestLen = 0;
      for (const c of customerMap.values()) {
        const cn = normalizeHebrew(c.name);
        if (cn.length >= 3 && msgNorm.includes(cn) && cn.length > bestLen) {
          bestLen = cn.length;
          matchedNo = c.customerNo || null;
          matchedName = c.name;
          detectionSource = "message_auto";
        }
      }
    }
  }

  if (!matchedNo && !matchedName) {
    return {
      customerNo: null,
      customerName: null,
      detectionSource: "none",
      primaryProfile: "לא זוהה",
      profileTags: [],
      isFixedSite: false,
      fixedSiteAddress: null,
      preferredDriver: null,
      historyNotesCount: 0,
      topHistoricalCategories: [],
      adaptationNote:
        "לא צוין לקוח מזוהה בהודעה — הפירוק מתבצע מול המילון הלוגיסטי באופן כללי. בחרו לקוח או כללו שם/מספר בהודעה להתאמת פרופיל.",
    };
  }

  // איסוף היסטוריה מכל המקורות (Sheet SA + GAS live notes)
  const historyRows: Array<{ address: string; items: string; deposits: string; crane: string; driver: string }> = [];

  if (matchedNo && /^\d{3,10}$/.test(matchedNo)) {
    try {
      const h = await loadCustomerHistory(matchedNo);
      if (!matchedName && h.customer?.name) matchedName = h.customer.name;
      for (const n of h.notes) {
        historyRows.push({
          address: n.address || "",
          items: n.itemsText || "",
          deposits: n.depositsText || "",
          crane: n.craneNotes || "",
          driver: n.driver || "",
        });
      }
    } catch {
      // ממשיכים עם נתוני GAS החיים
    }
  }

  const nameNorm = normalizeHebrew(matchedName || "");
  for (const n of params.notes) {
    const nNo = String(n["customerNo"] || "").trim();
    const nName = normalizeHebrew(String(n["customer"] || ""));
    if ((matchedNo && nNo === matchedNo) || (nameNorm.length >= 3 && nName.includes(nameNorm))) {
      historyRows.push({
        address: String(n["address"] || "").trim(),
        items: String(n["items"] || "").trim(),
        deposits: String(n["depositsText"] || "").trim(),
        crane: String(n["craneNotes"] || "").trim(),
        driver: String(n["driver"] || "").trim(),
      });
    }
  }

  // סיווג פרופיל לפי היסטוריה + תוכן ההודעה
  let skeletonScore = 0;
  let finishScore = 0;
  const addrCount = new Map<string, number>();
  const driverCount = new Map<string, number>();
  const catHints = new Set<string>();

  for (const row of historyRows) {
    const blob = `${row.items} ${row.deposits} ${row.crane}`;
    if (SKELETON_RE.test(blob)) {
      skeletonScore += 2;
      catHints.add("שלד / בטון / אגרגטים");
    }
    if (row.crane.trim()) skeletonScore += 1;
    if (FINISH_RE.test(blob)) {
      finishScore += 2;
      catHints.add("גמר / גבס / דבקים / איטום");
    }
    if (row.address) {
      const aKey = row.address.replace(/\s+/g, " ").trim();
      addrCount.set(aKey, (addrCount.get(aKey) || 0) + 1);
    }
    if (row.driver) {
      driverCount.set(row.driver, (driverCount.get(row.driver) || 0) + 1);
    }
  }

  const msgBlob = params.message;
  if (SKELETON_RE.test(msgBlob)) skeletonScore += 1;
  if (FINISH_RE.test(msgBlob)) finishScore += 1;

  const sortedAddrs = [...addrCount.entries()].sort((a, b) => b[1] - a[1]);
  const topAddr = sortedAddrs[0];
  const isFixedSite = Boolean(
    topAddr && (topAddr[1] >= 3 || (historyRows.length >= 2 && topAddr[1] / historyRows.length >= 0.6)),
  );
  const fixedSiteAddress = isFixedSite ? topAddr![0] : sortedAddrs[0]?.[0] || null;
  const preferredDriver = [...driverCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const profileTags: CustomerProfileKind[] = [];
  let primaryProfile: CustomerProfileKind = "לקוח פרטי";

  if (historyRows.length >= 3 || skeletonScore >= 3 || finishScore >= 3) {
    if (skeletonScore >= finishScore && skeletonScore > 0) {
      primaryProfile = "קבלן שלד";
      profileTags.push("קבלן שלד");
    } else if (finishScore > skeletonScore) {
      primaryProfile = "קבלן גמר";
      profileTags.push("קבלן גמר");
    } else {
      primaryProfile = isFixedSite ? "אתר קבוע" : "לקוח פרטי";
      profileTags.push(primaryProfile);
    }
  } else {
    primaryProfile = skeletonScore > 1 || finishScore > 1
      ? skeletonScore >= finishScore
        ? "קבלן שלד"
        : "קבלן גמר"
      : "לקוח פרטי";
    profileTags.push(primaryProfile);
  }

  if (isFixedSite && !profileTags.includes("אתר קבוע")) {
    profileTags.push("אתר קבוע");
  }

  let adaptationNote = "";
  if (primaryProfile === "קבלן שלד") {
    adaptationNote =
      `פרופיל «קבלן שלד» (${historyRows.length} תעודות היסטוריות): מונחים קצרים כמו "בלה"/"שק"/"בלוק" מותאמים להקשר שלד, פקדונות 60002/60060/60006 ופריקת מנוף.` +
      (isFixedSite && fixedSiteAddress ? ` אתר קבוע: ${fixedSiteAddress}.` : "");
  } else if (primaryProfile === "קבלן גמר") {
    adaptationNote =
      `פרופיל «קבלן גמר» (${historyRows.length} תעודות היסטוריות): דגש על לוחות גבס, מידות פרופילים (50/70/100), דבקים, רובה ואיטום.` +
      (isFixedSite && fixedSiteAddress ? ` אתר קבוע: ${fixedSiteAddress}.` : "");
  } else if (primaryProfile === "אתר קבוע") {
    adaptationNote = `פרופיל «אתר קבוע» (${fixedSiteAddress || "כתובת חוזרת"}, ${historyRows.length} תעודות): בדיקת עקביות מול אספקות קודמות לאתר.`;
  } else {
    adaptationNote =
      `פרופיל «לקוח פרטי» (${historyRows.length} תעודות): הקפדה על יחידות מידה ברורות, הימנעות מקיצורי סלנג לא מפורשים והדגשת פריטים הדורשים בירור.`;
  }

  return {
    customerNo: matchedNo,
    customerName: matchedName,
    detectionSource,
    primaryProfile,
    profileTags,
    isFixedSite,
    fixedSiteAddress,
    preferredDriver,
    historyNotesCount: historyRows.length,
    topHistoricalCategories: [...catHints],
    adaptationNote,
  };
}

function buildCoherenceFlags(
  lines: NormalizedOrderLine[],
  profile: DetectedCustomerProfile,
): CoherenceFlag[] {
  const flags: CoherenceFlag[] = [];

  // 1. פריטים שלא נמצאו במילון
  const notFound = lines.filter((l) => l.status === "not_found");
  if (notFound.length > 0) {
    flags.push({
      severity: "check",
      title: `${notFound.length} פריטים סומנו "לא נמצא" במילון הלוגיסטי`,
      detail: `לא נוחש מק״ט חלופי: ${notFound.map((x) => `«${x.rawLine}»`).join(", ")}. נדרש אימות מול הלקוח/קומקס.`,
    });
  }

  // 2. פריטים משלימים נקודתיים (קפה/סוכר/נייר טואלט) vs כמות חריגה
  for (const l of lines) {
    if (COMPLEMENTARY_RE.test(l.rawLine) || COMPLEMENTARY_RE.test(l.officialName)) {
      const qty = l.quantity ?? 1;
      if (qty > 20) {
        flags.push({
          severity: "check",
          title: `כמות חריגה לפריט משלים (${l.originalName})`,
          detail: `הוזמנו ${qty} יח׳ של «${l.originalName}» בתוך הזמנת חומרי בניין — לוודא שלא מדובר בטעות הקלדה.`,
        });
      } else {
        flags.push({
          severity: "info",
          title: `פריט משלים נקודתי: ${l.originalName}`,
          detail: "קפה / סוכר / נייר טואלט / ציוד שוטף לאתר — סביר בהזמנה, לא חריגה.",
        });
      }
    }
  }

  // 3. הצלבת מידות פרופילי גבס (50 / 70 / 100)
  const matchedNames = lines
    .filter((l) => l.status === "matched")
    .map((l) => `${l.officialName} ${l.rawLine}`);
  const hasStud50 = matchedNames.some((s) => /ניצב.*50|50.*ניצב/.test(s));
  const hasTrack50 = matchedNames.some((s) => /מסלול.*50|50.*מסלול/.test(s));
  const hasStud70 = matchedNames.some((s) => /ניצב.*70|70.*ניצב/.test(s));
  const hasTrack70 = matchedNames.some((s) => /מסלול.*70|70.*מסלול/.test(s));
  if ((hasStud50 && hasTrack70 && !hasTrack50) || (hasStud70 && hasTrack50 && !hasTrack70)) {
    flags.push({
      severity: "check",
      title: "אי־התאמה במידות פרופילי גבס (ניצב מול מסלול)",
      detail: "מופיע שילוב של רוחב 50 עם 70 באותה הזמנה — כדאי לוודא מול הקבלן שלא התערבבו מידות.",
    });
  }

  // 4. בדיקת הלימה מול פרופיל הלקוח
  const hasSkeleton = lines.some((l) => SKELETON_RE.test(`${l.officialName} ${l.category} ${l.rawLine}`));
  const hasFinish = lines.some((l) => FINISH_RE.test(`${l.officialName} ${l.category} ${l.rawLine}`));
  if (profile.primaryProfile === "קבלן שלד" && hasFinish && !hasSkeleton) {
    flags.push({
      severity: "check",
      title: "סטייה מפרופיל הלקוח (קבלן שלד → פריטי גמר)",
      detail: "הלקוח מסווג כקבלן שלד בהיסטוריה, אך ההזמנה כולה פריטי גמר — לוודא שיוך לאתר/לקוח הנכון.",
    });
  }
  if (profile.primaryProfile === "קבלן גמר" && hasSkeleton && !hasFinish) {
    flags.push({
      severity: "check",
      title: "סטייה מפרופיל הלקוח (קבלן גמר → פריטי שלד)",
      detail: "הלקוח מסווג כקבלן גמר בהיסטוריה, אך ההזמנה מכילה חומרי שלד — כדאי לאשר.",
    });
  }

  // 5. אזהרת משקל כולל למשאית
  const totalKg = lines.reduce((s, l) => s + (l.totalWeightKg ?? 0), 0);
  if (totalKg >= 12_000) {
    flags.push({
      severity: "check",
      title: `משקל כולל גבוה (${(totalKg / 1000).toFixed(1)} טון)`,
      detail: "מעל 12 טון — לבדוק התאמת משאית מנוף / חלוקה לשתי הובלות.",
    });
  }

  return flags;
}

export const normalizeOrderWithNoaFn = createServerFn({ method: "POST" })
  .inputValidator((d: NormalizeOrderInput) => {
    const message = String(d?.message || "").trim();
    if (!message) throw new Error("יש להזין טקסט הזמנה לנרמול");
    return {
      message: message.slice(0, 8000),
      customerNo: d?.customerNo ? String(d.customerNo).trim() : undefined,
      customerQuery: d?.customerQuery ? String(d.customerQuery).trim() : undefined,
      trainingRules: Array.isArray(d?.trainingRules) ? d.trainingRules.slice(0, 100) : [],
      useAi: d?.useAi !== false,
    } satisfies NormalizeOrderInput;
  })
  .handler(async ({ data }): Promise<NormalizeOrderResult> => {
    const [dict, notes] = await Promise.all([
      loadLogisticsDict(false),
      realDeps.loadNotes().catch(() => [] as Rec[]),
    ]);

    const dictBySku = new Map<string, LogisticsDictItem>(dict.items.map((it) => [it.sku, it]));
    const rulesBySlang = new Map<string, TrainingRule>();
    for (const r of data.trainingRules || []) {
      const k = normalizeHebrew(r.slang);
      if (k) rulesBySlang.set(k, r);
    }

    const customerProfile = await resolveCustomerProfile({
      message: data.message,
      customerNo: data.customerNo,
      customerQuery: data.customerQuery,
      notes,
    });

    // שלב 1: פיצול בסיסי ומועמדים מתוך מילון_לוגיסט בלבד
    let rawSegments = deterministicSplitMessage(data.message);
    if (!rawSegments.length) {
      rawSegments = [
        {
          rawLine: data.message,
          originalName: data.message,
          quantity: null,
          requestedUnit: "",
        },
      ];
    }

    const segmentCandidates = rawSegments.map((seg) => {
      const cands = findCandidates(
        seg.originalName,
        seg.requestedUnit,
        dict.items,
        customerProfile.primaryProfile,
        6,
      );
      return { ...seg, candidates: cands };
    });

    // שלב 2: Gemini לפירוק/דיוק סלנג קבלנים + הצלבת היגיון (רק מתוך מועמדי מילון_לוגיסט!)
    let engine: NormalizeOrderResult["engine"] = "dict_only";
    type AiLineOut = {
      lineIndex: number;
      rawLine?: string;
      originalName?: string;
      quantity?: number | null;
      requestedUnit?: string;
      status?: "matched" | "not_found";
      sku?: string | null;
      note?: string;
      isComplementary?: boolean;
    };
    type AiResponse = {
      lines?: AiLineOut[];
      coherenceFlags?: CoherenceFlag[];
    };

    let aiResult: AiResponse | null = null;
    if (data.useAi && resolveGeminiApiKeys().length > 0) {
      try {
        const promptPayload = {
          customerProfile: {
            name: customerProfile.customerName,
            no: customerProfile.customerNo,
            primaryProfile: customerProfile.primaryProfile,
            tags: customerProfile.profileTags,
            fixedSite: customerProfile.fixedSiteAddress,
          },
          rawMessage: data.message,
          trainingRules: (data.trainingRules || []).map((r) => ({
            slang: r.slang,
            sku: r.sku,
            note: r.note,
          })),
          preSplitSegments: segmentCandidates.map((s, idx) => ({
            lineIndex: idx,
            rawLine: s.rawLine,
            originalName: s.originalName,
            quantity: s.quantity,
            requestedUnit: s.requestedUnit,
            dictionaryCandidates: s.candidates.map((c) => ({
              sku: c.item.sku,
              officialName: c.item.name,
              category: c.item.category,
              unit: c.item.unit,
              keywords: c.item.keywords,
              weightKg: c.item.weightKg,
              deposit: c.item.deposit,
            })),
          })),
        };

        const sys = `את נועה AI במצב אימון ונרמול הזמנות של ח. סבן חומרי בניין.
משימתך בלבד:
1. לפרק את הודעת ההזמנה לשורות פריטים (כמות, יחידת מידה, שם מקורי) ולהתאים כל שורה למק״ט מתוך dictionaryCandidates בלבד (שהגיעו ישירות מטאב מילון_לוגיסט).
2. כלל "לא נמצא" קשיח: אם אף מועמד ב-dictionaryCandidates לא תואם בוודאות את המוצר שביקש הלקוח — אסור לנחש, אסור לעגל למידה אחרת ואסור להחליף במק״ט דומה. חובה להחזיר status: "not_found" ו-sku: null.
3. הצלבת היגיון מוצרים: בדקי סבירות בין הפריטים בהזמנה. פריטים משלימים קטנים כמו נייר טואלט, קפה או סוכר סבירים כפריט נקודתי לאתר (סמני isComplementary: true והערה רגועה), אך שילוב חריג או סותר ידליק דגל קצר תחת coherenceFlags (severity: "check").
4. התאימי הערות קריאה קצרות לפרופיל הלקוח (${customerProfile.primaryProfile}).
החזירי JSON תקני בלבד לפי המבנה:
{
  "lines": [{ "lineIndex": 0, "rawLine": "...", "originalName": "...", "quantity": 10, "requestedUnit": "שק", "status": "matched" | "not_found", "sku": "10002" | null, "note": "...", "isComplementary": false }],
  "coherenceFlags": [{ "severity": "check" | "info", "title": "...", "detail": "..." }]
}`;

        const rawAi = await geminiRequest(
          {
            systemInstruction: { parts: [{ text: sys }] },
            contents: [{ role: "user", parts: [{ text: JSON.stringify(promptPayload) }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 2048,
              responseMimeType: "application/json",
            },
          },
          Date.now() + 25_000,
        );

        const aiText = (
          (rawAi["candidates"] as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined)?.[0]?.content?.parts?.[0]?.text || ""
        ).trim();
        if (aiText) {
          aiResult = JSON.parse(aiText) as AiResponse;
          engine = "gemini_plus_dict";
        }
      } catch (e) {
        console.warn("[order-normalizer] Gemini fallback to dict_only:", e instanceof Error ? e.message : e);
      }
    }

    // שלב 3: אימות קשיח בקוד והידרציה ממילון_לוגיסט
    const finalLines: NormalizedOrderLine[] = [];
    const sourceSegments =
      aiResult?.lines?.length && aiResult.lines.length >= segmentCandidates.length
        ? aiResult.lines
        : segmentCandidates.map((s, idx) => ({
            lineIndex: idx,
            rawLine: s.rawLine,
            originalName: s.originalName,
            quantity: s.quantity,
            requestedUnit: s.requestedUnit,
          }));

    sourceSegments.forEach((seg, idx) => {
      const pre = segmentCandidates[seg.lineIndex ?? idx];
      const rawLine = String(seg.rawLine || pre?.rawLine || "").trim();
      const originalName = String(seg.originalName || pre?.originalName || rawLine).trim();
      const quantity =
        typeof seg.quantity === "number" && Number.isFinite(seg.quantity)
          ? seg.quantity
          : (pre?.quantity ?? null);
      const requestedUnit = String(seg.requestedUnit || pre?.requestedUnit || "").trim();
      const isComplementary =
        Boolean((seg as AiLineOut).isComplementary) || COMPLEMENTARY_RE.test(originalName);

      // בדיקת כלל אימון ידני (בעדיפות ראשונה!)
      const ruleHit =
        rulesBySlang.get(normalizeHebrew(originalName)) ||
        rulesBySlang.get(normalizeHebrew(rawLine));

      if (ruleHit) {
        if (ruleHit.sku === "NOT_FOUND") {
          finalLines.push({
            lineIndex: idx,
            rawLine,
            originalName,
            quantity,
            requestedUnit,
            status: "not_found",
            sku: null,
            officialName: "לא נמצא",
            category: "—",
            dictUnit: "—",
            unitWeightKg: null,
            totalWeightKg: null,
            deposit: "—",
            warehouse: "—",
            matchSource: "training_rule",
            note: ruleHit.note || "סומן 'לא נמצא' בכלל אימון",
            isComplementary,
          });
          return;
        }
        const dictItem = dictBySku.get(ruleHit.sku);
        if (dictItem) {
          const totalWeightKg =
            dictItem.weightKg != null && quantity != null
              ? Math.round(dictItem.weightKg * quantity * 100) / 100
              : null;
          finalLines.push({
            lineIndex: idx,
            rawLine,
            originalName,
            quantity,
            requestedUnit,
            status: "matched",
            sku: dictItem.sku,
            officialName: dictItem.name,
            category: dictItem.category || "—",
            dictUnit: dictItem.unit || requestedUnit || "—",
            unitWeightKg: dictItem.weightKg,
            totalWeightKg,
            deposit: dictItem.deposit || "ללא",
            warehouse: dictItem.warehouse || "—",
            matchSource: "training_rule",
            note: ruleHit.note || "התאמה לפי כלל אימון",
            isComplementary,
          });
          return;
        }
      }

      // בדיקת בחירת AI או בחירה דטרמיניסטית קשיחה
      const aiSku = (seg as AiLineOut).sku ? String((seg as AiLineOut).sku).trim() : null;
      const aiStatus = (seg as AiLineOut).status;

      let chosenItem: LogisticsDictItem | null = null;
      let matchSource: NormalizedOrderLine["matchSource"] = "not_found";

      if (engine === "gemini_plus_dict" && aiStatus !== "not_found" && aiSku) {
        const candidate = dictBySku.get(aiSku);
        if (candidate && isVerifiedMatch(originalName, candidate)) {
          chosenItem = candidate;
          matchSource = candidate.sku === originalName ? "exact_sku" : "ai_verified";
        }
      }

      if (!chosenItem && engine === "dict_only") {
        const cands =
          pre?.candidates ??
          findCandidates(originalName, requestedUnit, dict.items, customerProfile.primaryProfile, 3);
        const top = cands[0];
        if (top && top.score >= 70 && isVerifiedMatch(originalName, top.item)) {
          chosenItem = top.item;
          matchSource =
            top.score >= 190
              ? "exact_sku"
              : top.score >= 145
                ? "dict_exact"
                : "dict_slang";
        }
      }

      if (!chosenItem) {
        // כלל "לא נמצא" קשיח — ללא ניחוש וללא החלפה במק"ט אחר
        finalLines.push({
          lineIndex: idx,
          rawLine,
          originalName,
          quantity,
          requestedUnit,
          status: "not_found",
          sku: null,
          officialName: "לא נמצא",
          category: "—",
          dictUnit: "—",
          unitWeightKg: null,
          totalWeightKg: null,
          deposit: "—",
          warehouse: "—",
          matchSource: "not_found",
          note: "לא נמצא או לא מאומת במילון_לוגיסט",
          isComplementary,
        });
        return;
      }

      const totalWeightKg =
        chosenItem.weightKg != null && quantity != null
          ? Math.round(chosenItem.weightKg * quantity * 100) / 100
          : null;

      finalLines.push({
        lineIndex: idx,
        rawLine,
        originalName,
        quantity,
        requestedUnit,
        status: "matched",
        sku: chosenItem.sku,
        officialName: chosenItem.name,
        category: chosenItem.category || "—",
        dictUnit: chosenItem.unit || requestedUnit || "—",
        unitWeightKg: chosenItem.weightKg,
        totalWeightKg,
        deposit: chosenItem.deposit || "ללא",
        warehouse: chosenItem.warehouse || "—",
        matchSource,
        note: (seg as AiLineOut).note,
        isComplementary,
      });
    });

    // שלב 4: הצלבת היגיון מוצרים (קוד + תוספת AI ללא כפילויות)
    const deterministicFlags = buildCoherenceFlags(finalLines, customerProfile);
    const seenTitles = new Set(deterministicFlags.map((f) => f.title));
    const mergedFlags = [...deterministicFlags];
    for (const af of aiResult?.coherenceFlags || []) {
      if (!af?.title || !af?.detail) continue;
      if (!seenTitles.has(af.title)) {
        seenTitles.add(af.title);
        mergedFlags.push({
          severity: af.severity === "check" ? "check" : "info",
          title: String(af.title),
          detail: String(af.detail),
        });
      }
    }

    // שלב 5: סיכום כמויות, משקלים ופקדונות
    let totalWeightKg = 0;
    let bags60002 = 0;
    let cementSacks = 0;
    let blocks = 0;

    for (const l of finalLines) {
      if (l.totalWeightKg != null) totalWeightKg += l.totalWeightKg;
      if (l.status !== "matched" || !l.quantity) continue;
      const qty = Math.max(0, l.quantity);
      if (l.deposit.includes("60002") || /שק גד|בלה/.test(l.dictUnit)) {
        bags60002 += qty;
      }
      if (l.sku === "10002" || /מלט|דבק|טיח/.test(l.officialName)) {
        cementSacks += qty;
      }
      if (/בלוק/.test(l.officialName)) {
        blocks += qty;
      }
    }

    const matchedCount = finalLines.filter((l) => l.status === "matched").length;
    const notFoundCount = finalLines.length - matchedCount;
    const depositsEstimate = {
      bags60002,
      pallets60060: Math.ceil(cementSacks / 40),
      blocks60006: Math.ceil(blocks / 75),
    };

    const headerCust = customerProfile.customerName
      ? `${customerProfile.customerName}${customerProfile.customerNo ? ` (#${customerProfile.customerNo})` : ""} — ${customerProfile.profileTags.join(" · ")}`
      : "לקוח לא זוהה";

    const linesText = finalLines
      .map((l, i) =>
        l.status === "matched"
          ? `${i + 1}. [✓] ${l.sku} | ${l.officialName} | ${l.quantity ?? "?"} ${l.dictUnit} | מקור: "${l.rawLine}"`
          : `${i + 1}. [לא נמצא] מקור: "${l.rawLine}"`,
      )
      .join("\n");

    const flagsText = mergedFlags.length
      ? `\n\nהצלבת היגיון:\n${mergedFlags.map((f) => `• [${f.severity === "check" ? "בדיקה" : "מידע"}] ${f.title}: ${f.detail}`).join("\n")}`
      : "";

    const formattedText =
      `פרופיל לקוח: ${headerCust}\n` +
      `שורות (${matchedCount} מאומתות / ${notFoundCount} לא נמצא):\n` +
      `${linesText}` +
      `\nמשקל משוער: ${Math.round(totalWeightKg)} ק״ג` +
      flagsText;

    return {
      engine,
      dictTotalItems: dict.total,
      dictSource: dict.source,
      customerProfile,
      lines: finalLines,
      coherenceFlags: mergedFlags,
      summary: {
        totalLines: finalLines.length,
        matchedCount,
        notFoundCount,
        totalWeightKg: Math.round(totalWeightKg * 100) / 100,
        depositsEstimate,
      },
      formattedText,
    };
  });
