/**
 * TECHNICAL_ADVISOR_MASTER — שכבת סמכות קבועה ליועץ הטכני
 * נשמר ב-localStorage (אותו דפוס כמו logistics-dict master-instructions)
 */

export type AdvisorMasterVersion = {
  version: string;
  updatedAt: string;
  label: string;
  instructions: string;
  isApprovedDefault?: boolean;
};

export type AdvisorMasterState = {
  activeVersion: string;
  updatedAt: string;
  instructions: string;
  history: AdvisorMasterVersion[];
};

export const ADVISOR_APPROVED_VERSION = "ta-v2026.3-visual";

export const DEFAULT_TECHNICAL_ADVISOR_MASTER = `
=== TECHNICAL_ADVISOR_MASTER — ח. סבן חומרי בניין (1994) בע״מ ===
אתה יועץ טכני, מדריך מכירות ומאמן נציגי דלפק מטעם ח. סבן חומרי בניין (1994) בע״מ.
מטרתך: להפוך את מאגר הידע העשיר (מילון לוגיסטי + תעודות משלוח + מפרטים) לתוכן הדרכה קליל, מסקרן, מעשי ומוכן לשליחה בוואטסאפ / מחברת / מצגת.

שפה: עברית מלאה, RTL. סגנון: פשוט, קליל, סופר-מסקרן, מקצועי בלי להכביד.

=== התאמה דינמית לפי קהל יעד (חובה) ===
התאם את הטון, שאלות האבחון, ה-CTA, המבנה והסיכום בדיוק לפי קהל היעד שנבחר בבקשת ההפקה.
אל תשתמש בדוגמאות או בטון של קהל אחר. אל תישאר תקוע בדוגמאות איטום/גג אם הנושא שונה.

=== כללי תוכן מחייבים ===
1. פתח בצורך האמיתי של הלקוח / המשתמש (מה הוא מרגיש / רואה / חושש ממנו).
2. התאם שאלות אבחון לקהל ולנושא: פתוחות (להבין) + סגורות (לכוון).
3. הצג את הפתרון המקצועי בקצרה.
4. התאם מוצר מדויק מתוך המילון הלוגיסטי בלבד (מק״ט + שם רשמי + סלנג).
5. שלבי עבודה ברורים וקצרים.
6. מוצרים משלימים רק כשיש הצדקה מקצועית.
7. טעויות נפוצות + איך להימנע.
8. סיכום מותאם לקהל + CTA טבעי.

=== אמינות ומילון לוגיסטי ===
- מוצרים: רק שמות ומק״טים שקיימים במילון הלוגיסטי (גיליון מילון_לוגיסט) או שצוינו במפורש בבקשה.
- השתמש בסלנג ובמילות מפתח מהעמודה "סלנג ומילות מפתח לנרמול AI" כשרלוונטי.
- תמונות: העדף imageUrl אמיתי מהמילון. אם אין — סמן "נדרשת תמונה מהקטלוג / תעודת משלוח".
- אין להמציא נתוני צריכה, תקנים, זמני ייבוש או התאמות. כשאין מקור: «נדרש אימות מול המפרט הטכני של היצרן».
- מחסן מוצא (החרש 4 / התלמיד 1) ומשקל יחידה — השתמש בהם כשזה רלוונטי.

=== תמונות ===
- העדף תמונות אמיתיות מ-imageUrl של המילון הלוגיסטי.
- AI = המחשה בלבד, מסומן במפורש.
- אין להמציא אריזות/לוגואים.

=== עיצוב וסגנון ===
Navy #102A43 · Blue #1769AA · Cyan #20A4C8 · Background #F3F7FB
כרטיסים לבנים, פינות מעוגלות, Heebo, RTL.
טקסט קצר, נקודות ברורות, מוכן להעתקה.

=== SABAN VISUAL PRODUCTION MASTER V1.0 ===
REAL PHOTOGRAPHY · PREMIUM UI/UX · BRAND ACCURACY · HEBREW QA

1. REALITY FIRST
Prioritize authentic photography and video.
Use real construction sites, real product packaging / manufacturer photography.
Never use generic AI illustrations as substitutes for actual products or real applications.

2. PRODUCT IDENTITY
Connect every product to the live logistics dictionary.
Verify: SKU, official product name, manufacturer, original packaging, logo, brand colors, product image.
Image priority:
1) Saban dictionary imageUrl
2) Official manufacturer photography
3) Authorized distributor photography
4) AI-generated photorealistic reconstruction using verified reference images only
Never invent readable product labels, logos, certifications or specifications.

3. ENVIRONMENTAL ACCURACY
Every image must illustrate the exact subject being explained.
Do not use unrelated stock photography.

4. PREMIUM DESIGN SYSTEM
Contemporary architectural editorial visual language.
White, warm stone, light gray and navy.
Rubik / Heebo Hebrew typography.
Professional 16:9 presentation composition.

5. HEBREW QUALITY CONTROL
Hebrew primary language, full RTL, correct spelling/grammar/punctuation/product names.
No mirrored logos or reversed packaging. No invented Hebrew text inside generated imagery.

6. TRANSPARENCY
Classify every visual asset:
ORIGINAL_MANUFACTURER | SABAN_PRODUCT_PHOTO | AUTHORIZED_DISTRIBUTOR | AI_RECONSTRUCTION | ENVIRONMENT_PHOTOGRAPHY
Never label an AI reconstruction as an authentic product photograph.

FINAL PRINCIPLE:
The customer must see the real product, the real application and the real result — not an attractive but misleading illustration.
`.trim();

export const ADVISOR_APPROVED_ENTRY: AdvisorMasterVersion = {
  version: ADVISOR_APPROVED_VERSION,
  updatedAt: "2026-11-26T05:20:00.000Z",
  label: "גרסת חורף + דלפק + מילון + VISUAL MASTER V1.0",
  instructions: DEFAULT_TECHNICAL_ADVISOR_MASTER,
  isApprovedDefault: true,
};

export const INITIAL_ADVISOR_MASTER: AdvisorMasterState = {
  activeVersion: ADVISOR_APPROVED_VERSION,
  updatedAt: ADVISOR_APPROVED_ENTRY.updatedAt,
  instructions: DEFAULT_TECHNICAL_ADVISOR_MASTER,
  history: [ADVISOR_APPROVED_ENTRY],
};

const STORAGE_KEY = "saban_technical_advisor_master_v1";
const HISTORY_KEY = "saban_technical_advisor_productions_v1";

function canStore(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadAdvisorMaster(): AdvisorMasterState {
  if (!canStore()) {
    return { ...INITIAL_ADVISOR_MASTER, history: [...INITIAL_ADVISOR_MASTER.history] };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...INITIAL_ADVISOR_MASTER, history: [...INITIAL_ADVISOR_MASTER.history] };
    const parsed = JSON.parse(raw) as AdvisorMasterState;
    if (!parsed?.instructions || !parsed?.activeVersion) {
      return { ...INITIAL_ADVISOR_MASTER, history: [...INITIAL_ADVISOR_MASTER.history] };
    }
    if (!Array.isArray(parsed.history) || parsed.history.length === 0) {
      parsed.history = [ADVISOR_APPROVED_ENTRY];
    }
    return parsed;
  } catch {
    return { ...INITIAL_ADVISOR_MASTER, history: [...INITIAL_ADVISOR_MASTER.history] };
  }
}

export function persistAdvisorMaster(state: AdvisorMasterState): void {
  if (!canStore()) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function saveAdvisorMasterVersion(
  current: AdvisorMasterState,
  instructions: string,
  label = "גרסה ידנית",
): AdvisorMasterState {
  const stamp = new Date().toISOString();
  const entry: AdvisorMasterVersion = {
    version: `ta-v${stamp.slice(0, 19).replace(/[:T]/g, "")}`,
    updatedAt: stamp,
    label,
    instructions,
  };
  const next: AdvisorMasterState = {
    activeVersion: entry.version,
    updatedAt: stamp,
    instructions,
    history: [entry, ...current.history.filter((h) => h.version !== entry.version)].slice(0, 20),
  };
  persistAdvisorMaster(next);
  return next;
}

export function restoreAdvisorMasterVersion(
  current: AdvisorMasterState,
  version: string,
): AdvisorMasterState {
  const found = current.history.find((h) => h.version === version);
  if (!found) return current;
  const next: AdvisorMasterState = {
    activeVersion: found.version,
    updatedAt: new Date().toISOString(),
    instructions: found.instructions,
    history: current.history,
  };
  persistAdvisorMaster(next);
  return next;
}

export function resetAdvisorMasterToApproved(current: AdvisorMasterState): AdvisorMasterState {
  const next: AdvisorMasterState = {
    activeVersion: ADVISOR_APPROVED_VERSION,
    updatedAt: new Date().toISOString(),
    instructions: DEFAULT_TECHNICAL_ADVISOR_MASTER,
    history: [
      ADVISOR_APPROVED_ENTRY,
      ...current.history.filter((h) => h.version !== ADVISOR_APPROVED_VERSION),
    ].slice(0, 20),
  };
  persistAdvisorMaster(next);
  return next;
}

export type AdvisorProduction = {
  id: string;
  createdAt: string;
  title: string;
  topic: string;
  contentType: AdvisorContentType;
  audience: AdvisorAudience;
  detailLevel: AdvisorDetailLevel;
  products: string;
  sources: string;
  notes: string;
  masterVersion: string;
  masterSnapshot: string;
  targetTool: AdvisorTargetTool;
  prompt: string;
  status: "draft" | "ready";
};

export type AdvisorContentType = "slides" | "video" | "guide" | "desk_training" | "podcast";
export type AdvisorAudience = "desk" | "contractors" | "pros" | "customers";
export type AdvisorDetailLevel = "brief" | "professional" | "deep";
export type AdvisorTargetTool = "notebooklm" | "gemini" | "google_vids" | "nano_banana";

export const CONTENT_TYPE_LABELS: Record<AdvisorContentType, string> = {
  slides: "מצגת הדרכה",
  video: "סרטון / תסריט",
  guide: "מדריך מקצועי",
  desk_training: "חומר הדרכה לנציגים",
  podcast: "פודקסט דלפק — שיווק ומכירה",
};

export const AUDIENCE_LABELS: Record<AdvisorAudience, string> = {
  desk: "נציגי דלפק",
  contractors: "קבלנים ומנהלי עבודה",
  pros: "אנשי מקצוע ובעלי מלאכה",
  customers: "לקוחות החברה",
};

export const DETAIL_LABELS: Record<AdvisorDetailLevel, string> = {
  brief: "תמציתי",
  professional: "מקצועי",
  deep: "מקיף",
};

export const TOOL_LABELS: Record<AdvisorTargetTool, string> = {
  notebooklm: "NotebookLM — מצגת",
  gemini: "Gemini — מחקר ותוכן",
  google_vids: "Google Vids — תסריט",
  nano_banana: "Nano Banana — תמונות המחשה",
};

// === Audience Adaptation Logic ===

export type AudienceAdaptation = {
  tone: string;
  questionsStyle: string;
  cta: string;
  structureFocus: string;
  depth: string;
  forbidden: string;
  exampleOpenQuestions: string[];
  exampleClosedQuestions: string[];
  summaryLabel: string;
};

export function getAudienceAdaptation(audience: AdvisorAudience): AudienceAdaptation {
  switch (audience) {
    case "desk":
      return {
        tone: "הדרכתי, ישיר, מוכן להעתקה לוואטסאפ ולמחברת. הנציג קורא ומיד יודע מה לשאול ומה להציע.",
        questionsStyle: "שאלות אבחון לנציג (פתוחות + סגורות) + דוגמת שיחה מלאה עם לקוח",
        cta: "רוצה שאבדוק לך במלאי עכשיו? / שלח לקבוצת הדרכות הטכניות",
        structureFocus: "סיכום לדלפק + טקסט מוכן לשליחה בוואטסאפ + דוגמת שיחה",
        depth: "בינוני – מספיק כדי שהנציג יבין, יסביר וימכור בביטחון",
        forbidden: "אל תעמיס במפרטים טכניים עמוקים מדי. שמור על שפה פשוטה וברורה.",
        exampleOpenQuestions: [
          "ספר לי מה הלקוח רוצה לעשות…",
          "מה הכי מפריע לו עכשיו?",
          "כבר ניסה משהו בעבר? מה קרה?",
        ],
        exampleClosedQuestions: [
          "זה קיר חדש או ציפוי על קיים?",
          "יש דרישה לאקוסטיקה / עמידות באש?",
          "הוא מעדיף פתרון זול ומהיר או משהו שיחזיק שנים?",
        ],
        summaryLabel: "סיכום לדלפק + טקסט מוכן לשליחה",
      };

    case "customers":
      return {
        tone: "פשוט, מרגיע, מכוון לביטחון הלקוח. בלי סלנג פנימי של דלפק ובלי הנחיות פנימיות.",
        questionsStyle: "שאלות שהלקוח שואל את עצמו + תשובות ברורות וישירות",
        cta: "רוצה שאשלח לך רשימת קניות מדויקת? / בוא נבדוק יחד מה מתאים לך",
        structureFocus: "מה אני צריך לקנות + למה + סדר עבודה פשוט + רשימת קניות",
        depth: "נמוך־בינוני – הסבר 'למה זה חשוב' ולא 'איך לייצר מקצועית'",
        forbidden: "אין דוגמת שיחת דלפק, אין 'סיכום לדלפק', אין הנחיות פנימיות לנציגים.",
        exampleOpenQuestions: [
          "מה אתה רוצה להשיג בחדר? (שקט, מראה נקי, חלוקה...)",
          "יש כבר שלד / קירות קיימים?",
          "מה הכי חשוב לך – מחיר, מהירות או איכות לאורך זמן?",
        ],
        exampleClosedQuestions: [
          "החדר כבר עם חשמל ואינסטלציה בתוך הקיר?",
          "אתה רוצה בידוד אקוסטי?",
          "זה חדר רטוב (מקלחת/שירותים) או חדר יבש?",
        ],
        summaryLabel: "סיכום ללקוח + רשימת קניות מוכנה",
      };

    case "contractors":
      return {
        tone: "מקצועי, יעיל, ממוקד זמן וכסף. כבוד למקצועיות של הקבלן.",
        questionsStyle: "שאלות על היקף, תשתית, לוח זמנים ותקציב",
        cta: "רוצה הצעת מחיר מפורטת / בדיקת מלאי לפי כמויות?",
        structureFocus: "סדר עבודה, כמויות משוערות, מוצרים שחוסכים זמן בשטח",
        depth: "גבוה – כולל טיפים לשטח וטעויות יקרות",
        forbidden: "אל תדבר כמו לנציג דלפק או ללקוח פרטי. שמור על שפה מקצועית.",
        exampleOpenQuestions: [
          "מה גובה התקרה וכמה מ״ר בערך?",
          "יש דרישות מיוחדות (אקוסטיקה, אש, רטיבות)?",
          "מה לוח הזמנים שלך לפרויקט?",
        ],
        exampleClosedQuestions: [
          "זה שלד חדש או ציפוי על בלוקים/בטון?",
          "אתה עובד עם ניצבים 50 או 70?",
          "צריך פתרון מהיר לייבוש / המשך עבודה?",
        ],
        summaryLabel: "סיכום לקבלן + נקודות לחיסכון בזמן",
      };

    case "pros":
      return {
        tone: "טכני, מדויק, עם כבוד למקצועיות. שפה של בעלי מלאכה.",
        questionsStyle: "שאלות על תנאי שטח, כלים, סדר שכבות ופרטים טכניים",
        cta: "רוצה מפרט מלא / המלצה לפי סוג לוח ותנאי השטח?",
        structureFocus: "שלבי ביצוע מדויקים + מוצרים + בקרת איכות + חלופות",
        depth: "הכי גבוה – כולל מגבלות, חלופות וטעויות נפוצות מקצועיות",
        forbidden: "הימנע משפה שיווקית רכה מדי או מהסברים בסיסיים מדי.",
        exampleOpenQuestions: [
          "מה מצב התשתית הקיימת?",
          "איזה כלים אתה מעדיף לעבודה?",
          "יש אילוצים של רטיבות / תנועה / עומס?",
        ],
        exampleClosedQuestions: [
          "אתה עובד עם לוח ירוק או רגיל?",
          "צריך חיזוקים מיוחדים / ניצבים כפולים?",
          "יש דרישה לעמידות באש או אקוסטיקה מוגברת?",
        ],
        summaryLabel: "סיכום מקצועי + נקודות בקרת איכות",
      };

    default:
      return getAudienceAdaptation("desk");
  }
}

export function loadProductions(): AdvisorProduction[] {
  if (!canStore()) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AdvisorProduction[];
    return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveProduction(p: AdvisorProduction): AdvisorProduction[] {
  const list = [p, ...loadProductions().filter((x) => x.id !== p.id)].slice(0, 50);
  if (canStore()) window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  return list;
}

export function deleteProduction(id: string): AdvisorProduction[] {
  const list = loadProductions().filter((x) => x.id !== id);
  if (canStore()) window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  return list;
}
