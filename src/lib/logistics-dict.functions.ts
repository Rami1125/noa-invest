/**
 * Server functions — מילון לוגיסטי מלא + העשרת ידע מוצר + אדמין/סטודיו
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadLogisticsDict,
  resolveLinkedProducts,
  type LogisticsDictPayload,
  type LogisticsDictItem,
} from "./logistics-dict.server";
import {
  enrichProductKnowledge,
  type ProductKnowledge,
  type ProductKnowledgeInput,
} from "./product-knowledge.server";

export type { LogisticsDictItem, LogisticsDictPayload } from "./logistics-dict.server";
export type { ProductKnowledge, ProductKnowledgeInput };

export type LogisticsDictUpdateInput = {
  sku: string;
  sheetRow?: number;
  name?: string;
  category?: string;
  unit?: string;
  keywords?: string;
  techInfo?: string;
  techUrl?: string;
  videoUrl?: string;
  mediaCode?: string;
  imageUrl?: string;
  deposit?: string;
  weightKg?: number | null;
  warehouse?: string;
  driverTruck?: string;
  adminPin?: string;
};

export type LinkedProductRow = {
  sku: string;
  name: string;
  unit: string;
  knowledgeScore: number;
};

export type PrerequisiteSuggestion = {
  sku: string;
  name: string;
  unit: string;
  reason: string;
};

/** עדכון במטמון בלבד (fallback בטוח ל-build) */
async function updateLogisticsDictItem(input: LogisticsDictUpdateInput) {
  const sku = String(input.sku || "").trim();
  if (!sku) return { ok: false as const, error: "חסר מק״ט", persisted: false };
  const payload = await loadLogisticsDict(false);
  const item = payload.items.find((it) => it.sku === sku);
  if (!item) return { ok: false as const, error: `מק״ט ${sku} לא נמצא`, persisted: false };
  const next: LogisticsDictItem = {
    ...item,
    name: input.name ?? item.name,
    category: input.category ?? item.category,
    unit: input.unit ?? item.unit,
    keywords: input.keywords ?? item.keywords,
    techInfo: input.techInfo ?? item.techInfo,
    techUrl: input.techUrl ?? item.techUrl,
    mediaCode: input.mediaCode ?? item.mediaCode,
    imageUrl: input.imageUrl ?? input.videoUrl ?? item.imageUrl,
    deposit: input.deposit ?? item.deposit,
    weightKg: input.weightKg !== undefined ? input.weightKg : item.weightKg,
    warehouse: input.warehouse ?? item.warehouse,
    driverTruck: input.driverTruck ?? item.driverTruck,
  };
  return { ok: true as const, item: next, persisted: false };
}

/**
 * הצעות "חובה-לפני" לפי קטגוריה / מילות מפתח / מוצרים שמקשרים חזרה
 */
async function suggestPrerequisiteFromDict(input: {
  sku: string;
  name?: string;
  category?: string;
}): Promise<{ suggestions: PrerequisiteSuggestion[]; note: string }> {
  const sku = String(input.sku || "").trim();
  if (!sku) return { suggestions: [], note: "חסר מק״ט" };

  const dict = await loadLogisticsDict(false);
  const self = dict.items.find((it) => it.sku === sku);
  const category = (input.category || self?.category || "").trim();
  const name = (input.name || self?.name || "").trim().toLowerCase();

  const already = new Set([
    sku,
    ...(self?.prerequisiteSkus || []),
    ...(self?.relatedSkus || []),
  ]);

  type Cand = PrerequisiteSuggestion & { score: number };
  const cands: Cand[] = [];

  for (const it of dict.items) {
    if (already.has(it.sku)) continue;

    let score = 0;
    const reasons: string[] = [];

    if ((it.relatedSkus || []).includes(sku) || (it.prerequisiteSkus || []).includes(sku)) {
      score += 40;
      reasons.push("מקושר הפוך במילון");
    }

    if (category && it.category && it.category === category) {
      score += 20;
      reasons.push("אותה קטגוריה");
    }

    const hay = `${it.name} ${it.keywords || ""}`.toLowerCase();
    if (name) {
      const tokens = name.split(/\s+/).filter((t) => t.length >= 3);
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (hits > 0) {
        score += hits * 8;
        reasons.push("התאמת שם/סלנג");
      }
    }

    if (/גבס|לוח/.test(name) && /פרופיל|ניצב|מסלול|בורג/.test(hay)) {
      score += 25;
      reasons.push("מערכת גבס טיפוסית");
    }
    if (/בלוק|בטון/.test(name) && /מלט|טיט|דבק/.test(hay)) {
      score += 25;
      reasons.push("חומר מליטה לבלוקים");
    }
    if (/צבע|שליכט/.test(name) && /פריימר|יסוד|מברשת|רולר/.test(hay)) {
      score += 20;
      reasons.push("הכנה לצביעה");
    }

    if (score < 20) continue;
    cands.push({
      sku: it.sku,
      name: it.name,
      unit: it.unit || "",
      reason: reasons.join(" · ") || "התאמה חלקית",
      score,
    });
  }

  cands.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "he"));
  const suggestions = cands.slice(0, 8).map(({ score: _s, ...rest }) => rest);

  return {
    suggestions,
    note: suggestions.length
      ? ""
      : "לא נמצאו הצעות אוטומטיות — יש להזין ידנית לפי יצרן",
  };
}

export const getLogisticsDictFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<LogisticsDictPayload> => loadLogisticsDict(false),
);

export const refreshLogisticsDictFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<LogisticsDictPayload> => loadLogisticsDict(true),
);

export const enrichProductKnowledgeFn = createServerFn({ method: "POST" })
  .inputValidator((d: ProductKnowledgeInput) => {
    const sku = String(d?.sku || "").trim();
    if (!sku) throw new Error('חסר מק"ט');
    return {
      sku,
      name: String(d.name || "").trim(),
      category: String(d.category || "").trim(),
      unit: String(d.unit || "").trim(),
      keywords: String(d.keywords || "").trim(),
      techInfo: String(d.techInfo || "").trim(),
      techUrl: String(d.techUrl || "").trim(),
      deposit: String(d.deposit || "").trim(),
      weightKg: d.weightKg == null ? null : Number(d.weightKg),
      warehouse: String(d.warehouse || "").trim(),
      listPrice: d.listPrice == null ? null : Number(d.listPrice),
      netPrice: d.netPrice == null ? null : Number(d.netPrice),
    } satisfies ProductKnowledgeInput;
  })
  .handler(async ({ data }): Promise<ProductKnowledge> => enrichProductKnowledge(data));

export const updateLogisticsDictItemFn = createServerFn({ method: "POST" })
  .inputValidator((d: LogisticsDictUpdateInput) => {
    const sku = String(d?.sku || "").trim();
    if (!sku) throw new Error('חסר מק"ט');
    return {
      sku,
      sheetRow: d.sheetRow == null ? undefined : Number(d.sheetRow),
      name: d.name == null ? undefined : String(d.name),
      category: d.category == null ? undefined : String(d.category),
      unit: d.unit == null ? undefined : String(d.unit),
      keywords: d.keywords == null ? undefined : String(d.keywords),
      techInfo: d.techInfo == null ? undefined : String(d.techInfo),
      techUrl: d.techUrl == null ? undefined : String(d.techUrl),
      videoUrl: d.videoUrl == null ? undefined : String(d.videoUrl),
      mediaCode: d.mediaCode == null ? undefined : String(d.mediaCode),
      imageUrl: d.imageUrl == null ? undefined : String(d.imageUrl),
      deposit: d.deposit == null ? undefined : String(d.deposit),
      weightKg: d.weightKg === undefined ? undefined : d.weightKg == null ? null : Number(d.weightKg),
      warehouse: d.warehouse == null ? undefined : String(d.warehouse),
      driverTruck: d.driverTruck == null ? undefined : String(d.driverTruck),
      adminPin: d.adminPin == null ? undefined : String(d.adminPin),
    } satisfies LogisticsDictUpdateInput;
  })
  .handler(async ({ data }) => updateLogisticsDictItem(data));

/** שליפת שמות מוצרים מקושרים לפי מק״טים (חובה-לפני / מקשר) */
export const resolveLinkedProductsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { skus?: string[] } = {}) => {
    const skus = Array.isArray(d?.skus)
      ? d.skus.map((s) => String(s || "").trim()).filter(Boolean)
      : [];
    return { skus };
  })
  .handler(async ({ data }): Promise<LinkedProductRow[]> => {
    return resolveLinkedProducts(data.skus);
  });

/** הצעות מוצר חובה-לפני מתוך המילון */
export const suggestPrerequisiteFromDictFn = createServerFn({ method: "POST" })
  .inputValidator((d: { sku?: string; name?: string; category?: string } = {}) => {
    const sku = String(d?.sku || "").trim();
    if (!sku) throw new Error('חסר מק"ט');
    return {
      sku,
      name: d?.name == null ? undefined : String(d.name),
      category: d?.category == null ? undefined : String(d.category),
    };
  })
  .handler(async ({ data }) => suggestPrerequisiteFromDict(data));
