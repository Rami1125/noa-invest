/**
 * זיכרון נרמול מתמשך מהזמנה להזמנה + זיהוי לקוח במאגר + הזרקת הזמנה מנורמלת
 * משתמש ב-order-memory.server.ts (דינמי בתוך handlers כדי למנוע דליפת fs/path לקליינט).
 */
import { createServerFn } from "@tanstack/react-start";
import { normalizeHebrew } from "./new-order/hebrew-normalize";
import type { InjectNewOrderPayload } from "./new-order/types";

export interface LearnedRule {
  id: string;
  slang: string;
  sku: string;
  officialName: string;
  unit?: string | undefined;
  category?: string | undefined;
  note?: string | undefined;
  hitCount: number;
  customerNo?: string | undefined;
  learnedFromOrderId?: string | undefined;
  updatedAt: string;
}

export interface SavedNormalizedLine {
  originalName: string;
  sku: string | null;
  officialName: string;
  quantity: number | null;
  unit: string;
  status: "matched" | "not_found";
  depositCode: string;
  depositUnits: number;
  weightKg: number | null;
}

export interface SavedNormalizedOrder {
  id: string;
  createdAt: string;
  rawMessage: string;
  customerNo: string;
  customerName: string;
  isNewCustomer: boolean;
  address: string;
  contactPhone: string;
  warehouse: string;
  driver: string;
  totalWeightKg: number;
  totalWeightTons: number;
  deposit60002: number;
  deposit60060: number;
  deposit60006: number;
  deposit60004: number;
  lines: SavedNormalizedLine[];
  rulesSavedCount: number;
  status: "saved" | "injected" | "failed";
  injectedOrderId?: string | undefined;
  driveFolderUrl?: string | undefined;
  whatsappMessage?: string | undefined;
  injectError?: string | undefined;
}

export interface NormalizationMemoryStore {
  version: 1;
  rules: LearnedRule[];
  history: SavedNormalizedOrder[];
  updatedAt: string;
}

export interface CustomerCandidate {
  customerNo: string;
  name: string;
  address: string;
  phone: string;
  source: "index" | "notes";
}

export interface CustomerLookupResult {
  status: "matched" | "not_found";
  matched: CustomerCandidate | null;
  candidates: CustomerCandidate[];
  queryName: string;
  queryNo: string;
}

export interface SaveAndInjectRequest {
  rawMessage: string;
  customerNo: string;
  customerName: string;
  isNewCustomer: boolean;
  address: string;
  contactPhone?: string | undefined;
  contactName?: string | undefined;
  deliveryDate?: string | undefined;
  deliveryWindow?: string | undefined;
  warehouse: string;
  driver: string;
  notes?: string | undefined;
  totalWeightKg: number;
  totalWeightTons: number;
  deposit60002: number;
  deposit60060: number;
  deposit60006: number;
  deposit60004: number;
  lines: SavedNormalizedLine[];
  rulesToLearn: Array<{
    slang: string;
    sku: string;
    officialName?: string | undefined;
    unit?: string | undefined;
    category?: string | undefined;
    note?: string | undefined;
  }>;
  injectToSheet: boolean;
}

export const getNormalizationMemoryFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<NormalizationMemoryStore> => {
    const { readMemoryStoreServer } = await import("./order-memory.server");
    return readMemoryStoreServer();
  },
);

export const saveLearnedRulesFn = createServerFn({ method: "POST" })
  .validator(
    (d: {
      rules: Array<{
        slang: string;
        sku: string;
        officialName?: string | undefined;
        unit?: string | undefined;
        category?: string | undefined;
        note?: string | undefined;
        customerNo?: string | undefined;
        learnedFromOrderId?: string | undefined;
      }>;
    }) => ({
      rules: Array.isArray(d?.rules) ? d.rules.slice(0, 100) : [],
    }),
  )
  .handler(async ({ data }): Promise<{ store: NormalizationMemoryStore; savedCount: number }> => {
    const {
      mergeRulesIntoList,
      readMemoryStoreServer,
      withMemoryLock,
      writeMemoryStoreServer,
    } = await import("./order-memory.server");

    return withMemoryLock(async () => {
      const store = await readMemoryStoreServer();
      const { merged, addedOrUpdated } = mergeRulesIntoList(store.rules, data.rules);
      const next: NormalizationMemoryStore = {
        ...store,
        rules: merged,
        updatedAt: new Date().toISOString(),
      };
      await writeMemoryStoreServer(next);
      return { store: next, savedCount: addedOrUpdated };
    });
  });

export const deleteLearnedRuleFn = createServerFn({ method: "POST" })
  .validator((d: { id: string }) => ({ id: String(d?.id || "").trim() }))
  .handler(async ({ data }): Promise<NormalizationMemoryStore> => {
    const { readMemoryStoreServer, withMemoryLock, writeMemoryStoreServer } = await import(
      "./order-memory.server"
    );

    return withMemoryLock(async () => {
      const store = await readMemoryStoreServer();
      const next: NormalizationMemoryStore = {
        ...store,
        rules: store.rules.filter((r) => r.id !== data.id),
        updatedAt: new Date().toISOString(),
      };
      await writeMemoryStoreServer(next);
      return next;
    });
  });

export const lookupCustomerInRepoFn = createServerFn({ method: "POST" })
  .validator((d: { customerName?: string; customerNo?: string }) => ({
    customerName: String(d?.customerName || "").trim(),
    customerNo: String(d?.customerNo || "").trim(),
  }))
  .handler(async ({ data }): Promise<CustomerLookupResult> => {
    const [{ loadCustomerIndex }, { realDeps }] = await Promise.all([
      import("./customer-history.server"),
      import("./ai.functions"),
    ]);

    const queryNo = data.customerNo.replace(/\D/g, "");
    const queryName = data.customerName;
    const normQueryName = normalizeHebrew(queryName);

    const [indexRes, notesRes] = await Promise.allSettled([
      loadCustomerIndex(),
      realDeps.loadNotes(),
    ]);

    const byKey: Record<string, CustomerCandidate> = {};

    if (indexRes.status === "fulfilled") {
      for (const c of indexRes.value) {
        const no = String(c.customerNo || "").trim();
        const name = String(c.name || "").trim();
        if (!no && !name) continue;
        const key = no || normalizeHebrew(name);
        byKey[key] = {
          customerNo: no,
          name: name || no,
          address: String(c.address || "").trim(),
          phone: "",
          source: "index",
        };
      }
    }

    if (notesRes.status === "fulfilled") {
      for (const n of notesRes.value as Record<string, unknown>[]) {
        const no = String(n["customerNo"] || "").trim();
        const name = String(n["customer"] || "").trim();
        if (!no && !name) continue;
        const key = no || normalizeHebrew(name);
        if (!byKey[key]) {
          byKey[key] = {
            customerNo: no,
            name: name || no,
            address: String(n["address"] || "").trim(),
            phone: String(n["phone"] || n["contactPhone"] || "").trim(),
            source: "notes",
          };
        } else if (!byKey[key].address && n["address"]) {
          byKey[key].address = String(n["address"]).trim();
        }
      }
    }

    const all = Object.values(byKey);
    if (!queryNo && !normQueryName) {
      return {
        status: "not_found",
        matched: null,
        candidates: [],
        queryName,
        queryNo,
      };
    }

    if (queryNo) {
      const exactNo = all.find((c) => c.customerNo.replace(/\D/g, "") === queryNo);
      if (exactNo) {
        return { status: "matched", matched: exactNo, candidates: [exactNo], queryName, queryNo };
      }
    }

    if (normQueryName.length >= 2) {
      const exactName = all.find((c) => normalizeHebrew(c.name) === normQueryName);
      if (exactName) {
        return {
          status: "matched",
          matched: exactName,
          candidates: [exactName],
          queryName,
          queryNo,
        };
      }
    }

    const scored: Array<{ c: CustomerCandidate; score: number }> = [];
    const tokens = normQueryName.split(/\s+/).filter((t) => t.length >= 2);
    for (const c of all) {
      let score = 0;
      const cn = normalizeHebrew(c.name);
      const cNoDigits = c.customerNo.replace(/\D/g, "");
      if (queryNo && cNoDigits && cNoDigits.includes(queryNo)) score += 60;
      if (normQueryName && cn.includes(normQueryName)) score += 50;
      for (const tok of tokens) {
        if (cn.includes(tok)) score += 18;
      }
      if (score >= 18) scored.push({ c, score });
    }
    scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name, "he"));
    const candidates = scored.slice(0, 6).map((s) => s.c);

    const top = scored[0];
    if (
      top &&
      top.score >= 50 &&
      (scored.length === 1 || (scored[1] && top.score - scored[1].score >= 20))
    ) {
      return { status: "matched", matched: top.c, candidates, queryName, queryNo };
    }

    return { status: "not_found", matched: null, candidates, queryName, queryNo };
  });

export const saveAndInjectNormalizedOrderFn = createServerFn({ method: "POST" })
  .validator((d: SaveAndInjectRequest) => {
    const customerName = String(d?.customerName || "").trim();
    if (!customerName) throw new Error("יש להזין שם לקוח לפני שמירה או הזרקת הזמנה");
    if (!Array.isArray(d?.lines) || !d.lines.length) {
      throw new Error("אין שורות מנורמלות לשמירה");
    }
    return {
      ...d,
      rawMessage: String(d.rawMessage || "").trim(),
      customerNo: String(d.customerNo || "").trim(),
      customerName,
      isNewCustomer: Boolean(d.isNewCustomer),
      address: String(d.address || "").trim(),
      contactPhone: String(d.contactPhone || "").trim(),
      contactName: String(d.contactName || "").trim(),
      deliveryDate: String(d.deliveryDate || "").trim(),
      deliveryWindow: String(d.deliveryWindow || "").trim(),
      warehouse: String(d.warehouse || "החרש 10").trim(),
      driver: String(d.driver || "חכמת").trim(),
      notes: String(d.notes || "").trim(),
      injectToSheet: Boolean(d.injectToSheet),
    };
  })
  .handler(
    async ({
      data,
    }): Promise<{
      order: SavedNormalizedOrder;
      store: NormalizationMemoryStore;
      rulesSavedCount: number;
    }> => {
      const [{ appendHistoryAndRulesServer }, { injectNewOrderServer }] = await Promise.all([
        import("./order-memory.server"),
        import("./new-order/api"),
      ]);

      const localId = `NORM-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`;
      const effectiveCustomerNo = data.customerNo || (data.isNewCustomer ? "500500" : "");
      const isPendingComax = data.isNewCustomer || effectiveCustomerNo === "500500";
      const matchedLines = data.lines.filter((l) => l.status === "matched" && l.sku);

      let status: SavedNormalizedOrder["status"] = "saved";
      let injectedOrderId: string | undefined;
      let driveFolderUrl: string | undefined;
      let whatsappMessage: string | undefined;
      let injectError: string | undefined;

      if (data.injectToSheet) {
        if (!effectiveCustomerNo) {
          throw new Error("חסר מספר לקוח — בחר לקוח קיים או סמן יצירת לקוח חדש");
        }
        if (!data.address) {
          throw new Error("יש להזין כתובת אתר להזרקת ההזמנה");
        }
        if (!matchedLines.length) {
          throw new Error("אין שורות מאומתות מהמילון הלוגיסטי להזרקה");
        }

        const itemsJson = JSON.stringify(
          matchedLines.map((l) => ({
            sku: l.sku,
            name: l.officialName,
            qty: l.quantity ?? 1,
            unit: l.unit,
            weightKg: l.weightKg,
            depositCode: l.depositCode,
            depositUnits: l.depositUnits,
          })),
        );

        const payload: InjectNewOrderPayload = {
          customerNo: effectiveCustomerNo,
          customerName: data.customerName,
          address: data.address,
          contactPhone: data.contactPhone || "",
          contactName: data.contactName || data.customerName,
          deliveryDate: data.deliveryDate || new Date().toISOString().slice(0, 10),
          deliveryWindow: data.deliveryWindow || "07:00-10:00",
          warehouse: data.warehouse,
          driver: data.driver,
          notes: [
            isPendingComax ? "[לקוח חדש - ממתין למספר קומקס]" : "",
            "[הוזרק מנרמול נועה AI]",
            data.notes || "",
          ]
            .filter(Boolean)
            .join(" "),
          itemsJson,
          totalWeightTons: data.totalWeightTons,
          deposit60002: data.deposit60002,
          deposit60060: data.deposit60060,
          wazeUrl: `https://waze.com/ul?q=${encodeURIComponent(data.address)}&navigate=yes`,
          isPendingComax,
          attachment: null,
        };

        try {
          const res = await injectNewOrderServer(payload);
          status = "injected";
          injectedOrderId = res.orderId;
          driveFolderUrl = res.driveFolderUrl;
          whatsappMessage = res.whatsappMessage;
        } catch (err) {
          status = "failed";
          injectError = err instanceof Error ? err.message : String(err);
        }
      }

      const rulesInput = data.rulesToLearn.map((r) => ({
        ...r,
        customerNo: effectiveCustomerNo || undefined,
        learnedFromOrderId: injectedOrderId || localId,
      }));

      const order: SavedNormalizedOrder = {
        id: localId,
        createdAt: new Date().toISOString(),
        rawMessage: data.rawMessage,
        customerNo: effectiveCustomerNo,
        customerName: data.customerName,
        isNewCustomer: data.isNewCustomer,
        address: data.address,
        contactPhone: data.contactPhone || "",
        warehouse: data.warehouse,
        driver: data.driver,
        totalWeightKg: data.totalWeightKg,
        totalWeightTons: data.totalWeightTons,
        deposit60002: data.deposit60002,
        deposit60060: data.deposit60060,
        deposit60006: data.deposit60006,
        deposit60004: data.deposit60004,
        lines: data.lines,
        rulesSavedCount: 0,
        status,
        injectedOrderId,
        driveFolderUrl,
        whatsappMessage,
        injectError,
      };

      const { store, addedOrUpdated } = await appendHistoryAndRulesServer(order, rulesInput);
      return {
        order: { ...order, rulesSavedCount: addedOrUpdated },
        store,
        rulesSavedCount: addedOrUpdated,
      };
    },
  );
