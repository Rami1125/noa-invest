/**
 * נרמול ואימון הזמנות חופשיות מול מלוא מילון_לוגיסט / מילון_לוגיסטי + פרופיל לקוח + הצלבת היגיון
 * משתמש בחיבורים הקיימים: loadLogisticsDict, realDeps.loadNotes, loadCustomerIndex/History, geminiRequest.
 * ללא הגבלת 33 פריטים וללא גרירת פריטים מהיסטוריית הצ'אט.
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
import { AGGREGATE_BALE_SKUS, WEIGHT_LIMITS } from "./new-order/types";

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

export type CloseSuggestion = {
  sku: string;
  officialName: string;
  category: string;
  unit: string;
  warehouse: string;
  driverTruck: string;
  weightKg: number | null;
  deposit: string;
  reason: string;
};

export type DepositCodeStrict = "60002" | "60060" | "60006" | "60004" | "";

export type NormalizedOrderLine = {
  lineIndex: number;
  rawLine: string;
  originalName: string;
  quantity: number | null;
  requestedUnit: string;
  status: "matched" | "not_found";
  sku: string | null;
  officialName: string; // "❌ לא נמצא" כאשר status === "not_found"
  category: string;
  dictUnit: string;
  unitWeightKg: number | null;
  totalWeightKg: number | null;
  deposit: string;
  depositCode: DepositCodeStrict;
  depositUnits: number;
  depositRuleNote: string;
  warehouse: string;
  driverTruck: string;
  matchSource: "training_rule" | "exact_sku" | "dict_exact" | "dict_slang" | "ai_verified" | "not_found";
  note?: string;
  isComplementary?: boolean;
  closeSuggestions: CloseSuggestion[];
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
  depositExempt: boolean;
  depositExemptReason: string | null;
  historyNotesCount: number;
  topHistoricalCategories: string[];
  adaptationNote: string;
};

export type NormalizeOrderResult = {
  engine: "gemini_plus_dict" | "dict_only";
  dictTotalItems: number;
  dictCategoriesCount: number;
  dictSource: string;
  memoryRulesLoaded?: number;
  customerProfile: DetectedCustomerProfile;
  lines: NormalizedOrderLine[];
  coherenceFlags: CoherenceFlag[];
  summary: {
    totalLines: number;
    matchedCount: number;
    notFoundCount: number;
    totalWeightKg: number;
    totalWeightTons: number;
    missingWeightLines: number;
    recommendedWarehouse: string;
    recommendedDriver: string;
    recommendedTruck: string;
    truckReason: string;
    depositsEstimate: {
      bags60002: number;
      pallets60060: number;
      blocks60006: number;
      drums60004: number;
      exempt: boolean;
    };
  };
  confirmationQuestion: string;
  formattedText: string;
};

type Rec = Record<string, unknown>;

const BIG_BAG_60002_SKUS = new Set<string>([
  ...AGGREGATE_BALE_SKUS.map(String),
  "11501",
  "11506",
  "11511",
  "11540",
  "11551",
  "11570",
]);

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
  "שקי",
  "שק",
  "בלות",
  "בלה",
  "משטחים",
  "משטחי",
  "משטח",
  "יחידות",
  "יחידה",
  "יח'",
  "יח׳",
  "יח",
  "לוחות",
  "לוח",
  "דליים",
  "דליי",
  "דלי",
  "פחים",
  "פחי",
  "פח",
  "חביות",
  "חבית",
  "גלילים",
  "גלילי",
  "גליל",
  "חבילות",
  "חבילת",
  "חבילה",
  "קרטונים",
  "קרטון",
  "מטרים",
  "מטר",
  "מ'",
  "מ׳",
  "טון",
  "ק\"ג",
  "ק״ג",
  "קג",
  "ליטר",
];

const COMPLEMENTARY_RE =
  /נייר טואלט|קפה|נס קפה|סוכר|תה|כוסות|מים מינרלים|בקבוקי מים|שקיות אשפה|כפפות|סבון|מגבונים/;

const SKELETON_RE =
  /מלט|בטון|ברזל|חול|סומסום|שומשום|כוכר|בלוק|קלקר|רשת|חצץ|אגרגט|כלונס|קורה|טפסנות|60002|60006/;

const FINISH_RE =
  /גבס|ניצב|מסלול|פרופיל|דבק|קרמיקה|רובה|צבע|שליכט|שפכטל|פריימר|סיקה|איטום|זפת|פוליאוריטן|טיח גבס|בורג|דיבל|שיש|גרניט/;

const GREETING_NOISE_RE =
  /^(אהלן|שלום|היי|בוקר טוב|צהריים טובים|ערב טוב|תודה|בבקשה|אחי|ראמי|הראל|נועה|להזמין|הזמנה|דחוף|למחר|להיום|לשעה|בבוקר|בצהריים|אחרי צהריים|לאתר|לכתובת)\b/;

type UnitFamily =
  | "big_bag"
  | "sack"
  | "pallet"
  | "unit"
  | "bucket"
  | "drum"
  | "roll"
  | "pack"
  | "meter"
  | "weight"
  | "liter"
  | "unknown";

function unitFamilyOf(rawUnit: string): UnitFamily {
  const u = normalizeHebrew(rawUnit);
  if (!u) return "unknown";
  if (/שק\s*גד|בל(?:ה|ות)/.test(u)) return "big_bag";
  if (/שק(?:י|ים)?/.test(u)) return "sack";
  if (/משטח(?:י|ים)?/.test(u)) return "pallet";
  if (/חבית|חביות/.test(u)) return "drum";
  if (/גליל(?:י|ים)?/.test(u)) return "roll";
  if (/דלי(?:י|ים)?|פח(?:י|ים)?|מיכל|גלון/.test(u)) return "bucket";
  if (/חביל(?:ה|ות|ת)|קרטון(?:ים)?|אריז(?:ה|ות)|מארז/.test(u)) return "pack";
  if (/מטר(?:ים)?|^מ$/.test(u)) return "meter";
  if (/טון|קג|קילוגרם/.test(u)) return "weight";
  if (/ליטר/.test(u)) return "liter";
  if (/יח(?:ידה|ידות)?|לוח(?:ות)?|בלוק(?:ים)?|מוט|צינור/.test(u)) return "unit";
  return "unknown";
}

function areUnitsCompatible(
  requestedUnit: string,
  item: LogisticsDictItem,
): { ok: boolean; reason?: string } {
  const reqTrim = requestedUnit.trim();
  if (!reqTrim) return { ok: true };

  const dictUnitTrim = (item.unit || "").trim();
  if (!dictUnitTrim) return { ok: true };

  const reqFam = unitFamilyOf(reqTrim);
  const dictFam = unitFamilyOf(dictUnitTrim);

  if (reqFam === "unknown" || dictFam === "unknown") {
    const nReq = normalizeHebrew(reqTrim);
    const nDict = normalizeHebrew(dictUnitTrim);
    return nDict.includes(nReq) || nReq.includes(nDict)
      ? { ok: true }
      : {
          ok: false,
          reason: `יחידת המידה המבוקשת («${reqTrim}») אינה תואמת ליחידה במילון («${dictUnitTrim}») ללא אישור מפורש`,
        };
  }

  if (reqFam === dictFam) return { ok: true };

  // בלה / שק גדול תואם ל-60002 או שמילות המפתח מציינות בלה
  if (
    reqFam === "big_bag" &&
    (item.deposit.includes("60002") ||
      BIG_BAG_60002_SKUS.has(item.sku) ||
      /שק\s*גד|בל(?:ה|ות)/.test(normalizeHebrew(`${item.name} ${item.keywords}`)))
  ) {
    return { ok: true };
  }

  // חבית תואם 60004
  if (
    reqFam === "drum" &&
    (item.deposit.includes("60004") || /חבית/.test(normalizeHebrew(`${item.name} ${item.keywords}`)))
  ) {
    return { ok: true };
  }

  // כרטיס מילון הוא "יח'" ובשטח הזמינו בלוח/בלוק (נחשב "unit"), אבל לא גליל/פח/מטר/טון/משטח
  if (reqFam === "unit" && dictFam === "unit") return { ok: true };

  // דלי מול פח זהים באותה משפחה ("bucket"), אך גליל מול שק/פח מול שק/מטר מול יחידה/משטח מול שק אינם מאושרים אוטומטית
  return {
    ok: false,
    reason: `יחידת המידה בהודעה («${reqTrim}») אינה תואמת ליחידה במילון («${dictUnitTrim}») ואין אישור מפורש`,
  };
}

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
  [/סומסום|שומשום/, ["סומסום", "שומשום", "חצץ"]],
  [/קלקר/, ["לוחות קלקר", "פוליסטירן", "קל קר"]],
  [/איטונג/, ["בלוק איטונג", "בלוק"]],
  [/גבס\s*ירוק/, ["גבס עמיד מים", "לוח גבס ירוק"]],
  [/גבס\s*אדום|גבס\s*ורוד/, ["גבס חסין אש", "לוח גבס"]],
];

function scoreCandidate(
  phrase: string,
  requestedUnit: string,
  item: LogisticsDictItem,
  profileKind: CustomerProfileKind,
): number {
  const normPhrase = normalizeHebrew(phrase);
  if (!normPhrase) return 0;

  if (item.sku === phrase.trim()) return 200;

  const normName = normalizeHebrew(item.name);
  const normKeywords = normalizeHebrew(item.keywords || "");
  const normCat = normalizeHebrew(item.category || "");
  const combined = `${normName} ${normKeywords}`.trim();

  if (normName === normPhrase) return 165;
  if (normKeywords) {
    const kwList = item.keywords
      .split(/[,;|/]+/)
      .map((k) => normalizeHebrew(k))
      .filter(Boolean);
    if (kwList.some((k) => k === normPhrase)) return 155;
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
    if (re.test(normName) || re.test(normKeywords)) s += 28;
    else s -= 30;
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

  for (const [re, expansions] of SLANG_ALIASES) {
    if (re.test(normPhrase)) {
      for (const exp of expansions) {
        if (combined.includes(normalizeHebrew(exp))) s += 24;
      }
    }
  }

  if (hits === 0) return 0;

  if (requestedUnit.trim()) {
    const uChk = areUnitsCompatible(requestedUnit, item);
    s += uChk.ok ? 12 : -15;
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
  limit = 15,
  minScore = 24,
): Array<{ item: LogisticsDictItem; score: number }> {
  const scored: Array<{ item: LogisticsDictItem; score: number }> = [];
  for (const it of items) {
    const sc = scoreCandidate(phrase, requestedUnit, it, profileKind);
    if (sc >= minScore) scored.push({ item: it, score: sc });
  }
  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "he"));
  return scored.slice(0, limit);
}

/** בדיקת אימות קשיחה: מוודא שהמוצר + המפרט + היחידה מהמילון תואמים לטקסט המקורי (חוסם ניחושים) */
function verifyStrictMatch(
  phrase: string,
  requestedUnit: string,
  item: LogisticsDictItem,
): { ok: boolean; failReason?: string } {
  if (item.sku === phrase.trim()) {
    const u = areUnitsCompatible(requestedUnit, item);
    return u.ok ? { ok: true } : { ok: false, failReason: u.reason };
  }

  const tokens = tokenize(phrase);
  if (!tokens.length) return { ok: false, failReason: "חסרים מונחים לזיהוי מוצר" };
  const target = normalizeHebrew(`${item.name} ${item.keywords} ${item.sku}`);
  const nonNumTokens = tokens.filter((t) => !/^\d+$/.test(t));
  const numTokens = tokens.filter((t) => /^\d+$/.test(t));

  for (const nt of numTokens) {
    const re = new RegExp(`(^|\\D)${nt}(\\D|$)`);
    if (!re.test(target)) {
      return { ok: false, failReason: `המידה/מפרט «${nt}» אינה מופיעה בכרטיס הפריט במילון` };
    }
  }

  const hits = nonNumTokens.filter((t) => target.includes(t));
  let lexicalOk = false;
  if (nonNumTokens.length === 0) {
    lexicalOk = numTokens.length > 0 && target.includes(numTokens[0]!);
  } else if (hits.length > 0) {
    // אם בביטוי יש 2+ מילות תוכן (למשל "יריעה מיוחדת כחולה"), לא מספיק פגיעה אקראית במילה אחת חלשה
    lexicalOk = nonNumTokens.length >= 3 ? hits.length >= 2 : true;
  } else {
    const np = normalizeHebrew(phrase);
    for (const [re, expansions] of SLANG_ALIASES) {
      if (re.test(np) && expansions.some((e) => target.includes(normalizeHebrew(e)))) {
        lexicalOk = true;
        break;
      }
    }
  }

  if (!lexicalOk) {
    return { ok: false, failReason: "אין התאמה מאומתת בשם או בסלנג במילון הלוגיסטי" };
  }

  const unitCheck = areUnitsCompatible(requestedUnit, item);
  if (!unitCheck.ok) {
    return { ok: false, failReason: unitCheck.reason };
  }

  return { ok: true };
}

function buildCloseSuggestions(
  phrase: string,
  requestedUnit: string,
  items: LogisticsDictItem[],
  profileKind: CustomerProfileKind,
  extraCandidate?: { item: LogisticsDictItem; reason: string } | null,
): CloseSuggestion[] {
  const seen = new Set<string>();
  const out: CloseSuggestion[] = [];

  if (extraCandidate) {
    seen.add(extraCandidate.item.sku);
    out.push({
      sku: extraCandidate.item.sku,
      officialName: extraCandidate.item.name,
      category: extraCandidate.item.category || "—",
      unit: extraCandidate.item.unit || "—",
      warehouse: extraCandidate.item.warehouse || "—",
      driverTruck: extraCandidate.item.driverTruck || "—",
      weightKg: extraCandidate.item.weightKg,
      deposit: extraCandidate.item.deposit || "ללא",
      reason: extraCandidate.reason,
    });
  }

  // מחפשים בכל המילון כדי להציג עד 4 הצעות קרובות לאישור ראמי
  const cands = findCandidates(phrase, "", items, profileKind, 5, 22);
  for (const c of cands) {
    if (seen.has(c.item.sku)) continue;
    seen.add(c.item.sku);
    const uCheck = areUnitsCompatible(requestedUnit, c.item);
    out.push({
      sku: c.item.sku,
      officialName: c.item.name,
      category: c.item.category || "—",
      unit: c.item.unit || "—",
      warehouse: c.item.warehouse || "—",
      driverTruck: c.item.driverTruck || "—",
      weightKg: c.item.weightKg,
      deposit: c.item.deposit || "ללא",
      reason: uCheck.ok
        ? "אפשרות קרובה במילון — לאישור ראמי"
        : uCheck.reason || "התאמה חלקית במילון — יחידה שונה",
    });
    if (out.length >= 4) break;
  }

  return out;
}

function normalizeUnitLabel(u: string): string {
  const t = u.trim();
  if (/^שקי$/.test(t)) return "שק";
  if (/^משטחי$/.test(t)) return "משטח";
  if (/^דליי$/.test(t)) return "דלי";
  if (/^פחי$/.test(t)) return "פח";
  if (/^גלילי$/.test(t)) return "גליל";
  if (/^חבילת$/.test(t)) return "חבילה";
  return t;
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

    let m = work.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
    if (m) {
      quantity = Number(m[1]!.replace(",", "."));
      work = m[2]!.trim();
    } else {
      m = work.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)$/);
      if (m && !/^(10|15|20|25|50|70|100)$/.test(m[2]!)) {
        quantity = Number(m[2]!.replace(",", "."));
        work = m[1]!.trim();
      } else {
        const wm = work.match(/^([^\s]+)\s+(.+)$/);
        if (wm && HEBREW_QTY_WORDS[wm[1]!] != null) {
          quantity = HEBREW_QTY_WORDS[wm[1]!]!;
          work = wm[2]!.trim();
        }
      }
    }

    for (const u of UNIT_WORDS) {
      const escaped = u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const reStart = new RegExp(`^${escaped}(?:\\s+של)?\\s+(.+)$`, "i");
      const um = work.match(reStart);
      if (um) {
        requestedUnit = normalizeUnitLabel(u);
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

function classifyLineDeposit(
  item: LogisticsDictItem,
  quantity: number | null,
  depositExempt: boolean,
): {
  depositCode: DepositCodeStrict;
  depositUnits: number;
  depositRuleNote: string;
} {
  const qty = quantity != null && quantity > 0 ? quantity : 0;
  const depText = `${item.deposit || ""} ${item.depositCategory || ""}`.trim();
  const unitNorm = normalizeHebrew(item.unit || "");
  const nameAndCat = `${item.name} ${item.category} ${item.keywords}`;

  let depositCode: DepositCodeStrict = "";
  let rawUnits = 0;
  let ruleNote = "ללא פקדון במילון";

  // 1. בלה / שק גדול (60002) — יחס 1:1
  if (
    depText.includes("60002") ||
    BIG_BAG_60002_SKUS.has(item.sku) ||
    /שק\s*גד|בלה|בלות/.test(`${depText} ${unitNorm}`)
  ) {
    depositCode = "60002";
    rawUnits = Math.ceil(qty);
    ruleNote = `בלה / שק גדול 60002 (1:1${BIG_BAG_60002_SKUS.has(item.sku) ? " · מק״ט אגרגט" : ""})`;
  }
  // 2. משטח בלוקים (60006) — תקן 75 / 100 / 150 יח' למשטח לפי מק"ט/מילון
  else if (
    depText.includes("60006") ||
    (/בלוק/.test(depText) && /משטח/.test(depText))
  ) {
    depositCode = "60006";
    if (/משטח/.test(unitNorm)) {
      rawUnits = Math.ceil(qty);
      ruleNote = "משטח בלוקים 60006 (1:1 לפי משטח במילון)";
    } else {
      let std = item.palletStd && item.palletStd > 0 ? item.palletStd : 75;
      if (!item.palletStd) {
        if (/(?:\b7\b|\b10\b|10\s*ס|7\s*ס)/.test(nameAndCat)) std = 150;
        else if (/(?:\b12\b|\b15\b|15\s*ס|איטונג)/.test(nameAndCat)) std = 100;
        else std = 75;
      }
      rawUnits = qty > 0 ? Math.ceil(qty / std) : 0;
      ruleNote = `משטח בלוקים 60006 (תקן ${std} יח׳ למשטח)`;
    }
  }
  // 3. משטח סבן (60060) — לפי תקן המשטח במילון (ברירת מחדל 40 שקים למשטח, עיגול כלפי מעלה)
  else if (
    depText.includes("60060") ||
    /משטח\s*סבן/.test(depText)
  ) {
    depositCode = "60060";
    if (/משטח/.test(unitNorm)) {
      rawUnits = Math.ceil(qty);
      ruleNote = "משטח סבן 60060 (1:1 לפי משטח במילון)";
    } else {
      const std = item.palletStd && item.palletStd > 0 ? item.palletStd : 40;
      rawUnits = qty > 0 ? Math.ceil(qty / std) : 0;
      ruleNote = `משטח סבן 60060 (תקן ${std} למשטח · עיגול מעלה)`;
    }
  }
  // 4. חבית (60004)
  else if (
    depText.includes("60004") ||
    /חבית/.test(`${depText} ${unitNorm}`)
  ) {
    depositCode = "60004";
    rawUnits = Math.ceil(qty);
    ruleNote = "חבית 60004 (1:1 לפי סיווג במילון)";
  }

  if (depositCode && depositExempt) {
    return {
      depositCode,
      depositUnits: 0,
      depositRuleNote: `${ruleNote} · פטור פקדונות ללקוח (0 חיוב במקום ${rawUnits})`,
    };
  }

  return {
    depositCode,
    depositUnits: rawUnits,
    depositRuleNote: ruleNote,
  };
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

  const customerMap = new Map<
    string,
    { customerNo: string; name: string; address: string; preferredDriver: string }
  >();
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
      depositExempt: false,
      depositExemptReason: null,
      historyNotesCount: 0,
      topHistoricalCategories: [],
      adaptationNote:
        "לא צוין לקוח מזוהה בהודעה — הפירוק מתבצע מול מלוא מילון_לוגיסט באופן כללי. בחרו לקוח או כללו שם/מספר להתאמת פרופיל ופטור פקדונות.",
    };
  }

  const historyRows: Array<{
    address: string;
    items: string;
    deposits: string;
    crane: string;
    driver: string;
  }> = [];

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

  let skeletonScore = 0;
  let finishScore = 0;
  let exemptHits = 0;
  let nonExemptDepositHits = 0;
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
    if (/פטור\s*(?:מ?פקד|פקדונות)?/.test(row.deposits) && !/\d{2,}/.test(row.deposits)) {
      exemptHits += 1;
    } else if (/60002|60060|60006|60004/.test(row.deposits)) {
      nonExemptDepositHits += 1;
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

  const depositExempt = exemptHits > 0 && exemptHits >= nonExemptDepositHits;
  const depositExemptReason = depositExempt
    ? `נמצא «פטור» בפקדונות ב-${exemptHits} תעודות עבר של הלקוח`
    : null;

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
    primaryProfile =
      skeletonScore > 1 || finishScore > 1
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
      `פרופיל «קבלן שלד» (${historyRows.length} תעודות היסטוריות): מונחי שלד, בלות 60002, משטחי סבן 60060, בלוקים 60006 וניתוב מנוף.` +
      (isFixedSite && fixedSiteAddress ? ` אתר קבוע: ${fixedSiteAddress}.` : "");
  } else if (primaryProfile === "קבלן גמר") {
    adaptationNote =
      `פרופיל «קבלן גמר» (${historyRows.length} תעודות היסטוריות): דגש על לוחות גבס, מידות פרופילים (50/70/100), דבקים, רובה ואיטום.` +
      (isFixedSite && fixedSiteAddress ? ` אתר קבוע: ${fixedSiteAddress}.` : "");
  } else if (primaryProfile === "אתר קבוע") {
    adaptationNote = `פרופיל «אתר קבוע» (${fixedSiteAddress || "כתובת חוזרת"}, ${historyRows.length} תעודות): בדיקת עקביות מול אספקות קודמות לאתר.`;
  } else {
    adaptationNote =
      `פרופיל «לקוח פרטי» (${historyRows.length} תעודות): הקפדה על יחידות מידה מפורשות, ללא המרת סלנג אוטומטית.`;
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
    depositExempt,
    depositExemptReason,
    historyNotesCount: historyRows.length,
    topHistoricalCategories: [...catHints],
    adaptationNote,
  };
}

function buildCoherenceFlags(
  lines: NormalizedOrderLine[],
  profile: DetectedCustomerProfile,
  totalWeightKg: number,
  recommendedTruck: string,
): CoherenceFlag[] {
  const flags: CoherenceFlag[] = [];

  const notFound = lines.filter((l) => l.status === "not_found");
  if (notFound.length > 0) {
    flags.push({
      severity: "check",
      title: `${notFound.length} שורות סומנו «❌ לא נמצא» במילון הלוגיסטי`,
      detail: `לא בוצעה החלפה או ניחוש מק״ט: ${notFound.map((x) => `«${x.rawLine}»`).join(", ")}. מוצגות הצעות קרובות נפרדות לאישור ראמי.`,
    });
  }

  for (const l of lines) {
    const qty = l.quantity ?? 1;
    if (COMPLEMENTARY_RE.test(l.rawLine) || COMPLEMENTARY_RE.test(l.officialName)) {
      if (qty > 20) {
        flags.push({
          severity: "check",
          title: `כמות חריגה לפריט צריכה/מזון (${l.originalName})`,
          detail: `הוזמנו ${qty} יח׳ של «${l.originalName}» בהזמנת חומרי בניין — לוודא שלא מדובר בטעות.`,
        });
      } else if (l.status === "not_found") {
        flags.push({
          severity: "info",
          title: `פריט משלים מחוץ למילון: ${l.originalName}`,
          detail: "קפה / סוכר / נייר טואלט לאתר — סומן כלא נמצא במילון, סביר נקודתית כפריט לואי.",
        });
      }
    } else if (l.status === "matched" && qty >= 300 && !/בלוק/.test(l.officialName)) {
      flags.push({
        severity: "check",
        title: `כמות חריגה לבדיקה (${l.officialName})`,
        detail: `הוזמנו ${qty} ${l.dictUnit} — מומלץ לאמת כמות לפני סגירת הזמנה.`,
      });
    } else if (l.status === "matched" && qty >= 1500 && /בלוק/.test(l.officialName)) {
      flags.push({
        severity: "check",
        title: `כמות בלוקים גבוהה (${qty} יח׳)`,
        detail: `כ-${Math.ceil(qty / 75)} משטחים — לבדוק פיצול הובלות.`,
      });
    }
  }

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
      title: "סתירת מידות בפרופילי גבס (ניצב מול מסלול)",
      detail: "שילוב של רוחב 50 מ״מ מול 70 מ״מ באותה הזמנה — לוודא מול הלקוח.",
    });
  }

  const hasSkeleton = lines.some(
    (l) => l.status === "matched" && SKELETON_RE.test(`${l.officialName} ${l.category} ${l.rawLine}`),
  );
  const hasFinish = lines.some(
    (l) => l.status === "matched" && FINISH_RE.test(`${l.officialName} ${l.category} ${l.rawLine}`),
  );
  if (profile.primaryProfile === "קבלן שלד" && hasFinish && !hasSkeleton) {
    flags.push({
      severity: "check",
      title: "סתירה מול פרופיל הלקוח (קבלן שלד → גמר)",
      detail: "הלקוח מסווג כקבלן שלד בהיסטוריה, אך ההזמנה כולה פריטי גמר — לוודא שיוך אתר.",
    });
  }
  if (profile.primaryProfile === "קבלן גמר" && hasSkeleton && !hasFinish) {
    flags.push({
      severity: "check",
      title: "סתירה מול פרופיל הלקוח (קבלן גמר → שלד)",
      detail: "הלקוח מסווג כקבלן גמר, אך ההזמנה מכילה חומרי שלד — כדאי לאשר.",
    });
  }

  const missingW = lines.filter((l) => l.status === "matched" && l.unitWeightKg == null);
  if (missingW.length > 0) {
    flags.push({
      severity: "info",
      title: `${missingW.length} פריטים מאומתים חסרי משקל במילון`,
      detail: `לא נכללו בחישוב הטונאז׳ הכולל: ${missingW.map((x) => x.sku).join(", ")}.`,
    });
  }

  if (totalWeightKg > WEIGHT_LIMITS.hakhmatKg) {
    flags.push({
      severity: "check",
      title: `עומס משקל חורג מתקרת מנוף (${(totalWeightKg / 1000).toFixed(2)} טון)`,
      detail: `מעל תקרה מבצעית של ${WEIGHT_LIMITS.hakhmatTons} טון (${recommendedTruck}) — לבדוק פיצול לשתי הובלות.`,
    });
  }

  return flags;
}

function resolveOrderDispatch(
  matchedLines: NormalizedOrderLine[],
  totalWeightKg: number,
  preferredCustomerDriver: string | null,
): {
  warehouse: string;
  driver: string;
  truck: string;
  reason: string;
} {
  // מחסן מוצא ברירת מחדל לפי המילון (משוקלל כמויות)
  const whScores = new Map<string, number>();
  const drvScores = new Map<string, number>();
  let hasBaleOrCrane = false;

  for (const l of matchedLines) {
    const qty = Math.max(1, l.quantity ?? 1);
    if (l.warehouse && l.warehouse !== "—") {
      whScores.set(l.warehouse, (whScores.get(l.warehouse) || 0) + qty);
    }
    if (l.driverTruck && l.driverTruck !== "—") {
      drvScores.set(l.driverTruck, (drvScores.get(l.driverTruck) || 0) + qty);
    }
    if (
      l.depositCode === "60002" ||
      (l.sku && BIG_BAG_60002_SKUS.has(l.sku)) ||
      /חכמת|מנוף|הנפה/.test(`${l.driverTruck} ${l.officialName}`)
    ) {
      hasBaleOrCrane = true;
    }
  }

  const warehouse =
    [...whScores.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "החרש 10";

  if (hasBaleOrCrane) {
    return {
      warehouse,
      driver: "חכמת",
      truck: "משאית מנוף",
      reason: "בלות 60002 / שיוך מנוף במילון (אסור פלטה)",
    };
  }

  if (totalWeightKg > WEIGHT_LIMITS.aliKg) {
    return {
      warehouse,
      driver: "חכמת",
      truck: "משאית מנוף",
      reason: `משקל כולל ${(totalWeightKg / 1000).toFixed(2)} ט׳ מעל תקרת פלטה (${WEIGHT_LIMITS.aliTons} ט׳)`,
    };
  }

  const dictTopDriver = [...drvScores.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  const chosenRaw = dictTopDriver || preferredCustomerDriver || "עלי";

  if (/חכמת|מנוף/.test(chosenRaw)) {
    return {
      warehouse,
      driver: "חכמת",
      truck: "משאית מנוף",
      reason: dictTopDriver ? "שיוך ברירת מחדל במילון הלוגיסטי" : "היסטוריית לקוח",
    };
  }

  return {
    warehouse,
    driver: "עלי",
    truck: "משאית פלטה",
    reason: dictTopDriver
      ? `שיוך ברירת מחדל במילון (${dictTopDriver})`
      : "בתוך תקרת פלטה (עד 4.46 ט׳)",
  };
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
    // טעינת מלוא המילון הלוגיסטי + זיכרון הנרמול המתמשך מהזמנות קודמות
    const { loadLearnedRulesServer } = await import("./order-memory.server");
    const [dict, notes, persistedRules] = await Promise.all([
      loadLogisticsDict(false),
      realDeps.loadNotes().catch(() => [] as Rec[]),
      loadLearnedRulesServer().catch(() => []),
    ]);

    const dictBySku = new Map<string, LogisticsDictItem>(dict.items.map((it) => [it.sku, it]));
    const rulesBySlang = new Map<string, TrainingRule>();
    // תחילה טוענים כללים שנלמדו מהזמנות עבר בשרת, ואחר כך כללים מפורשים מהלקוח (קדימות ללקוח)
    for (const pr of persistedRules) {
      const k = normalizeHebrew(pr.slang);
      if (k) {
        rulesBySlang.set(k, {
          id: pr.id,
          slang: pr.slang,
          sku: pr.sku,
          note: pr.note || `${pr.officialName} (זיכרון נרמול מהזמנות קודמות)`,
        });
      }
    }
    for (const r of data.trainingRules || []) {
      const k = normalizeHebrew(r.slang);
      if (k) rulesBySlang.set(k, r);
    }
    const mergedTrainingRules = [...rulesBySlang.values()];

    const customerProfile = await resolveCustomerProfile({
      message: data.message,
      customerNo: data.customerNo,
      customerQuery: data.customerQuery,
      notes,
    });

    // שלב 1: פיצול דטרמיניסטי וחיפוש מועמדים מול כל שורות המילון הלוגיסטי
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
        15,
        22,
      );
      return { ...seg, candidates: cands };
    });

    // שלב 2: Gemini לפירוק/דיוק סלנג קבלנים מול מלוא המועמדים מכל הקטגוריות (ללא ניחושים וללא היסטוריית צ'אט)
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
          catalogCoverage: {
            totalItemsInDictionary: dict.total,
            categoriesCount: dict.categories.length,
            source: dict.source,
          },
          customerProfile: {
            name: customerProfile.customerName,
            no: customerProfile.customerNo,
            primaryProfile: customerProfile.primaryProfile,
            tags: customerProfile.profileTags,
            fixedSite: customerProfile.fixedSiteAddress,
            depositExempt: customerProfile.depositExempt,
          },
          rawMessage: data.message,
          trainingRules: mergedTrainingRules.map((r) => ({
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
              palletStd: c.item.palletStd ?? null,
              warehouse: c.item.warehouse,
              driverTruck: c.item.driverTruck,
            })),
          })),
        };

        const sys = `את נועה AI של ח. סבן חומרי בניין.
מולך נטען מלוא המילון הלוגיסטי (${dict.total} פריטים ב-${dict.categories.length} קטגוריות — ללא מדגם חלקי וללא היסטוריית צ'אט קודמת).
כללים קשיחים:
1. פרשי רק את הודעת ההזמנה הנוכחית לשורות (כמות, יחידת מידה מקורית, שם מקורי).
2. התאימי מק״ט אך ורק מתוך dictionaryCandidates שהגיעו מהמילון.
3. כלל "❌ לא נמצא" קשיח: אם מוצר לא קיים, או שהמפרט / המידה / יחידת המידה בהודעה אינם תואמים לפריט במילון ואין אישור מפורש ב-trainingRules — אל תנחשי ואל תחליפי אוטומטית במק״ט אחר. החזירי status: "not_found" ו-sku: null.
4. בדקי סבירות והתאמה לפרופיל הלקוח (${customerProfile.primaryProfile}) והדליקי דגלים קצרים תחת coherenceFlags (severity: "check" | "info").
החזירי JSON תקני בלבד:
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

    // שלב 3: אימות קשיח בקוד + מניעת ניחושי יחידות + הידרציה מלאה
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
      const requestedUnit = normalizeUnitLabel(
        String(seg.requestedUnit || pre?.requestedUnit || "").trim(),
      );
      const isComplementary =
        Boolean((seg as AiLineOut).isComplementary) || COMPLEMENTARY_RE.test(originalName);

      // 1) כלל אימון/אישור מפורש של ראמי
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
            officialName: "❌ לא נמצא",
            category: "—",
            dictUnit: "—",
            unitWeightKg: null,
            totalWeightKg: null,
            deposit: "—",
            depositCode: "",
            depositUnits: 0,
            depositRuleNote: "סומן «לא נמצא» באישור ראמי",
            warehouse: "—",
            driverTruck: "—",
            matchSource: "training_rule",
            note: ruleHit.note || "סומן 'לא נמצא' בכלל אימון",
            isComplementary,
            closeSuggestions: [],
          });
          return;
        }
        const dictItem = dictBySku.get(ruleHit.sku);
        if (dictItem) {
          const totalWeightKg =
            dictItem.weightKg != null && quantity != null
              ? Math.round(dictItem.weightKg * quantity * 100) / 100
              : null;
          const dep = classifyLineDeposit(dictItem, quantity, customerProfile.depositExempt);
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
            depositCode: dep.depositCode,
            depositUnits: dep.depositUnits,
            depositRuleNote: dep.depositRuleNote,
            warehouse: dictItem.warehouse || "—",
            driverTruck: dictItem.driverTruck || "—",
            matchSource: "training_rule",
            note: ruleHit.note || "אושר לפי כלל אימון של ראמי",
            isComplementary,
            closeSuggestions: [],
          });
          return;
        }
      }

      // 2) התאמה מאומתת ממילון_לוגיסט (Gemini או דטרמיניסטית) עם אימות מפרט + יחידה קשיח
      const aiSku = (seg as AiLineOut).sku ? String((seg as AiLineOut).sku).trim() : null;
      const aiStatus = (seg as AiLineOut).status;

      let chosenItem: LogisticsDictItem | null = null;
      let matchSource: NormalizedOrderLine["matchSource"] = "not_found";
      let rejectedCandidate: { item: LogisticsDictItem; reason: string } | null = null;

      if (engine === "gemini_plus_dict" && aiStatus !== "not_found" && aiSku) {
        const candidate = dictBySku.get(aiSku);
        if (candidate) {
          const chk = verifyStrictMatch(originalName, requestedUnit, candidate);
          if (chk.ok) {
            chosenItem = candidate;
            matchSource = candidate.sku === originalName ? "exact_sku" : "ai_verified";
          } else {
            rejectedCandidate = { item: candidate, reason: chk.failReason || "לא מאומת" };
          }
        }
      }

      if (!chosenItem && (engine === "dict_only" || (aiStatus !== "not_found" && !rejectedCandidate))) {
        const cands =
          pre?.candidates ??
          findCandidates(originalName, requestedUnit, dict.items, customerProfile.primaryProfile, 6, 22);
        const top = cands[0];
        if (top && top.score >= 70) {
          const chk = verifyStrictMatch(originalName, requestedUnit, top.item);
          if (chk.ok) {
            chosenItem = top.item;
            matchSource =
              top.score >= 190
                ? "exact_sku"
                : top.score >= 145
                  ? "dict_exact"
                  : "dict_slang";
          } else {
            rejectedCandidate = { item: top.item, reason: chk.failReason || "לא מאומת" };
          }
        }
      }

      if (!chosenItem) {
        const closeSuggestions = buildCloseSuggestions(
          originalName,
          requestedUnit,
          dict.items,
          customerProfile.primaryProfile,
          rejectedCandidate,
        );
        finalLines.push({
          lineIndex: idx,
          rawLine,
          originalName,
          quantity,
          requestedUnit,
          status: "not_found",
          sku: null,
          officialName: "❌ לא נמצא",
          category: "—",
          dictUnit: "—",
          unitWeightKg: null,
          totalWeightKg: null,
          deposit: "—",
          depositCode: "",
          depositUnits: 0,
          depositRuleNote: "—",
          warehouse: "—",
          driverTruck: "—",
          matchSource: "not_found",
          note:
            rejectedCandidate?.reason ||
            "לא נמצא או לא מאומת במילון הלוגיסטי — ללא ניחוש",
          isComplementary,
          closeSuggestions,
        });
        return;
      }

      const totalWeightKg =
        chosenItem.weightKg != null && quantity != null
          ? Math.round(chosenItem.weightKg * quantity * 100) / 100
          : null;
      const dep = classifyLineDeposit(chosenItem, quantity, customerProfile.depositExempt);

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
        depositCode: dep.depositCode,
        depositUnits: dep.depositUnits,
        depositRuleNote: dep.depositRuleNote,
        warehouse: chosenItem.warehouse || "—",
        driverTruck: chosenItem.driverTruck || "—",
        matchSource,
        note: (seg as AiLineOut).note,
        isComplementary,
        closeSuggestions: [],
      });
    });

    // שלב 4: סיכום משקלים, פקדונות, מחסן מוצא, נהג ומשאית (רק ממאומתים!)
    let totalWeightKg = 0;
    let missingWeightLines = 0;
    let bags60002 = 0;
    let pallets60060 = 0;
    let blocks60006 = 0;
    let drums60004 = 0;

    const matchedLines = finalLines.filter((l) => l.status === "matched");
    for (const l of matchedLines) {
      if (l.totalWeightKg != null) totalWeightKg += l.totalWeightKg;
      else missingWeightLines += 1;

      if (l.depositCode === "60002") bags60002 += l.depositUnits;
      else if (l.depositCode === "60060") pallets60060 += l.depositUnits;
      else if (l.depositCode === "60006") blocks60006 += l.depositUnits;
      else if (l.depositCode === "60004") drums60004 += l.depositUnits;
    }

    const totalWeightKgRounded = Math.round(totalWeightKg * 100) / 100;
    const totalWeightTons = Math.round((totalWeightKgRounded / 1000) * 1000) / 1000;

    const dispatch = resolveOrderDispatch(
      matchedLines,
      totalWeightKgRounded,
      customerProfile.preferredDriver,
    );

    // שלב 5: הצלבת היגיון מוצרים ופרופיל
    const deterministicFlags = buildCoherenceFlags(
      finalLines,
      customerProfile,
      totalWeightKgRounded,
      dispatch.truck,
    );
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

    const matchedCount = matchedLines.length;
    const notFoundCount = finalLines.length - matchedCount;
    const depositsEstimate = {
      bags60002,
      pallets60060,
      blocks60006,
      drums60004,
      exempt: customerProfile.depositExempt,
    };

    const confirmationQuestion =
      notFoundCount > 0 || mergedFlags.some((f) => f.severity === "check")
        ? "האם לאשר את השורות המאומתות, לבחור מק״ט מההצעות הקרובות עבור שורות «❌ לא נמצא» ולהמשיך לטיפול בהזמנה?"
        : "כל הפריטים, המשקלים והפקדונות אומתו מול מילון_לוגיסט — האם לאשר להמשך סידור והפקה?";

    const headerCust = customerProfile.customerName
      ? `${customerProfile.customerName}${customerProfile.customerNo ? ` (#${customerProfile.customerNo})` : ""} — ${customerProfile.profileTags.join(" · ")}${customerProfile.depositExempt ? " · פטור פקדונות" : ""}`
      : "לקוח לא זוהה";

    const linesText = finalLines
      .map((l, i) => {
        if (l.status === "matched") {
          const w = l.totalWeightKg != null ? `${l.totalWeightKg} ק״ג` : "משקל חסר";
          const d = l.depositCode ? `פקדון ${l.depositCode}: ${l.depositUnits}` : "ללא פקדון";
          return `${i + 1}. [✓] ${l.sku} | ${l.officialName} (${l.category}) | ${l.quantity ?? "?"} ${l.dictUnit} | ${w} | ${d} | מחסן: ${l.warehouse} | מקור: "${l.rawLine}"`;
        }
        const sugg = l.closeSuggestions.length
          ? ` | הצעות קרובות: ${l.closeSuggestions.map((s) => `${s.sku} ${s.officialName} (${s.unit})`).join(" / ")}`
          : "";
        return `${i + 1}. [❌ לא נמצא] מקור: "${l.rawLine}" (${l.note || "לא מאומת במילון"})${sugg}`;
      })
      .join("\n");

    const flagsText = mergedFlags.length
      ? `\n\nהצלבת היגיון:\n${mergedFlags.map((f) => `• [${f.severity === "check" ? "בדיקה" : "מידע"}] ${f.title}: ${f.detail}`).join("\n")}`
      : "";

    const depSummaryText = depositsEstimate.exempt
      ? "פטור פקדונות ללקוח (0 חיוב)"
      : `בלות 60002: ${bags60002} | משטחי סבן 60060: ${pallets60060} | משטחי בלוקים 60006: ${blocks60006} | חביות 60004: ${drums60004}`;

    const formattedText =
      `מילון לוגיסטי פעיל: ${dict.total} רשומות ב-${dict.categories.length} קטגוריות\n` +
      `פרופיל לקוח: ${headerCust}\n` +
      `שורות (${matchedCount} מאומתות / ${notFoundCount} ❌ לא נמצא):\n` +
      `${linesText}\n\n` +
      `משקל מאומת: ${totalWeightKgRounded} ק״ג (${totalWeightTons} טון)\n` +
      `פקדונות: ${depSummaryText}\n` +
      `שיוך מומלץ: מחסן מוצא ${dispatch.warehouse} · נהג ${dispatch.driver} (${dispatch.truck}) — ${dispatch.reason}` +
      flagsText +
      `\n\n${confirmationQuestion}`;

    return {
      engine,
      dictTotalItems: dict.total,
      dictCategoriesCount: dict.categories.length,
      dictSource: dict.source,
      memoryRulesLoaded: persistedRules.length,
      customerProfile,
      lines: finalLines,
      coherenceFlags: mergedFlags,
      summary: {
        totalLines: finalLines.length,
        matchedCount,
        notFoundCount,
        totalWeightKg: totalWeightKgRounded,
        totalWeightTons,
        missingWeightLines,
        recommendedWarehouse: dispatch.warehouse,
        recommendedDriver: dispatch.driver,
        recommendedTruck: dispatch.truck,
        truckReason: dispatch.reason,
        depositsEstimate,
      },
      confirmationQuestion,
      formattedText,
    };
  });
