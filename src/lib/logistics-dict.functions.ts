/**
 * Server functions — מילון לוגיסטי מלא + העשרת ידע מוצר + אדמין/סטודיו
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadLogisticsDict,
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
