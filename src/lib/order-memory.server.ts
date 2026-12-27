/**
 * Server-only persistent JSON store for Noa AI normalization memory (.data/noa-order-memory.json).
 * Lives in a .server.ts module so Node built-ins (fs/path) never enter the client bundle.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeHebrew } from "./new-order/hebrew-normalize";
import type {
  LearnedRule,
  NormalizationMemoryStore,
  SavedNormalizedOrder,
} from "./order-memory.functions";

const DATA_DIR = path.join(process.cwd(), ".data");
const MEMORY_FILE = path.join(DATA_DIR, "noa-order-memory.json");
export const MAX_RULES = 400;
export const MAX_HISTORY = 120;

const EMPTY_STORE: NormalizationMemoryStore = {
  version: 1,
  rules: [],
  history: [],
  updatedAt: new Date(0).toISOString(),
};

let memoryLock: Promise<unknown> = Promise.resolve();

export function withMemoryLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = memoryLock.then(fn, fn);
  memoryLock = next.catch(() => undefined);
  return next;
}

export async function readMemoryStoreServer(): Promise<NormalizationMemoryStore> {
  try {
    const raw = await readFile(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<NormalizationMemoryStore>;
    return {
      version: 1,
      rules: Array.isArray(parsed.rules) ? parsed.rules : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
    };
  } catch {
    return { ...EMPTY_STORE, rules: [], history: [], updatedAt: new Date().toISOString() };
  }
}

export async function writeMemoryStoreServer(store: NormalizationMemoryStore): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const normalized: NormalizationMemoryStore = {
    version: 1,
    rules: store.rules.slice(0, MAX_RULES),
    history: store.history.slice(0, MAX_HISTORY),
    updatedAt: new Date().toISOString(),
  };
  await writeFile(MEMORY_FILE, JSON.stringify(normalized, null, 2), "utf8");
}

export function mergeRulesIntoList(
  existing: LearnedRule[],
  incoming: Array<{
    slang: string;
    sku: string;
    officialName?: string | undefined;
    unit?: string | undefined;
    category?: string | undefined;
    note?: string | undefined;
    customerNo?: string | undefined;
    learnedFromOrderId?: string | undefined;
  }>,
): { merged: LearnedRule[]; addedOrUpdated: number } {
  const byKey: Record<string, LearnedRule> = {};
  for (const r of existing) {
    const k = normalizeHebrew(r.slang);
    if (k) byKey[k] = r;
  }

  let addedOrUpdated = 0;
  const nowIso = new Date().toISOString();

  for (const inc of incoming) {
    const cleanSlang = String(inc.slang || "").trim();
    const cleanSku = String(inc.sku || "").trim();
    const key = normalizeHebrew(cleanSlang);
    if (!key || !cleanSku) continue;
    if (cleanSlang === cleanSku) continue;

    const prev = byKey[key];
    if (prev) {
      byKey[key] = {
        ...prev,
        sku: cleanSku,
        officialName: inc.officialName || prev.officialName || cleanSku,
        unit: inc.unit || prev.unit,
        category: inc.category || prev.category,
        note: inc.note ?? prev.note,
        hitCount: (prev.hitCount || 1) + 1,
        customerNo: inc.customerNo || prev.customerNo,
        learnedFromOrderId: inc.learnedFromOrderId || prev.learnedFromOrderId,
        updatedAt: nowIso,
      };
    } else {
      byKey[key] = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        slang: cleanSlang,
        sku: cleanSku,
        officialName: inc.officialName || (cleanSku === "NOT_FOUND" ? "לא נמצא" : cleanSku),
        unit: inc.unit,
        category: inc.category,
        note: inc.note,
        hitCount: 1,
        customerNo: inc.customerNo,
        learnedFromOrderId: inc.learnedFromOrderId,
        updatedAt: nowIso,
      };
    }
    addedOrUpdated++;
  }

  const merged = Object.values(byKey)
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
    .slice(0, MAX_RULES);

  return { merged, addedOrUpdated };
}

export async function loadLearnedRulesServer(): Promise<LearnedRule[]> {
  const store = await readMemoryStoreServer();
  return store.rules;
}

export async function appendHistoryAndRulesServer(
  order: SavedNormalizedOrder,
  rulesInput: Array<{
    slang: string;
    sku: string;
    officialName?: string | undefined;
    unit?: string | undefined;
    category?: string | undefined;
    note?: string | undefined;
    customerNo?: string | undefined;
    learnedFromOrderId?: string | undefined;
  }>,
): Promise<{ store: NormalizationMemoryStore; addedOrUpdated: number }> {
  return withMemoryLock(async () => {
    const store = await readMemoryStoreServer();
    const { merged, addedOrUpdated } = mergeRulesIntoList(store.rules, rulesInput);
    const finalOrder: SavedNormalizedOrder = { ...order, rulesSavedCount: addedOrUpdated };
    const next: NormalizationMemoryStore = {
      version: 1,
      rules: merged,
      history: [finalOrder, ...store.history].slice(0, MAX_HISTORY),
      updatedAt: new Date().toISOString(),
    };
    await writeMemoryStoreServer(next);
    return { store: next, addedOrUpdated };
  });
}
