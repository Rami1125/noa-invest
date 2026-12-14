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

/** עדכון במטמון בלבד (fallback בטוח ל-build) */
async function updateLogisticsDictItem(input: LogisticsDictUpdateInput) {
  const sku = String(input.sku || "").trim();
  if (!sku) return { ok: false as const, error: "חסר מק\"ט", persisted: false };
  const payload = await loadLogisticsDict(false);
  const item = payload.items.find((it) => it.sku === sku);
  if (!item) return { ok: false as const, error: `מק\"ט ${sku} לא נמצא`, persisted: false };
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

export const getLogisticsDictFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<LogisticsDictPayload> => loadLogisticsDict(false),
);

export const refreshLogisticsDictFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<LogisticsDictPayload> => loadLogisticsDict(true),
);

export const enrichProductKnowledgeFn = createServerFn({ method: "POST" })
  .inputValidator((d: ProductKnowledgeInput) => {
    const sku = String(d?.sku || "").trim();
    if (!sku) throw new Error("חסר מק\"ט");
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
    if (!sku) throw new Error("חסר מק\"ט");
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

/** הצלבת מק\"טים מקושרים (חובה-לפני / מקשר) מול המילון הלוגיסטי */
export const resolveLinkedProductsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { skus?: string[] }) => {
    const skus = Array.isArray(d?.skus)
      ? d.skus.map((s) => String(s || "").trim()).filter(Boolean)
      : [];
    return { skus };
  })
  .handler(async ({ data }) => resolveLinkedProducts(data.skus));

export type SuggestPrerequisiteInput = {
  sku: string;
  name?: string;
  category?: string;
};

export type SuggestPrerequisiteResult = {
  suggestions: { sku: string; name: string; unit: string; reason: string }[];
  note?: string;
};

/**
 * הצעות למוצר חובה-לפני מתוך המילון:
 * אותה קטגוריה + חפיפת מילות מפתח/שם, מדורג לפי רלוונטיות.
 */
async function suggestPrerequisiteFromDict(
  input: SuggestPrerequisiteInput,
): Promise<SuggestPrerequisiteResult> {
  const sku = String(input.sku || "").trim();
  if (!sku) return { suggestions: [], note: "חסר מק\"ט" };

  const dict = await loadLogisticsDict(false);
  const self = dict.items.find((it) => it.sku === sku);
  const category = String(input.category || self?.category || "").trim();
  const name = String(input.name || self?.name || "").trim().toLowerCase();
  const nameTokens = name
    .split(/[\s\-_/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const already = new Set([
    sku,
    ...(self?.prerequisiteSkus || []),
    ...(self?.relatedSkus || []),
  ]);

  type Cand = { sku: string; name: string; unit: string; reason: string; score: number };
  const cands: Cand[] = [];

  for (const it of dict.items) {
    if (already.has(it.sku)) continue;
    if (category && it.category && it.category !== category) continue;

    let score = 0;
    const reasons: string[] = [];

    if (category && it.category === category) {
      score += 30;
      reasons.push(`קטגוריה: ${category}`);
    }

    const hay = `${it.name} ${it.keywords}`.toLowerCase();
    let tokenHits = 0;
    for (const tok of nameTokens) {
      if (hay.includes(tok)) tokenHits += 1;
    }
    if (tokenHits > 0) {
      score += Math.min(40, tokenHits * 12);
      reasons.push(`חפיפת מילים (${tokenHits})`);
    }

    // מוצרים שכבר משמשים כחובה-לפני אצל אחרים באותה קטגוריה — רמז חזק
    if ((it.prerequisiteSkus?.length || 0) === 0 && (it.relatedSkus?.length || 0) > 0) {
      score += 5;
    }

    // העדפה למוצרים עם ידע גבוה יותר
    score += Math.min(15, Math.floor((it.knowledgeScore || 0) / 10));

    if (score < 25) continue;

    cands.push({
      sku: it.sku,
      name: it.name,
      unit: it.unit || "",
      reason: reasons.join(" · ") || "התאמה חלקית",
      score,
    });
  }

  cands.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "he"));
  const top = cands.slice(0, 8).map(({ sku: s, name: n, unit, reason }) => ({
    sku: s,
    name: n,
    unit,
    reason,
  }));

  return {
    suggestions: top,
    note: top.length
      ? undefined
      : category
        ? `לא נמצאו הצעות רלוונטיות בקטגוריה "${category}"`
        : "לא נמצאו הצעות — נסו למלא קטגוריה/שם",
  };
}

export const suggestPrerequisiteFromDictFn = createServerFn({ method: "POST" })
  .inputValidator((d: SuggestPrerequisiteInput) => {
    const sku = String(d?.sku || "").trim();
    if (!sku) throw new Error("חסר מק\"ט");
    return {
      sku,
      name: d.name == null ? undefined : String(d.name),
      category: d.category == null ? undefined : String(d.category),
    } satisfies SuggestPrerequisiteInput;
  })
  .handler(async ({ data }): Promise<SuggestPrerequisiteResult> =>
    suggestPrerequisiteFromDict(data),
  );
