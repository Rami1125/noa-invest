/**
 * Server functions — מילון לוגיסטי מלא + העשרת ידע מוצר + אדמין/סטודיו
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadLogisticsDict,
  updateLogisticsDictItem,
  resolveLinkedProducts,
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

/** עדכון מוצר במילון (אדמין) — סרטון, טקסט טכני, מדיה, מחיר מבוקר, מוצרים מקשרים */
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
      listPrice: d.listPrice === undefined ? undefined : d.listPrice == null ? null : Number(d.listPrice),
      netPrice: d.netPrice === undefined ? undefined : d.netPrice == null ? null : Number(d.netPrice),
      discountPct: d.discountPct === undefined ? undefined : d.discountPct == null ? null : Number(d.discountPct),
      confirmPriceChange: d.confirmPriceChange === true,
      prerequisiteSkus: Array.isArray(d.prerequisiteSkus)
        ? d.prerequisiteSkus.map(String)
        : undefined,
      relatedSkus: Array.isArray(d.relatedSkus) ? d.relatedSkus.map(String) : undefined,
      adminPin: d.adminPin == null ? undefined : String(d.adminPin),
    } satisfies LogisticsDictUpdateInput;
  })
  .handler(async ({ data }) => {
    return updateLogisticsDictItem(data);
  });

/** פתרון שמות למוצרים מקשרים / חובה לפני */
export const resolveLinkedProductsFn = createServerFn({ method: "POST" })
  .inputValidator((d: { skus?: string[] }) => ({
    skus: Array.isArray(d?.skus) ? d.skus.map(String) : [],
  }))
  .handler(async ({ data }) => {
    return resolveLinkedProducts(data.skus);
  });

/**
 * הצעת מוצר חובה-לפני / מקשר מתוך המילון (לא מהרשת בלבד).
 * מחפש באותה קטגוריה מילות מפתח כמו פריימר / יסוד / אקווה.
 * תוצאה להצגה באדמין — השמירה רק אחרי אישור מנהל.
 */
export const suggestPrerequisiteFromDictFn = createServerFn({ method: "POST" })
  .inputValidator((d: { sku?: string; name?: string; category?: string }) => ({
    sku: String(d?.sku || "").trim(),
    name: String(d?.name || "").trim(),
    category: String(d?.category || "").trim(),
  }))
  .handler(async ({ data }) => {
    const dict = await loadLogisticsDict(false);
    const nameL = data.name.toLowerCase();
    const cat = data.category;

    const primerHints = ["פריימר", "יסוד", "primer", "אקווה", "הכנה", "בונדר", "סילר", "סיילר"];
    const isPaintFamily =
      /צבע|סופרקריט|סופרקריל|acrylic|אקריל|סיד|טיח|שליכט|גבס/i.test(nameL + " " + cat);

    const candidates = dict.items
      .filter((it) => it.sku !== data.sku)
      .filter((it) => {
        const blob = `${it.name} ${it.keywords} ${it.category}`.toLowerCase();
        const hintHit = primerHints.some((h) => blob.includes(h.toLowerCase()));
        if (!hintHit) return false;
        if (cat && it.category && it.category === cat) return true;
        if (isPaintFamily) return true;
        return hintHit;
      })
      .slice(0, 8)
      .map((it) => ({
        sku: it.sku,
        name: it.name,
        unit: it.unit,
        category: it.category,
        knowledgeScore: it.knowledgeScore,
        reason: "נמצא במילון לפי מילות מפתח יסוד/פריימר — יש לאמת מול יצרן לפני שמירה",
      }));

    return {
      forSku: data.sku,
      forName: data.name,
      suggestions: candidates,
      note:
        candidates.length === 0
          ? "לא נמצא מוצר חובה-לפני אוטומטי במילון. חפשו ידנית מק\"ט פריימר/יסוד והזינו בשדה חובה_לפני."
          : "הצעות מהמילון בלבד. אין סימון חובה ללא מפרט יצרן מאומת.",
    };
  });
