/**
 * מילון_לוגיסט — טעינת קטלוג מלא (A1:Q2620) עם cache + עדכון אדמין
 */
import {
  readGoogleSheetBatch,
  writeGoogleSheetBatch,
  MASTER_SHEET_ID,
} from "./smart-dispatch/sheets-integration";

const DICT_TAB = "מילון_לוגיסט";
/** A–P מקוריים + Q לסרטון הדרכה (videoUrl) */
const RANGE = `'${DICT_TAB}'!A1:Q2620`;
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
  weightKg: number | null;
  warehouse: string;
  driverTruck: string;
  listPrice: number | null;
  discountPct: number | null;
  netPrice: number | null;
  mediaCode: string;
  imageUrl: string;
  /** קישור סרטון הדרכה (עמודה Q או סמן | סרטון: בתוך עמודת סלנג) */
  videoUrl: string;
  /** מספר שורה בגיליון (1-based כולל כותרת) — לכתיבה חוזרת */
  sheetRow?: number;
};

export type LogisticsDictPayload = {
  items: LogisticsDictItem[];
  total: number;
  withPrice: number;
  withImage: number;
  withVideo: number;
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
  String(row[i] ?? "")
    .replace(/\u00a0/g, " ")
    .trim();

function parseNumber(raw: string): number | null {
  const t = raw.replace(/[₪,\s]/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseSlang(raw: string): {
  keywords: string;
  techInfo: string;
  techUrl: string;
  videoUrl: string;
} {
  const text = raw.trim();
  if (!text) return { keywords: "", techInfo: "", techUrl: "", videoUrl: "" };

  let videoUrl = "";
  const videoRe = /\|\s*סרטון\s*:\s*(https?:\/\/[^\s|"']+)/i;
  const videoMatch = text.match(videoRe);
  if (videoMatch) {
    videoUrl = videoMatch[1] || "";
  }

  const cleaned = text.replace(videoRe, "").trim();
  const splitRe = /\|\s*מידע\s*טכני\s*:/i;
  const parts = cleaned.split(splitRe);
  const keywords = (parts[0] || "").trim();
  let techInfo = parts.length > 1 ? parts.slice(1).join(" | ").trim() : "";

  const urlMatch = cleaned.match(/https?:\/\/[^\s|"']+/i);
  const techUrl = urlMatch ? urlMatch[0] : "";
  if (techUrl && techInfo.includes(techUrl)) {
    techInfo = techInfo.replace(techUrl, "").replace(/\s{2,}/g, " ").trim();
  }

  return { keywords, techInfo, techUrl, videoUrl };
}

/** בניית תא סלנג/טכני לכתיבה חזרה לגיליון (עמודה E) */
export function buildSlangCell(input: {
  keywords?: string;
  techInfo?: string;
  techUrl?: string;
  videoUrl?: string;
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
  return parts.join(" | ");
}

function mapRow(row: unknown[], sheetRow?: number): LogisticsDictItem | null {
  const sku = cell(row, 0);
  if (!sku) return null;
  const slang = parseSlang(cell(row, 4));
  const depositF = cell(row, 5);
  const depositN = cell(row, 13);
  const warehouseH = cell(row, 7);
  const warehouseM = cell(row, 12);
  const colQ = cell(row, 16);
  const videoUrl = colQ || slang.videoUrl || "";

  return {
    sku,
    name: cell(row, 1) || sku,
    category: cell(row, 2),
    unit: cell(row, 3),
    keywords: slang.keywords,
    techInfo: slang.techInfo,
    techUrl: slang.techUrl,
    deposit: depositF || depositN,
    weightKg: parseNumber(cell(row, 6)),
    warehouse: warehouseH || warehouseM,
    driverTruck: cell(row, 8),
    listPrice: parseNumber(cell(row, 9)),
    discountPct: parseNumber(cell(row, 10)),
    netPrice: parseNumber(cell(row, 11)),
    mediaCode: cell(row, 14),
    imageUrl: cell(row, 15),
    videoUrl,
    sheetRow,
  };
}

async function readViaServiceAccount(): Promise<{ rows: unknown[][]; via: string } | null> {
  try {
    const raw = await readGoogleSheetBatch(MASTER_SHEET_ID, RANGE);
    if (raw && raw.length >= 2) return { rows: raw, via: "service_account" };
  } catch (e) {
    console.warn("[logistics-dict] service_account:", e instanceof Error ? e.message : e);
  }
  return null;
}

async function readViaPublicCsv(): Promise<{ rows: unknown[][]; via: string }> {
  const url =
    `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/gviz/tq` +
    `?tqx=out:csv&sheet=${encodeURIComponent(DICT_TAB)}`;
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`public_csv_http_${res.status}`);
  const text = await res.text();
  if (!text.trim() || text.startsWith("<!")) throw new Error("public_csv_html");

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
  return { rows, via: "public_csv" };
}

function buildPayload(rows: unknown[][], via: string): LogisticsDictPayload {
  const dataRows = rows.slice(1);
  const items: LogisticsDictItem[] = [];
  dataRows.forEach((r, idx) => {
    if (!Array.isArray(r)) return;
    const item = mapRow(r as unknown[], idx + 2);
    if (item) items.push(item);
  });

  const catMap = new Map<string, number>();
  const whMap = new Map<string, number>();
  const drvMap = new Map<string, number>();
  let withPrice = 0;
  let withImage = 0;
  let withVideo = 0;

  for (const it of items) {
    if (it.category) catMap.set(it.category, (catMap.get(it.category) || 0) + 1);
    if (it.warehouse) whMap.set(it.warehouse, (whMap.get(it.warehouse) || 0) + 1);
    if (it.driverTruck) drvMap.set(it.driverTruck, (drvMap.get(it.driverTruck) || 0) + 1);
    if (it.listPrice != null || it.netPrice != null) withPrice += 1;
    if (it.imageUrl) withImage += 1;
    if (it.videoUrl) withVideo += 1;
  }

  const sortCount = (a: { count: number; name: string }, b: { count: number; name: string }) =>
    b.count - a.count || a.name.localeCompare(b.name, "he");

  return {
    items,
    total: items.length,
    withPrice,
    withImage,
    withVideo,
    categories: [...catMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    warehouses: [...whMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    drivers: [...drvMap.entries()].map(([name, count]) => ({ name, count })).sort(sortCount),
    generatedAt: new Date().toISOString(),
    source: `גיליון · ${DICT_TAB} · A1:Q2620`,
    readVia: via,
  };
}

export async function loadLogisticsDict(force = false): Promise<LogisticsDictPayload> {
  if (!force && memoryCache && Date.now() - memoryCache.at < CACHE_TTL_MS) {
    return memoryCache.data;
  }

  try {
    const sa = await readViaServiceAccount();
    const { rows, via } = sa ?? (await readViaPublicCsv());
    const data = buildPayload(rows, via);
    if (data.total > 0) {
      memoryCache = { at: Date.now(), data };
    }
    return data;
  } catch (e) {
    console.error("[logistics-dict] load failed:", e instanceof Error ? e.message : e);
    if (memoryCache?.data) return memoryCache.data;
    return {
      items: [],
      total: 0,
      withPrice: 0,
      withImage: 0,
      withVideo: 0,
      categories: [],
      warehouses: [],
      drivers: [],
      generatedAt: new Date().toISOString(),
      source: "מילון_לוגיסט · שגיאת טעינה",
      readVia: "error",
    };
  }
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
  if (!sku) throw new Error("חסר מק\"ט");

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
  if (rowIndex < 0) throw new Error(`מק\"ט ${sku} לא נמצא במילון_לוגיסט`);

  const existing = mapRow(rows[rowIndex] as unknown[], rowIndex + 1);
  if (!existing) throw new Error("שורה לא תקינה");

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
  };

  const slangCell = buildSlangCell({
    keywords: next.keywords,
    techInfo: next.techInfo,
    techUrl: next.techUrl,
    videoUrl: next.videoUrl,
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

  memoryCache = null;

  const item: LogisticsDictItem = {
    ...existing,
    ...next,
    sheetRow,
  };

  return { ok: true, sku, sheetRow, item };
}
