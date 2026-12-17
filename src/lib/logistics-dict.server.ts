/**
 * מילון_לוגיסט / מילון_לוגיסטי — טעינת קטלוג מלא ללא הגבלת שורות (A1:Z) עם cache + עדכון אדמין
 * כולל: מדד ידע, תקן משטח, סיווג פקדונות, מוצר חובה-לפני, מוצר מקשר, עדכון מחיר מבוקר
 */
import {
  readGoogleSheetBatch,
  writeGoogleSheetBatch,
  MASTER_SHEET_ID,
} from "./smart-dispatch/sheets-integration";

const DICT_TAB = "מילון_לוגיסט";
const DICT_TAB_CANDIDATES = ["מילון_לוגיסט", "מילון_לוגיסטי", "מילון לוגיסט"];
/** A–Z: כל העמודות והשורות במלוא הגיליון ללא הגבלת 2620 שורות */
const RANGE_SUFFIX = "A1:Z";
const CACHE_TTL_MS = 10 * 60 * 1000;

export type LogisticsDictItem = {
  sku: string;
  name: string;
  category: string;
  unit: string;
  keywords: string;
  techInfo: string;
  techUrl: string;
  deposit: string;
  depositCategory?: string;
  palletStd?: number | null;
  weightKg: number | null;
  warehouse: string;
  driverTruck: string;
  listPrice: number | null;
  discountPct: number | null;
  netPrice: number | null;
  mediaCode: string;
  imageUrl: string;
  videoUrl: string;
  prerequisiteSkus: string[];
  relatedSkus: string[];
  knowledgeScore: number;
  knowledgeGaps: string[];
  sheetRow?: number;
};

export type LogisticsDictPayload = {
  items: LogisticsDictItem[];
  total: number;
  withPrice: number;
  withImage: number;
  withVideo: number;
  avgKnowledgeScore: number;
  lowKnowledgeCount: number;
  categories: { name: string; count: number }[];
  warehouses: { name: string; count: number }[];
  drivers: { name: string; count: number }[];
  generatedAt: string;
  source: string;
  readVia: string;
};

type CacheEntry = { at: number; data: LogisticsDictPayload };
let memoryCache: CacheEntry | null = null;

const cell = (row: unknown[], i: number): string =>
  i >= 0
    ? String(row[i] ?? "")
        .replace(/\u00a0/g, " ")
        .trim()
    : "";

function parseNumber(raw: string): number | null {
  const t = raw.replace(/[₪,\s]/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseSkuList(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d{4,12}$/.test(s));
}

function parseSlang(raw: string): {
  keywords: string;
  techInfo: string;
  techUrl: string;
  videoUrl: string;
  prerequisiteSkus: string[];
  relatedSkus: string[];
} {
  const text = raw.trim();
  if (!text) {
    return {
      keywords: "",
      techInfo: "",
      techUrl: "",
      videoUrl: "",
      prerequisiteSkus: [],
      relatedSkus: [],
    };
  }

  let work = text;
  let videoUrl = "";
  const videoRe = /\|\s*סרטון\s*:\s*(https?:\/\/[^\s|"']+)/i;
  const videoMatch = work.match(videoRe);
  if (videoMatch) {
    videoUrl = videoMatch[1] || "";
    work = work.replace(videoRe, "").trim();
  }

  let prerequisiteSkus: string[] = [];
  const preRe = /\|\s*חובה[_\s-]*לפני\s*:\s*([^|]+)/i;
  const preMatch = work.match(preRe);
  if (preMatch) {
    prerequisiteSkus = parseSkuList(preMatch[1] || "");
    work = work.replace(preRe, "").trim();
  }

  let relatedSkus: string[] = [];
  const relRe = /\|\s*מקשר\s*:\s*([^|]+)/i;
  const relMatch = work.match(relRe);
  if (relMatch) {
    relatedSkus = parseSkuList(relMatch[1] || "");
    work = work.replace(relRe, "").trim();
  }

  const splitRe = /\|\s*מידע\s*טכני\s*:/i;
  const parts = work.split(splitRe);
  const keywords = (parts[0] || "").trim();
  let techInfo = parts.length > 1 ? parts.slice(1).join(" | ").trim() : "";

  const urlMatch = work.match(/https?:\/\/[^\s|"']+/i);
  const techUrl = urlMatch ? urlMatch[0] : "";
  if (techUrl && techInfo.includes(techUrl)) {
    techInfo = techInfo.replace(techUrl, "").replace(/\s{2,}/g, " ").trim();
  }

  return { keywords, techInfo, techUrl, videoUrl, prerequisiteSkus, relatedSkus };
}

export function buildSlangCell(input: {
  keywords?: string;
  techInfo?: string;
  techUrl?: string;
  videoUrl?: string;
  prerequisiteSkus?: string[];
  relatedSkus?: string[];
}): string {
  const parts: string[] = [];
  const kw = (input.keywords || "").trim();
  if (kw) parts.push(kw);
  const tech = (input.techInfo || "").trim();
  const techUrl = (input.techUrl || "").trim();
  if (tech || techUrl) {
    const body = [tech, techUrl].filter(Boolean).join(" ");
    parts.push(`מידע טכני: ${body}`.trim());
  }
  const video = (input.videoUrl || "").trim();
  if (video) parts.push(`סרטון: ${video}`);
  const pre = (input.prerequisiteSkus || []).map((s) => s.trim()).filter(Boolean);
  if (pre.length) parts.push(`חובה_לפני: ${pre.join(",")}`);
  const rel = (input.relatedSkus || []).map((s) => s.trim()).filter(Boolean);
  if (rel.length) parts.push(`מקשר: ${rel.join(",")}`);
  return parts.join(" | ");
}

export function computeKnowledgeScore(item: {
  name?: string;
  keywords?: string;
  techInfo?: string;
  techUrl?: string;
  deposit?: string;
  weightKg?: number | null;
  imageUrl?: string;
  videoUrl?: string;
  listPrice?: number | null;
  netPrice?: number | null;
  prerequisiteSkus?: string[];
  relatedSkus?: string[];
}): { score: number; gaps: string[] } {
  let score = 0;
  const gaps: string[] = [];

  if ((item.name || "").trim().length >= 3) score += 10;
  else gaps.push("שם מוצר");

  const kw = (item.keywords || "").trim();
  if (kw.length >= 8) score += 20;
  else if (kw.length >= 3) score += 10;
  else gaps.push("סלנג / מילות מפתח");

  if ((item.techInfo || "").trim().length >= 20) score += 20;
  else if ((item.techInfo || "").trim().length >= 5) score += 10;
  else gaps.push("מידע טכני");

  if ((item.techUrl || "").trim().startsWith("http")) score += 10;
  else gaps.push("קישור מפרט");

  if ((item.deposit || "").trim()) score += 10;
  else gaps.push("פקדון");

  if (item.weightKg != null && Number.isFinite(item.weightKg)) score += 10;
  else gaps.push("משקל / מידה");

  if ((item.imageUrl || "").trim()) score += 5;
  else gaps.push("תמונה");

  if ((item.videoUrl || "").trim()) score += 5;
  else gaps.push("סרטון");

  if (item.listPrice != null || item.netPrice != null) score += 5;
  else gaps.push("מחיר");

  const links =
    (item.prerequisiteSkus?.length || 0) + (item.relatedSkus?.length || 0);
  if (links > 0) score += 5;
  else gaps.push("מוצר חובה/מקשר");

  return { score: Math.min(100, score), gaps };
}

type ExtraColMap = {
  palletStdCol: number;
  depositCatCol: number;
};

function detectExtraCols(headerRow: unknown[]): ExtraColMap {
  let palletStdCol = -1;
  let depositCatCol = -1;
  headerRow.forEach((raw, idx) => {
    const h = String(raw ?? "").trim();
    if (!h) return;
    if (
      palletStdCol < 0 &&
      /(?:תקן|כמות|יחידות|יח['׳]?)\s*(?:ב|ל)?משטח|pallet.?std/i.test(h)
    ) {
      palletStdCol = idx;
    }
    if (
      depositCatCol < 0 &&
      /(?:סיווג|קטגוריי?ת|חישוב)\s*פקד|deposit.?cat/i.test(h)
    ) {
      depositCatCol = idx;
    }
  });
  return { palletStdCol, depositCatCol };
}

function inferPalletStd(
  explicitRaw: string,
  deposit: string,
  techInfo: string,
  keywords: string,
): number | null {
  const n = parseNumber(explicitRaw);
  if (n != null && n > 0) return Math.round(n);
  const hint = `${deposit} ${techInfo} ${keywords}`;
  const m = hint.match(/(\d{2,3})\s*(?:יח['׳]?|שקים?|בלוקים?)?\s*(?:ב|ל)משטח/);
  if (m) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

function mapRow(
  row: unknown[],
  sheetRow?: number,
  extraCols?: ExtraColMap,
): LogisticsDictItem | null {
  const sku = cell(row, 0);
  if (!sku) return null;
  const slang = parseSlang(cell(row, 4));
  const depositF = cell(row, 5);
  const depositN = cell(row, 13);
  const deposit = depositF || depositN;
  const depositCategory =
    extraCols && extraCols.depositCatCol >= 0 ? cell(row, extraCols.depositCatCol) : "";
  const palletStdRaw =
    extraCols && extraCols.palletStdCol >= 0 ? cell(row, extraCols.palletStdCol) : "";
  const palletStd = inferPalletStd(palletStdRaw, deposit, slang.techInfo, slang.keywords);
  const warehouseH = cell(row, 7);
  const warehouseM = cell(row, 12);
  const colQ = cell(row, 16);
  const videoUrl = colQ || slang.videoUrl || "";

  const base = {
    sku,
    name: cell(row, 1) || sku,
    category: cell(row, 2),
    unit: cell(row, 3),
    keywords: slang.keywords,
    techInfo: slang.techInfo,
    techUrl: slang.techUrl,
    deposit,
    depositCategory: depositCategory || undefined,
    palletStd,
    weightKg: parseNumber(cell(row, 6)),
    warehouse: warehouseH || warehouseM,
    driverTruck: cell(row, 8),
    listPrice: parseNumber(cell(row, 9)),
    discountPct: parseNumber(cell(row, 10)),
    netPrice: parseNumber(cell(row, 11)),
    mediaCode: cell(row, 14),
    imageUrl: cell(row, 15),
    videoUrl,
    prerequisiteSkus: slang.prerequisiteSkus,
    relatedSkus: slang.relatedSkus,
  };
  const ks = computeKnowledgeScore(base);
  return {
    ...base,
    knowledgeScore: ks.score,
    knowledgeGaps: ks.gaps,
    sheetRow,
  };
}

async function readViaServiceAccount(): Promise<{ rows: unknown[][]; via: string; tabName: string } | null> {
  for (const tabName of DICT_TAB_CANDIDATES) {
    try {
      const raw = await readGoogleSheetBatch(MASTER_SHEET_ID, `'${tabName}'!${RANGE_SUFFIX}`);
      if (raw && raw.length >= 2) {
        return { rows: raw, via: "service_account", tabName };
      }
    } catch (e) {
      console.warn(`[logistics-dict] service_account (${tabName}):`, e instanceof Error ? e.message : e);
    }
  }
  return null;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

async function readViaPublicCsv(): Promise<{ rows: unknown[][]; via: string; tabName: string }> {
  let lastErr: unknown = null;
  for (const tabName of DICT_TAB_CANDIDATES) {
    try {
      const url =
        `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/gviz/tq` +
        `?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(45_000) });
      if (!res.ok) throw new Error(`public_csv_http_${res.status}`);
      const text = await res.text();
      if (!text.trim() || text.startsWith("<!")) throw new Error("public_csv_html");
      const rows = parseCsvRows(text);
      if (rows.length >= 2) {
        return { rows, via: "public_csv", tabName };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("public_csv_empty");
}

async function readViaGasBootstrap(): Promise<LogisticsDictPayload | null> {
  const gasUrl = (process.env["GAS_URL"] || process.env["VITE_SHEETS_ORDERS_URL"] || "").trim();
  if (!gasUrl) return null;
  const token = (process.env["API_TOKEN"] || process.env["GAS_API_TOKEN"] || "").trim();
  try {
    const u = new URL(gasUrl);
    u.searchParams.set("action", "getOrderBootstrapData");
    if (token) u.searchParams.set("token", token);
    const res = await fetch(u.toString(), {
      method: "GET",
      redirect: "follow",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      ok?: boolean;
      data?: { products?: Array<Record<string, unknown>> };
      products?: Array<Record<string, unknown>>;
    };
    const products = raw?.data?.products || raw?.products || [];
    if (!Array.isArray(products) || !products.length) return null;
    const items: LogisticsDictItem[] = products
      .map((p) => {
        const sku = String(p.sku || "").trim();
        if (!sku) return null;
        const keywords = Array.isArray(p.slangKeywords)
          ? p.slangKeywords.map(String).join(", ")
          : String(p.keywords || "");
        const base = {
          sku,
          name: String(p.officialName || p.name || sku),
          category: String(p.category || ""),
          unit: String(p.unit || ""),
          keywords,
          techInfo: "",
          techUrl: "",
          deposit: String(p.deposit || ""),
          palletStd: null,
          weightKg: typeof p.weightKgPerUnit === "number" ? p.weightKgPerUnit : null,
          warehouse: String(p.defaultWarehouse || ""),
          driverTruck: String(p.recommendedDriver || ""),
          listPrice: null,
          discountPct: null,
          netPrice: null,
          mediaCode: String(p.mediaCode || ""),
          imageUrl: String(p.imageUrl || ""),
          videoUrl: "",
          prerequisiteSkus: [],
          relatedSkus: [],
        };
        const ks = computeKnowledgeScore(base);
        return { ...base, knowledgeScore: ks.score, knowledgeGaps: ks.gaps };
      })
      .filter((x): x is LogisticsDictItem => x !== null);
    if (!items.length) return null;
    return {
      items,
      total: items.length,
      withPrice: 0,
      withImage: items.filter((i) => i.imageUrl).length,
      withVideo: 0,
      avgKnowledgeScore: Math.round(items.reduce((s, i) => s + i.knowledgeScore, 0) / items.length),
      lowKnowledgeCount: items.filter((i) => i.knowledgeScore < 60).length,
      categories: [],
      warehouses: [],
      drivers: [],
      generatedAt: new Date().toISOString(),
      source: `GAS · getOrderBootstrapData · ${items.length} שורות`,
      readVia: "gas_bootstrap",
    };
  } catch (e) {
    console.warn("[logistics-dict] gas_bootstrap failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

function buildPayload(rows: unknown[][], via: string, tabName: string): LogisticsDictPayload {
  const headerRow = rows[0] || [];
  const extraCols = detectExtraCols(headerRow);
  const dataRows = rows.slice(1);
  const items: LogisticsDictItem[] = [];
  dataRows.forEach((r, idx) => {
    if (!Array.isArray(r)) return;
    const item = mapRow(r as unknown[], idx + 2, extraCols);
    if (item) items.push(item);
  });

  const catMap = new Map<string, number>();
  const whMap = new Map<string, number>();
  const drvMap = new Map<string, number>();
  let withPrice = 0;
  let withImage = 0;
  let withVideo = 0;
  let knowledgeSum = 0;
  let lowKnowledgeCount = 0;

  for (const it of items) {
    if (it.category) catMap.set(it.category, (catMap.get(it.category) || 0) + 1);
    if (it.warehouse) whMap.set(it.warehouse, (whMap.get(it.warehouse) || 0) + 1);
    if (it.driverTruck) drvMap.set(it.driverTruck, (drvMap.get(it.driverTruck) || 0) + 1);
    if (it.listPrice != null || it.netPrice != null) withPrice += 1;
    if (it.imageUrl) withImage += 1;
    if (it.videoUrl) withVideo += 1;
    knowledgeSum += it.knowledgeScore;
    if (it.knowledgeScore < 60) lowKnowledgeCount += 1;
  }

  const sortCount = (a: { count: number; name: string }, b: { count: number; name: string }) =>
    b.count - a.count || a.name.localeCompare(b.name, "he");

  return {
    items,
    total: items.length,
    withPrice,
    withImage,
    withVideo,
    avgKnowledgeScore: items.length > 0 ? Math.round(knowledgeSum / items.length) : 0,
    lowKnowledgeCount,
    categories: [...catMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    warehouses: [...whMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    drivers: [...drvMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    generatedAt: new Date().toISOString(),
    source: `גיליון · ${tabName} · ${RANGE_SUFFIX} (${items.length} רשומות)`,
    readVia: via,
  };
}

export async function loadLogisticsDict(force = false): Promise<LogisticsDictPayload> {
  if (!force && memoryCache && Date.now() - memoryCache.at < CACHE_TTL_MS) {
    return memoryCache.data;
  }

  try {
    const sa = await readViaServiceAccount();
    const { rows, via, tabName } = sa ?? (await readViaPublicCsv());
    const data = buildPayload(rows, via, tabName);
    if (data.total > 0) {
      memoryCache = { at: Date.now(), data };
      return data;
    }
  } catch (e) {
    console.error("[logistics-dict] primary load failed:", e instanceof Error ? e.message : e);
  }

  const gasData = await readViaGasBootstrap();
  if (gasData && gasData.total > 0) {
    memoryCache = { at: Date.now(), data: gasData };
    return gasData;
  }

  if (memoryCache?.data) return memoryCache.data;
  return {
    items: [],
    total: 0,
    withPrice: 0,
    withImage: 0,
    withVideo: 0,
    avgKnowledgeScore: 0,
    lowKnowledgeCount: 0,
    categories: [],
    warehouses: [],
    drivers: [],
    generatedAt: new Date().toISOString(),
    source: "מילון_לוגיסט · שגיאת טעינה",
    readVia: "error",
  };
}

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
  listPrice?: number | null;
  netPrice?: number | null;
  discountPct?: number | null;
  confirmPriceChange?: boolean;
  prerequisiteSkus?: string[];
  relatedSkus?: string[];
  adminPin?: string;
};

function assertAdminPin(pin?: string) {
  const expected = (process.env.LOGISTICS_ADMIN_PIN || process.env.ADMIN_PIN || "").trim();
  if (expected && String(pin || "").trim() !== expected) {
    throw new Error("קוד מנהל שגוי או חסר");
  }
  if (!expected && !String(pin || "").trim()) {
    throw new Error("יש להזין קוד מנהל (LOGISTICS_ADMIN_PIN)");
  }
}

export async function updateLogisticsDictItem(
  input: LogisticsDictUpdateInput,
): Promise<{ ok: true; sku: string; sheetRow: number; item: LogisticsDictItem }> {
  assertAdminPin(input.adminPin);

  const sku = String(input.sku || "").trim();
  if (!sku) throw new Error('חסר מק"ט');

  const sa = await readViaServiceAccount();
  if (!sa) throw new Error("לא ניתן לקרוא את הגיליון עם Service Account — אין כתיבה");
  const rows = sa.rows;
  if (!rows.length) throw new Error("גיליון ריק");

  let rowIndex = -1;
  if (input.sheetRow && input.sheetRow >= 2) {
    rowIndex = input.sheetRow - 1;
    const candidate = rows[rowIndex];
    if (!candidate || cell(candidate as unknown[], 0) !== sku) {
      rowIndex = -1;
    }
  }
  if (rowIndex < 0) {
    for (let i = 1; i < rows.length; i++) {
      if (cell(rows[i] as unknown[], 0) === sku) {
        rowIndex = i;
        break;
      }
    }
  }
  if (rowIndex < 0) throw new Error(`מק"ט ${sku} לא נמצא במילון_לוגיסט`);

  const existing = mapRow(rows[rowIndex] as unknown[], rowIndex + 1);
  if (!existing) throw new Error("שורה לא תקינה");

  const priceTouched =
    input.listPrice !== undefined ||
    input.netPrice !== undefined ||
    input.discountPct !== undefined;
  if (priceTouched && !input.confirmPriceChange) {
    throw new Error("עדכון מחיר דורש אישור מפורש (confirmPriceChange)");
  }

  const next = {
    keywords: input.keywords != null ? String(input.keywords) : existing.keywords,
    techInfo: input.techInfo != null ? String(input.techInfo) : existing.techInfo,
    techUrl: input.techUrl != null ? String(input.techUrl) : existing.techUrl,
    videoUrl: input.videoUrl != null ? String(input.videoUrl).trim() : existing.videoUrl,
    mediaCode: input.mediaCode != null ? String(input.mediaCode).trim() : existing.mediaCode,
    imageUrl: input.imageUrl != null ? String(input.imageUrl).trim() : existing.imageUrl,
    name: input.name != null ? String(input.name).trim() : existing.name,
    category: input.category != null ? String(input.category).trim() : existing.category,
    unit: input.unit != null ? String(input.unit).trim() : existing.unit,
    deposit: input.deposit != null ? String(input.deposit).trim() : existing.deposit,
    weightKg: input.weightKg !== undefined ? input.weightKg : existing.weightKg,
    warehouse: input.warehouse != null ? String(input.warehouse).trim() : existing.warehouse,
    driverTruck: input.driverTruck != null ? String(input.driverTruck).trim() : existing.driverTruck,
    listPrice: input.listPrice !== undefined ? input.listPrice : existing.listPrice,
    netPrice: input.netPrice !== undefined ? input.netPrice : existing.netPrice,
    discountPct: input.discountPct !== undefined ? input.discountPct : existing.discountPct,
    prerequisiteSkus:
      input.prerequisiteSkus != null
        ? input.prerequisiteSkus.map(String).map((s) => s.trim()).filter(Boolean)
        : existing.prerequisiteSkus,
    relatedSkus:
      input.relatedSkus != null
        ? input.relatedSkus.map(String).map((s) => s.trim()).filter(Boolean)
        : existing.relatedSkus,
  };

  const slangCell = buildSlangCell({
    keywords: next.keywords,
    techInfo: next.techInfo,
    techUrl: next.techUrl,
    videoUrl: next.videoUrl,
    prerequisiteSkus: next.prerequisiteSkus,
    relatedSkus: next.relatedSkus,
  });

  const sheetRow = rowIndex + 1;

  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!B${sheetRow}`, [[next.name]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!C${sheetRow}`, [[next.category]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!D${sheetRow}`, [[next.unit]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!E${sheetRow}`, [[slangCell]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!F${sheetRow}`, [[next.deposit]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!G${sheetRow}`, [[next.weightKg ?? ""]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!H${sheetRow}`, [[next.warehouse]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!I${sheetRow}`, [[next.driverTruck]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!O${sheetRow}`, [[next.mediaCode]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!P${sheetRow}`, [[next.imageUrl]]);
  await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!Q${sheetRow}`, [[next.videoUrl]]);

  if (priceTouched) {
    await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!J${sheetRow}`, [[next.listPrice ?? ""]]);
    await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!K${sheetRow}`, [[next.discountPct ?? ""]]);
    await writeGoogleSheetBatch(MASTER_SHEET_ID, `'${DICT_TAB}'!L${sheetRow}`, [[next.netPrice ?? ""]]);
  }

  memoryCache = null;

  const ks = computeKnowledgeScore(next);
  const item: LogisticsDictItem = {
    ...existing,
    ...next,
    knowledgeScore: ks.score,
    knowledgeGaps: ks.gaps,
    sheetRow,
  };

  return { ok: true, sku, sheetRow, item };
}

export async function resolveLinkedProducts(
  skus: string[],
): Promise<{ sku: string; name: string; unit: string; knowledgeScore: number }[]> {
  const dict = await loadLogisticsDict(false);
  const map = new Map(dict.items.map((it) => [it.sku, it]));
  return skus
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sku) => {
      const hit = map.get(sku);
      return {
        sku,
        name: hit?.name || "(לא נמצא במילון)",
        unit: hit?.unit || "",
        knowledgeScore: hit?.knowledgeScore ?? 0,
      };
    });
}
