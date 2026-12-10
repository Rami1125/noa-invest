/**
 * בניית פקודה מלאה ליועץ הטכני + QA בסיסי
 * כולל לוגיקת התאמת קהלים דינמית
 */
import type {
  AdvisorAudience,
  AdvisorContentType,
  AdvisorDetailLevel,
  AdvisorTargetTool,
} from "./master";
import {
  AUDIENCE_LABELS,
  CONTENT_TYPE_LABELS,
  DETAIL_LABELS,
  TOOL_LABELS,
  getAudienceAdaptation,
} from "./master";

export type BuildPromptInput = {
  topic: string;
  contentType: AdvisorContentType;
  audience: AdvisorAudience;
  detailLevel: AdvisorDetailLevel;
  products: string;
  sources: string;
  notes: string;
  masterVersion: string;
  masterInstructions: string;
  targetTool: AdvisorTargetTool;
};

export type QaItem = {
  id: string;
  label: string;
  ok: boolean;
  severity: "critical" | "major" | "minor";
  hint?: string;
};

export type BuildPromptResult = {
  prompt: string;
  qa: QaItem[];
  allCriticalPassed: boolean;
  canCopy: boolean;
};

function slidesStructure(
  detail: AdvisorDetailLevel,
  audience: AdvisorAudience,
): string {
  const adapt = getAudienceAdaptation(audience);

  const extra =
    detail === "deep"
      ? "\nניתן להרחיב שקפים משניים אך אין לוותר על 8 שלבי הליבה."
      : detail === "brief"
        ? "\nשמור על טקסט קצר בכל שקף — כותרת + 3–5 נקודות. מוכן להעתקה."
        : "";

  if (audience === "customers") {
    return `
מבנה מצגת / מחברת חובה (8 חלקים) — מותאם ללקוחות החברה:
1. פתיחה מסקרנת — כותרת, ח. סבן, מסר מרכזי ברור ללקוח.
2. מה הלקוח רוצה להשיג + שאלות שהוא שואל את עצמו.
3. הפתרון המקצועי בשפה פשוטה — למה זה עובד.
4. הכרת המוצרים — שם + למה צריך אותו (בלי סלנג דלפק מיותר).
5. סדר העבודה הפשוט שלב אחר שלב.
6. רשימת קניות מומלצת + הסבר קצר לכל פריט.
7. טעויות נפוצות שכדאי להימנע מהן.
8. ${adapt.summaryLabel} + טקסט מוכן לשליחה בוואטסאפ.
${extra}`.trim();
  }

  if (audience === "contractors") {
    return `
מבנה מצגת / מחברת חובה (8 חלקים) — מותאם לקבלנים ומנהלי עבודה:
1. פתיחה מקצועית + הערך העסקי (זמן / כסף / איכות).
2. זיהוי תנאי השטח + שאלות אבחון מקצועיות.
3. הפתרון והשיטה המומלצת.
4. הכרת המוצרים (מק״ט + שם + יתרון בשטח).
5. סדר עבודה יעיל + נקודות לחיסכון בזמן.
6. מוצרים משלימים שחוסכים כסף/זמן + כמויות משוערות.
7. טעויות יקרות בשטח ואיך להימנע.
8. ${adapt.summaryLabel}.
${extra}`.trim();
  }

  if (audience === "pros") {
    return `
מבנה מצגת / מחברת חובה (8 חלקים) — מותאם לאנשי מקצוע ובעלי מלאכה:
1. פתיחה מקצועית + מסר טכני מרכזי.
2. תנאי שטח ובדיקות מקדימות.
3. השיטה המומלצת + מגבלות.
4. הכרת המוצרים לעומק (מק״ט + שם + התאמות).
5. שלבי ביצוע מדויקים.
6. חלופות ומוצרים משלימים מקצועיים.
7. בקרת איכות + טעויות נפוצות מקצועיות.
8. ${adapt.summaryLabel}.
${extra}`.trim();
  }

  // ברירת מחדל = desk
  return `
מבנה מצגת / מחברת חובה (8 חלקים) — מותאם לנציגי דלפק:
1. פתיחה מסקרנת — כותרת, ח. סבן, מסר מרכזי.
2. זיהוי הבעיה בשטח + שאלות אבחון (פתוחות + סגורות).
3. הפתרון המקצועי בקצרה — שיטה, יתרונות, מגבלות.
4. הכרת המוצרים — מק״ט + שם רשמי + סלנג מהמילון + שימוש.
5. מדריך יישום שלב אחר שלב — קצר וברור לדלפק.
6. מוצרים משלימים + דוגמת שיחה מלאה (לקוח → שאלה פתוחה → סגורה → פתרון → מוצר → משלים → CTA).
7. טעויות נפוצות ובקרת איכות.
8. ${adapt.summaryLabel}.
${extra}`.trim();
}

function videoStructure(audience: AdvisorAudience): string {
  const adapt = getAudienceAdaptation(audience);
  return `
מבנה תסריט וידאו (מותאם לקהל: ${AUDIENCE_LABELS[audience]}):
- פתיחה 5–8 שנ׳: הבעיה / הצורך.
- אבחון 10–15 שנ׳: שאלות מותאמות לקהל.
- פתרון 20–30 שנ׳: שלבי עבודה.
- מוצרים 15–20 שנ׳: מק״ט + שם מהמילון + משלימים מוצדקים.
- סגירה 8–12 שנ׳: ${adapt.summaryLabel} + CTA.
קריינות עברית, כתוביות קצרות, ללא המצאת נתונים.
טון: ${adapt.tone}`.trim();
}

function guideStructure(audience: AdvisorAudience): string {
  const adapt = getAudienceAdaptation(audience);
  return `
מבנה מדריך (מותאם לקהל: ${AUDIENCE_LABELS[audience]}):
1. מתי משתמשים / מתי לא.
2. הכנת תשתית.
3. חומרים וכלים (מק״ט מהמילון).
4. שלבי ביצוע ממוספרים.
5. בקרת איכות וטעויות נפוצות.
6. מוצרים משלימים (רק אם נחוצים).
7. ${adapt.summaryLabel}.
טון: ${adapt.tone}`.trim();
}


function podcastStructure(detail: AdvisorDetailLevel, audience: AdvisorAudience): string {
  const adapt = getAudienceAdaptation(audience);
  const length =
    detail === "brief"
      ? "עד 4 דקות. פורמט Audio Overview: Brief, קריין אחד."
      : detail === "deep"
        ? "8–12 דקות. מותר Deep Dive עם שני מנחים, ועדיין עברית קלילה בלי ז'רגון."
        : "6–8 דקות. פורמט מועדף: Brief, קריין אחד. Deep Dive רק אם מתבקש במפורש.";

  return `
מבנה פודקסט הדרכת דלפק — שיווק, מכירה ופסיכולוגיית לקוח בחנות חומרי בניין.
אורך: ${length}
שפה: עברית מדוברת קלילה, כמו הסבר לעובד חדש בדלפק. בלי מונחי שיווק באנגלית ובלי הרצאה.
טון: ${adapt.tone}
CTA: ${adapt.cta}

פרקים (בנה את התסריט המלא, לא תקציר):
1. פתיחה — למה הלקוח בדלפק חושש לטעות, ומה התפקיד של הנציג.
2. אבחון — שאלות פתוחות ואז סגורות, מותאמות לנושא ולקהל.
3. שיטת מכירה — הקשבה, שיקוף הצורך, התאמת פתרון אחד. בלי לדחוף.
4. המוצר — רק מק״ט + שם + סלנג מהמילון. למה דווקא הוא, במשפט אחד.
5. משלים — רק אם חוסך טעות או ביקור חוזר. אחרת אמור במפורש שאין צורך.
6. התנגדויות — "יקר", "אני רק שואל", "כבר יש לי משהו". תשובה קצרה ורגועה לכל אחת.
7. סגירה — ${adapt.summaryLabel}. משפט אחד שאפשר לשלוח בוואטסאפ.

בסוף, אחרי התסריט, הוסף שלוש הנחיות Studio נפרדות (אותם פרקים):
- AUDIO: שפה עברית, האורך שלמעלה, פוקוס "הדרכת מכירה קלילה לדלפק בחנות חומרי בניין".
- SLIDES: מצגת קצרה, שקף אחד לכל פרק, כותרת + עד 4 נקודות, הערת מרצה של משפט.
- VIDEO: Video Overview קצר (Explainer), עד 90 שניות, אותם מסרים, בלי המצאת אריזה.
${detail === "deep" ? "אפשר להרחיב דוגמת שיחה מלאה (לקוח → נציג) בכל פרק." : "שמור כל פרק קצר. דוגמה אחת, לא שתיים."}
`.trim();
}

export function buildAdvisorPrompt(input: BuildPromptInput): BuildPromptResult {
  const topic = input.topic.trim();
  const adapt = getAudienceAdaptation(input.audience);

  const structure =
    input.contentType === "podcast"
      ? podcastStructure(input.detailLevel, input.audience)
      : input.contentType === "slides" || input.contentType === "desk_training"
        ? slidesStructure(input.detailLevel, input.audience)
        : input.contentType === "video"
          ? videoStructure(input.audience)
          : guideStructure(input.audience);

  const toolHint =
    input.contentType === "podcast"
      ? "הפק חבילה ל-NotebookLM: תסריט מלא בעברית קלילה (המקור שמעלים), ואז הנחיות Audio Overview, Slide Deck ו-Video Overview על אותם פרקים. אל תייצר קובץ שמע — כתוב את מה שהקריין אומר."
      : input.targetTool === "notebooklm"
        ? "הפק מצגת מלאה לפי המבנה. כל שקף = מסר אחד. הערות מרצה קצרות. מוכן להעתקה למחברת ולוואטסאפ."
      : input.targetTool === "gemini"
        ? "בצע מחקר/ניתוח רק ממקורות שסופקו. אל תמציא מפרטים. סמן פערים. השתמש במילון הלוגיסטי כשמצוין."
        : input.targetTool === "google_vids"
          ? "הפק תסריט מחולק לזמנים + הנחיות ויזואל לכל מקטע."
          : "הפק רשימת הנחיות תמונה (prompts) להמחשה בלבד — ללא לוגו/אריזה בדויה. סמן AI illustration. העדף imageUrl אמיתי מהמילון.";

  const prompt = `
=== METADATA ===
MASTER_VERSION: ${input.masterVersion}
CREATED_AT: ${new Date().toISOString()}
OUTPUT: ${CONTENT_TYPE_LABELS[input.contentType]}
AUDIENCE: ${AUDIENCE_LABELS[input.audience]}
DETAIL: ${DETAIL_LABELS[input.detailLevel]}
TARGET_TOOL: ${TOOL_LABELS[input.targetTool]}
BRAND: ח. סבן חומרי בניין (1994) בע\"מ

=== TECHNICAL_ADVISOR_MASTER (חובה — אל תתעלם) ===
${input.masterInstructions}

=== התאמת קהל יעד (חובה) ===
קהל: ${AUDIENCE_LABELS[input.audience]}
טון נדרש: ${adapt.tone}
סגנון שאלות: ${adapt.questionsStyle}
CTA מומלץ: ${adapt.cta}
מיקוד מבנה: ${adapt.structureFocus}
רמת עומק: ${adapt.depth}
איסורים: ${adapt.forbidden}

דוגמאות שאלות פתוחות (התאם לנושא):
${adapt.exampleOpenQuestions.map((q) => `- ${q}`).join("\n")}

דוגמאות שאלות סגורות (התאם לנושא):
${adapt.exampleClosedQuestions.map((q) => `- ${q}`).join("\n")}

=== בקשת הפקה ===
נושא: ${topic || "(חסר נושא)"}
סוג תוכן: ${CONTENT_TYPE_LABELS[input.contentType]}
קהל יעד: ${AUDIENCE_LABELS[input.audience]}
רמת פירוט: ${DETAIL_LABELS[input.detailLevel]}
סגנון עיצוב: Premium · #F3F7FB / #102A43 / #1769AA / #20A4C8 · RTL · Heebo

מוצרים רלוונטיים (אם צוינו — השתמש בשמות אלה בלבד, כולל מק״ט וסלנג מהמילון):
${input.products.trim() || "לא צוינו — אל תמציא שמות מוצר. השתמש בתיאור כללי או ציין שחסר מקור מהמילון הלוגיסטי."}

מקורות מקצועיים להסתמכות:
${input.sources.trim() || "לא צורפו — כל נתון טכני יסומן «נדרש אימות מול המפרט הטכני של היצרן»."}

הערות מיוחדות:
${input.notes.trim() || "—"}

=== מבנה נדרש ===
${structure}

=== כלי יעד ===
${toolHint}

=== תמונות ===
- לכל שקף/מקטע: הגדר תמונה מומלצת — העדף imageUrl אמיתי מהמילון הלוגיסטי.
- הפרד: מוצר אמיתי / המחשה AI / צילום ביצוע אמיתי.
- אין AI כאילו תצלום מוצר יצרן.

=== בקרת אמינות + מילון לוגיסטי ===
- אין נתונים מומצאים.
- מוצרים: רק מק״ט + שם + סלנג שקיימים במילון הלוגיסטי (או שצוינו בשדה מוצרים).
- תמונות: העדף imageUrl אמיתי מהמילון; אחרת סמן "נדרשת תמונה מהקטלוג".
- חובה: לפחות 2 שאלות פתוחות + 2 שאלות סגורות לדוגמה (מותאמות לקהל ולנושא).
- חובה: התאמה מלאה לטון ולאיסורים של הקהל שנבחר.
- יש סיכום מעשי לפי סוג הקהל.

הפק את התוצר המלא לפי הכלי. אל תתאר רק איך ליצור — בנה את התוכן עצמו.
`.trim();

  const qa: QaItem[] = [
    {
      id: "master",
      label: "הנחיות MASTER הוחלו בפקודה",
      ok: input.masterInstructions.length > 100 && prompt.includes("TECHNICAL_ADVISOR_MASTER"),
      severity: "critical",
    },
    {
      id: "topic",
      label: "הנושא ברור",
      ok: topic.length >= 3,
      severity: "critical",
      hint: "הזן נושא הפקה (למשל: הכנה לחורף – איטום ובידוד)",
    },
    {
      id: "audience",
      label: "קהל יעד מוגדר",
      ok: Boolean(input.audience),
      severity: "critical",
    },
    {
      id: "audience_adapt",
      label: "התאמת קהל יעד הוחלה בפקודה",
      ok: prompt.includes("התאמת קהל יעד") && prompt.includes(AUDIENCE_LABELS[input.audience]),
      severity: "critical",
    },
    {
      id: "structure",
      label: "קיים רצף מקצועי / מבנה 8 שקפים",
      ok: prompt.includes("מבנה") || prompt.includes("שקף"),
      severity: "major",
    },
    {
      id: "no_invent",
      label: "כללי איסור המצאת נתונים כלולים",
      ok: prompt.includes("אין להמציא") || prompt.includes("נדרש אימות"),
      severity: "critical",
    },
    {
      id: "sales",
      label: "מכירה חכמה / דוגמת שיחה / CTA",
      ok: prompt.includes("שיחה") || prompt.includes("מכירה") || prompt.includes("CTA"),
      severity: "major",
    },
    {
      id: "questions",
      label: "שאלות פתוחות וסגורות",
      ok: prompt.includes("פתוחות") || prompt.includes("סגורות") || prompt.includes("אבחון"),
      severity: "major",
    },
    {
      id: "images",
      label: "הנחיות תמונות / מילון",
      ok: prompt.includes("המחשה") || prompt.includes("imageUrl"),
      severity: "minor",
    },
    {
      id: "tool",
      label: "הפקודה מותאמת לכלי היעד",
      ok: prompt.includes(input.targetTool) || prompt.includes(TOOL_LABELS[input.targetTool]),
      severity: "major",
    },
    {
      id: "sources",
      label: "מקורות / סימון חוסר מקור",
      ok: true,
      severity: "minor",
      hint: input.sources.trim() ? undefined : "לא צורפו מקורות — הנתונים יסומנו לאימות",
    },
  ];

  const allCriticalPassed = qa.filter((q) => q.severity === "critical").every((q) => q.ok);
  const canCopy = allCriticalPassed && topic.length >= 3;

  return { prompt, qa, allCriticalPassed, canCopy };
}
