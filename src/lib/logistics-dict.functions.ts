/**
 * Server functions — מילון לוגיסטי מלא + העשרת ידע מוצר + אדמין/סטודיו
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadLogisticsDict,
  updateLogisticsDictItem,
  type LogisticsDictPayload,
  type LogisticsDictUpdateInput,
} from "./logistics-dict.server";
import {
  enrichProductKnowledge,
  type ProductKnowledge,
  type ProductKnowledgeInput,
} from "./product-knowledge.server";

export type { LogisticsDictItem, LogisticsDictPayload } from "./logistics-dict.server";
export type { ProductKnowledge, ProductKnowledgeInput };
export type { LogisticsDictUpdateInput };

/** קטלוג מלא ממילון_לוגיסט (cache ~10 דק׳ בשרת) */
export const getLogisticsDictFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<LogisticsDictPayload> => {
    return loadLogisticsDict(false);
  },
);

/** רענון כפוי של המטמון */
export const refreshLogisticsDictFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<LogisticsDictPayload> => {
    return loadLogisticsDict(true);
  },
);

/** העשרת ידע טכני למוצר בודד (גיליון + URL + Gemini) */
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
  .handler(async ({ data }): Promise<ProductKnowledge> => {
    return enrichProductKnowledge(data);
  });

/** עדכון מוצר במילון (אדמין) — סרטון, טקסט טכני, מדיה */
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
  .handler(async ({ data }) => {
    return updateLogisticsDictItem(data);
  });
