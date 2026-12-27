import { createServerFn } from "@tanstack/react-start";
import { loadLogisticsDict } from "./logistics-dict.server";
import { MASTER_SHEET_ID, readGoogleSheetBatch } from "./smart-dispatch/sheets-integration";
import {
  addressMatchesSite,
  computePercentile,
  computeSiteAccuracyScore,
  isSafeHttpUrl,
  normalizeDigits,
  normalizeSiteText,
  validCoordinates,
  type SiteArchiveNoteRecord,
  type SiteDetailsPayload,
  type SiteHandwrittenRecord,
  type SitePtoSessionRecord,
  type SiteSkuAggregate,
  type SiteVisitRecord,
} from "./sites-model";

export interface RawSiteRow {
  rowNumber?: number | undefined;
  siteKey?: string | undefined;
  customerNo?: string | undefined;
  customer?: string | undefined;
  address?: string | undefined;
  city?: string | undefined;
  region?: string | undefined;
  visits?: number | undefined;
  repeatVisitCount?: number | undefined;
  accuracyScore?: number | undefined;
  avgStopMin?: number | null | undefined;
  maxStopMin?: number | null | undefined;
  p80Min?: number | null | undefined;
  over20?: number | undefined;
  severity?: string | undefined;
  lat?: number | null | undefined;
  lng?: number | null | undefined;
  hasCoords?: boolean | undefined;
  distHarashKm?: number | null | undefined;
  driveHarashMin?: number | null | undefined;
  distTalmidKm?: number | null | undefined;
  driveTalmidMin?: number | null | undefined;
}

export interface WarehouseOrigin {
  id: string;
  key: string;
  name: string;
  short: string;
  address: string;
  lat: number;
  lng: number;
}

export interface SitesApiResponse {
  success: boolean;
  sites: RawSiteRow[];
  warehouses: WarehouseOrigin[];
  fetchedAt: string;
  withGps: number;
  total: number;
  source?: string;
}

export interface SiteDetailsRequest {
  siteKey?: string;
  address?: string;
  city?: string;
  customerNo?: string;
  hasCoords?: boolean;
}

const DEFAULT_WAREHOUSES: WarehouseOrigin[] = [
  {
    id: "harash_10",
    key: "harash_10",
    name: "מחסן החרש 10",
    short: "חרש 10",
    address: "החרש 10, הוד השרון",
    lat: 32.1508,
    lng: 34.8926,
  },
  {
    id: "hatalmid_6",
    key: "hatalmid_6",
    name: "מחסן התלמיד 6",
    short: "תלמיד 6",
    address: "התלמיד 6, הוד השרון",
    lat: 32.1544,
    lng: 34.8886,
  },
];

const SITES_TAB = "אתרי_לקוחות";
const VISITS_TAB = "היסטוריית_ביקורים";
const PTO_TAB_PRIMARY = "סשנים_PTO";
const PTO_TAB_FALLBACK = "איתוראן_PTO";
const HANDWRITTEN_TAB = "כתב יד";
const ARCHIVE_TAB = "ארכיון_תעודות_גליה";

function resolveGasConfig(): { baseUrl: string; token: string } {
  const baseUrl = String(
    process.env["GAS_URL"] ||
      process.env["GAS_WEBAPP_URL"] ||
      process.env["VITE_GAS_URL"] ||
      "",
  ).trim();
  const token = String(
    process.env["API_TOKEN"] || process.env["GAS_TOKEN"] || process.env["VITE_API_TOKEN"] || "",
  ).trim();
  return { baseUrl, token };
}

function gasErrorMessage(data: Record<string, unknown> | null, httpStatus?: number): string {
  if (!data || typeof data !== "object") {
    return httpStatus
      ? `שגיאת שרת מרוחק: HTTP ${httpStatus}`
      : "תשובה ריקה מ־Apps Script";
  }
  const err = String(data["error"] || data["message"] || "").trim();
  const action = String(data["action"] || "").trim();
  if (err === "unauthorized" || err === "Unauthorized") {
    return "אימות נכשל מול Apps Script (API_TOKEN / Script Property).";
  }
  if (err === "unknown_action") {
    return `פעולה לא מוכרת ב-GAS${action ? ` (${action})` : ""}`;
  }
  if (err === "missing_handler") {
    return "חסר handler ב-Apps Script (SitesApi.gs)";
  }
  if (err) return err;
  return "מבנה נתונים לא תקין מ־Apps Script";
}

function normHeader(h: unknown): string {
  return String(h ?? "")
    .replace(/[\u200f\u200e]/g, "")
    .toLowerCase()
    .replace(/["'״׳’`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v).replace(",", ".").replace(/[^\d.-]/g, "");
  if (!s || s === "-" || s === ".") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function rowsToObjects(rawRows: unknown[][]): Record<string, string>[] {
  if (!rawRows || rawRows.length < 2) return [];
  const headers = (rawRows[0] ?? []).map((h) => String(h ?? "").replace(/[\u200f\u200e]/g, "").trim());
  const out: Record<string, string>[] = [];

  for (let r = 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || !row.length) continue;
    let hasAny = false;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      const val = String(row[c] ?? "").trim();
      if (val) hasAny = true;
      if (key && !(key in obj)) obj[key] = val;
    }
    if (hasAny) out.push(obj);
  }
  return out;
}

async function fetchSheetObjectsDirect(tabName: string): Promise<Record<string, string>[]> {
  try {
    const apiRows = await readGoogleSheetBatch(MASTER_SHEET_ID, `'${tabName}'!A1:AZ5000`);
    if (apiRows && apiRows.length >= 2) {
      return rowsToObjects(apiRows);
    }
  } catch {
    // Fall through to public CSV export
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const csvUrl = `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
    const res = await fetch(csvUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const text = await res.text();
    if (!text || text.trim().startsWith("<!DOCTYPE html")) return [];
    return rowsToObjects(parseCsvRows(text));
  } catch {
    return [];
  }
}

function getField(obj: Record<string, string>, aliases: string[]): string {
  const keys = Object.keys(obj);
  const normAliases = aliases.map(normHeader);
  for (const want of normAliases) {
    for (const k of keys) {
      if (normHeader(k) === want && obj[k]) return obj[k].trim();
    }
  }
  for (const want of normAliases) {
    if (want.length < 3) continue;
    for (const k of keys) {
      const hk = normHeader(k);
      if ((hk.includes(want) || want.includes(hk)) && obj[k]) return obj[k].trim();
    }
  }
  return "";
}

function parseMinutesFromCell(val: string): number | null {
  if (!val) return null;
  const hhmm = val.match(/(\d{1,2}):(\d{2})/);
  if (hhmm && !/^\d+(\.\d+)?$/.test(val.trim())) {
    const mins = Number(hhmm[1]) * 60 + Number(hhmm[2]);
    return Number.isFinite(mins) ? mins : null;
  }
  return parseNum(val);
}

function parseDurationFromWindow(windowStr: string): number | null {
  const m = windowStr.match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  let diff = end - start;
  if (diff < 0) diff += 1440;
  return diff >= 0 && diff <= 480 ? diff : null;
}

function parseSitesDirectly(
  siteRows: Record<string, string>[],
  visitRows: Record<string, string>[],
): SitesApiResponse {
  const visitCountsByKey: Record<string, number> = {};
  for (const v of visitRows) {
    const key = normalizeSiteText(getField(v, ["מפתח אתר", "siteKey", "כתובת"]));
    if (key) visitCountsByKey[key] = (visitCountsByKey[key] || 0) + 1;
  }

  const sites: RawSiteRow[] = [];
  let withGps = 0;

  siteRows.forEach((row, idx) => {
    const siteKey = getField(row, ["מפתח אתר", "siteKey", "key"]);
    const customerRaw = getField(row, ["לקוח", "לקוחות", "שם לקוח", "customer"]);
    const customerNo =
      normalizeDigits(getField(row, ["מספר לקוח", "קוד לקוח", "customerNo"])) ||
      (customerRaw.match(/^(\d{5,7})\b/)?.[1] ?? "");
    const address = getField(row, ["כתובת", "address", "כתובת אתר"]);
    const city = getField(row, ["עיר", "city", "ישוב"]);
    if (!customerRaw && !address && !siteKey) return;

    const latRaw = parseNum(getField(row, ["lat", "קו רוחב", "latitude"]));
    const lngRaw = parseNum(getField(row, ["lng", "lon", "קו אורך", "longitude"]));
    const hasCoords = validCoordinates(latRaw, lngRaw);
    if (hasCoords) withGps++;

    const visits = parseNum(getField(row, ["ביקורים", "מספר ביקורים", "visits"])) ?? 0;
    const avgStopMin = parseNum(getField(row, ["ממוצע", "ממוצע פריקה", "avgStopMin"]));
    const maxStopMin = parseNum(getField(row, ["מקסימום", "maxStopMin"]));
    const p80Min = parseNum(getField(row, ["p80", "p80Min", "אחוזון 80"]));
    const normKey = normalizeSiteText(siteKey || address);
    const repeatVisitCount = visitCountsByKey[normKey] || visits || 0;

    const acc = computeSiteAccuracyScore({
      repeatVisitCount,
      avgStopMin,
      p80StopMin: p80Min,
      ptoVsHandwritingDeltaMin: null,
      hasCoords,
    });

    sites.push({
      rowNumber: idx + 2,
      siteKey: siteKey || undefined,
      customerNo: customerNo || undefined,
      customer: customerRaw || address || `אתר ${idx + 1}`,
      address,
      city,
      visits,
      repeatVisitCount,
      accuracyScore: acc.accuracyScore,
      avgStopMin,
      maxStopMin,
      p80Min,
      lat: hasCoords ? latRaw : null,
      lng: hasCoords ? lngRaw : null,
      hasCoords,
      distHarashKm: parseNum(getField(row, ["roadHarashKm", "distHarashKm", "מרחק החרש"])),
      driveHarashMin: parseNum(getField(row, ["driveHarashMin", "זמן החרש"])),
      distTalmidKm: parseNum(getField(row, ["roadTalmidKm", "distTalmidKm", "מרחק התלמיד"])),
      driveTalmidMin: parseNum(getField(row, ["driveTalmidMin", "זמן התלמיד"])),
    });
  });

  return {
    success: true,
    sites,
    warehouses: DEFAULT_WAREHOUSES,
    fetchedAt: new Date().toISOString(),
    withGps,
    total: sites.length,
    source: "sheets-direct",
  };
}

export const getSitesServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<SitesApiResponse> => {
    const { baseUrl, token } = resolveGasConfig();

    if (baseUrl && token) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const url = `${baseUrl}?action=getSites&token=${encodeURIComponent(token)}`;
        const res = await fetch(url, {
          method: "GET",
          signal: controller.signal,
          headers: { Accept: "application/json" },
          redirect: "follow",
        });

        const text = await res.text();
        let data: Record<string, unknown> | null = null;
        try {
          data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        } catch {
          data = null;
        }

        const payload =
          data && Array.isArray(data["sites"])
            ? data
            : data &&
                data["data"] &&
                typeof data["data"] === "object" &&
                Array.isArray((data["data"] as Record<string, unknown>)["sites"])
              ? (data["data"] as Record<string, unknown>)
              : null;

        if (res.ok && payload && Array.isArray(payload["sites"])) {
          const sites = (payload["sites"] as RawSiteRow[]).map((row) => {
            const hasCoords = validCoordinates(row.lat, row.lng);
            return {
              ...row,
              lat: hasCoords ? (row.lat ?? null) : null,
              lng: hasCoords ? (row.lng ?? null) : null,
              hasCoords,
            };
          });
          const withGps = sites.filter((s) => s.hasCoords).length;
          return {
            success: Boolean(payload["success"] ?? true),
            sites,
            warehouses:
              Array.isArray(payload["warehouses"]) && payload["warehouses"].length
                ? (payload["warehouses"] as WarehouseOrigin[])
                : DEFAULT_WAREHOUSES,
            fetchedAt: String(payload["fetchedAt"] || new Date().toISOString()),
            withGps,
            total: Number(payload["total"] || sites.length),
            source: "gas-live",
          };
        }

        // Fall back to direct sheet read only if GAS lacks the handler or returned non-JSON/error
        const directSites = await fetchSheetObjectsDirect(SITES_TAB);
        if (directSites.length) {
          const directVisits = await fetchSheetObjectsDirect(VISITS_TAB);
          return parseSitesDirectly(directSites, directVisits);
        }

        throw new Error(gasErrorMessage(data, res.status));
      } catch (e) {
        const directSites = await fetchSheetObjectsDirect(SITES_TAB);
        if (directSites.length) {
          const directVisits = await fetchSheetObjectsDirect(VISITS_TAB);
          return parseSitesDirectly(directSites, directVisits);
        }
        if (e instanceof Error && e.name === "AbortError") {
          throw new Error("פג תום הזמן בחיבור ל-Apps Script (15 שניות)");
        }
        throw e;
      } finally {
        clearTimeout(timer);
      }
    }

    const [directSites, directVisits] = await Promise.all([
      fetchSheetObjectsDirect(SITES_TAB),
      fetchSheetObjectsDirect(VISITS_TAB),
    ]);
    if (directSites.length) {
      return parseSitesDirectly(directSites, directVisits);
    }

    throw new Error(
      "לא ניתן לטעון את אתרי_לקוחות — הגדר GAS_URL/API_TOKEN או גיליון קריא.",
    );
  },
);

async function buildSiteDetailsDirectly(req: SiteDetailsRequest): Promise<SiteDetailsPayload> {
  const targetSiteKey = normalizeSiteText(req.siteKey);
  const targetAddr = String(req.address || "").trim();
  const targetCity = String(req.city || "").trim();
  const targetCustomerNo = normalizeDigits(req.customerNo);

  const [visitRows, ptoPrimaryRows, hwRows, archiveRows, dictRes] = await Promise.all([
    fetchSheetObjectsDirect(VISITS_TAB),
    fetchSheetObjectsDirect(PTO_TAB_PRIMARY),
    fetchSheetObjectsDirect(HANDWRITTEN_TAB),
    fetchSheetObjectsDirect(ARCHIVE_TAB),
    loadLogisticsDict(false).catch(() => null),
  ]);

  const ptoRows = ptoPrimaryRows.length
    ? ptoPrimaryRows
    : await fetchSheetObjectsDirect(PTO_TAB_FALLBACK);

  // Build SKU official name dictionary as plain object (never new Map)
  const dictBySku: Record<string, { name: string; unit: string }> = {};
  if (dictRes && Array.isArray(dictRes.items)) {
    for (const item of dictRes.items) {
      const sku = String(item.sku || "").trim();
      if (sku) dictBySku[sku] = { name: item.name || sku, unit: item.unit || "" };
    }
  }

  const rowMatches = (
    rowKey: string,
    rowAddr: string,
    rowCity: string,
    rowCustNo: string,
  ): boolean => {
    const rk = normalizeSiteText(rowKey);
    if (targetSiteKey && rk && rk === targetSiteKey) return true;
    if (targetAddr && addressMatchesSite(rowAddr, rowCity, targetAddr, targetCity)) return true;
    const rc = normalizeDigits(rowCustNo);
    if (targetCustomerNo && rc && rc.includes(targetCustomerNo) && (!targetAddr || !rowAddr)) {
      return true;
    }
    return false;
  };

  // 1. Repeat visits (היסטוריית_ביקורים)
  const visits: SiteVisitRecord[] = [];
  const visitNoteIds: Record<string, boolean> = {};
  for (const row of visitRows) {
    const rKey = getField(row, ["מפתח אתר", "siteKey"]);
    const rAddr = getField(row, ["כתובת", "address"]);
    const rCity = getField(row, ["עיר", "city"]);
    const rCust = getField(row, ["לקוחות", "מספר לקוח", "לקוח"]);
    if (!rowMatches(rKey, rAddr, rCity, rCust)) continue;

    const noteId = getField(row, ["תעודות", "מספר תעודה", "תעודה"]);
    if (noteId) {
      for (const part of noteId.split(/[,;\s]+/)) {
        const d = normalizeDigits(part);
        if (d) visitNoteIds[d] = true;
      }
    }

    const stopDur = parseNum(
      getField(row, ["משך באתר לסידור", "איתוראן: משך עצירה", "משך עצירה", "stopDurationMin"]),
    );
    visits.push({
      visitKey: getField(row, ["מפתח ביקור", "visitKey"]),
      date: getField(row, ["תאריך", "date"]),
      driver: getField(row, ["נהג", "driver"]),
      truck: getField(row, ["משאית", "רכב", "truck"]),
      arrival: getField(row, ["איתוראן: הגעה", "הגעה", "arrival"]),
      departure: getField(row, ["איתוראן: יציאה", "יציאה", "departure"]),
      stopDurationMin: stopDur,
      deliveryNoteId: noteId,
      source: getField(row, ["מקור המדידה", "מקור מדידה", "source"]),
      qualityFlags: getField(row, ["דגלי איכות", "qualityFlags"]),
    });
  }
  visits.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  // 2. PTO sessions (סשנים_PTO / איתוראן_PTO)
  const ptoSessions: SitePtoSessionRecord[] = [];
  for (const row of ptoRows) {
    const rAddr = getField(row, ["כתובת", "מיקום", "address"]);
    const rCity = getField(row, ["עיר", "city"]);
    const rKey = getField(row, ["מפתח אתר", "siteKey"]);
    const rCust = getField(row, ["לקוח", "מספר לקוח"]);
    if (!rowMatches(rKey, rAddr, rCity, rCust)) continue;

    const openTime = getField(row, ["PTO פתיחה", "פתיחה", "openTime", "התחלה"]);
    const closeTime = getField(row, ["PTO סגירה", "סגירה", "closeTime", "סיום"]);
    const netMin =
      parseNum(getField(row, ["PTO דקות", "PTO משך", "דקות נטו", "netMinutes", "משך"])) ??
      (openTime && closeTime ? parseDurationFromWindow(`${openTime}-${closeTime}`) : null);

    ptoSessions.push({
      date: getField(row, ["תאריך", "date"]),
      truck: getField(row, ["משאית", "רכב", "truck"]),
      driver: getField(row, ["נהג", "driver"]),
      openTime,
      closeTime,
      netMinutes: netMin,
      address: rAddr,
      matchStatus: getField(row, ["סטטוס התאמה", "התאמה", "matchStatus", "מחסן"]),
    });
  }
  ptoSessions.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  // 3. Handwritten logs (כתב יד)
  const handwritten: SiteHandwrittenRecord[] = [];
  for (const row of hwRows) {
    const rAddr = getField(row, ["כתובת", "כתובת אתר", "address"]);
    const rCity = getField(row, ["עיר", "city"]);
    const rCust = getField(row, ["לקוח", "שם לקוח", "מספר לקוח"]);
    const rNote = getField(row, ["תעודה", "מספר תעודה", "תעודות"]);
    const noteMatch = rNote ? Boolean(visitNoteIds[normalizeDigits(rNote)]) : false;
    if (!noteMatch && !rowMatches("", rAddr, rCity, rCust)) continue;

    const craneWindow = getField(row, ["חלון מנוף", "שעות מנוף", "חלון מנוף בכתב יד"]);
    const unloadMin =
      parseMinutesFromCell(getField(row, ["פריקה", "פריקה בכתב יד", "דקות פריקה"])) ??
      (craneWindow ? parseDurationFromWindow(craneWindow) : null);

    handwritten.push({
      date: getField(row, ["תאריך", "date"]),
      driver: getField(row, ["נהג", "driver"]),
      truck: getField(row, ["משאית", "רכב", "truck"]),
      craneWindow,
      unloadMin,
      waitMin: parseMinutesFromCell(getField(row, ["המתנה", "המתנה בכתב יד", "עיכוב"])),
      delayNote: getField(row, ["הערות", "עיכוב", "סיבת עיכוב"]),
      returnsCredits: getField(row, ["החזרות", "זיכוי", "החזרות/זיכויים", "זיכויים"]),
      signatureStatus: getField(row, ["חתימה", "חתימת לקוח", "סטטוס חתימה"]),
      warehouseStamp: getField(row, ["חותמת", "חותמת מחסן", "אישור מחסן"]),
      deliveryNoteId: rNote,
    });
  }
  handwritten.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  // 4. Archive notes & SKU aggregation (ארכיון_תעודות_גליה + מילון_לוגיסט)
  const notesById: Record<string, SiteArchiveNoteRecord> = {};
  const skuAcc: Record<string, { name: string; unit: string; totalQty: number; noteIds: Record<string, boolean>; isDeposit: boolean }> = {};

  for (const row of archiveRows) {
    const rCustNo = normalizeDigits(getField(row, ["מספר לקוח", "קוד לקוח", "customerNo"]));
    const rCustName = getField(row, ["שם לקוח", "לקוח", "customerName"]);
    const rAddr = getField(row, ["כתובת", "כתובת אתר", "address"]);
    const rCity = getField(row, ["עיר", "city"]);
    const noteId = getField(row, ["מספר תעודה", "תעודה", "noteId", "מזהה תעודה"]);
    const noteDigits = normalizeDigits(noteId);

    const matched =
      (noteDigits && visitNoteIds[noteDigits]) ||
      (targetCustomerNo && rCustNo && rCustNo === targetCustomerNo) ||
      (targetAddr && addressMatchesSite(rAddr, rCity, targetAddr, targetCity));
    if (!matched) continue;

    const sku = getField(row, ["מק\"ט", "מקט", "sku", "קוד פריט"]);
    const rawName = getField(row, ["תיאור פריט", "שם פריט", "מוצר", "name"]);
    const qty = parseNum(getField(row, ["כמות", "qty"])) ?? 0;
    const unit = getField(row, ["יחידה", "יח׳", "יח", "unit"]);
    const pdfRaw = getField(row, ["קישור PDF", "קישור דרייב", "driveUrl", "pdfUrl", "קישור"]);
    const pdfUrl = isSafeHttpUrl(pdfRaw) ? pdfRaw : "";
    const date = getField(row, ["תאריך תעודה", "תאריך", "date"]);

    const isDep60002 = sku === "60002" || /בלה|שק גדול/.test(rawName) && /פקדון|פיקדון/.test(rawName);
    const isDep60060 = sku === "60060" || /משטח סבן/.test(rawName) && /פקדון|פיקדון/.test(rawName);

    const nKey = noteId || `${date}-${rCustNo}`;
    if (!notesById[nKey]) {
      notesById[nKey] = {
        noteId: noteId || nKey,
        date,
        customerNo: rCustNo,
        customerName: rCustName,
        address: rAddr,
        skuCount: 0,
        totalQty: 0,
        deposits60002: 0,
        deposits60060: 0,
        drivePdfUrl: pdfUrl,
        itemsSummary: "",
      };
    }
    const note = notesById[nKey];
    if (!note.drivePdfUrl && pdfUrl) note.drivePdfUrl = pdfUrl;
    note.skuCount += 1;
    note.totalQty += qty;
    if (isDep60002) note.deposits60002 += qty || 1;
    if (isDep60060) note.deposits60060 += qty || 1;

    const official = sku ? dictBySku[sku] : undefined;
    const finalName = official?.name || rawName || sku;
    const finalUnit = unit || official?.unit || "";
    const skuKey = sku || finalName;
    if (skuKey) {
      if (!skuAcc[skuKey]) {
        skuAcc[skuKey] = {
          name: finalName,
          unit: finalUnit,
          totalQty: 0,
          noteIds: {},
          isDeposit: sku === "60002" || sku === "60060" || sku === "60004" || sku === "60006",
        };
      }
      skuAcc[skuKey].totalQty += qty;
      skuAcc[skuKey].noteIds[nKey] = true;
    }
  }

  const archiveNotes = Object.values(notesById)
    .map((n) => ({
      ...n,
      totalQty: Math.round(n.totalQty * 10) / 10,
    }))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const topSkus: SiteSkuAggregate[] = Object.keys(skuAcc)
    .map((sku) => {
      const entry = skuAcc[sku];
      if (!entry) return null;
      return {
        sku,
        name: entry.name,
        unit: entry.unit,
        totalQty: Math.round(entry.totalQty * 10) / 10,
        noteCount: Object.keys(entry.noteIds).length,
        isDeposit: entry.isDeposit,
      };
    })
    .filter((item): item is SiteSkuAggregate => item !== null)
    .sort((a, b) => b.totalQty - a.totalQty);

  // 5. Real-field accuracy score
  const durations = visits
    .map((v) => v.stopDurationMin)
    .filter((d): d is number => d !== null && Number.isFinite(d) && d > 0)
    .sort((a, b) => a - b);
  const avgStopMin = durations.length
    ? Math.round((durations.reduce((sum, x) => sum + x, 0) / durations.length) * 10) / 10
    : null;
  const p80StopMin = computePercentile(durations, 80);

  const ptoMinutes = ptoSessions
    .map((p) => p.netMinutes)
    .filter((m): m is number => m !== null && Number.isFinite(m) && m > 0);
  const hwMinutes = handwritten
    .map((h) => h.unloadMin)
    .filter((m): m is number => m !== null && Number.isFinite(m) && m > 0);

  let ptoVsHandwritingDeltaMin: number | null = null;
  if (ptoMinutes.length && hwMinutes.length) {
    const ptoAvg = ptoMinutes.reduce((a, b) => a + b, 0) / ptoMinutes.length;
    const hwAvg = hwMinutes.reduce((a, b) => a + b, 0) / hwMinutes.length;
    ptoVsHandwritingDeltaMin = Math.round(Math.abs(ptoAvg - hwAvg) * 10) / 10;
  }

  const accuracy = computeSiteAccuracyScore({
    repeatVisitCount: visits.length,
    avgStopMin,
    p80StopMin,
    ptoVsHandwritingDeltaMin,
    hasCoords: Boolean(req.hasCoords),
  });

  return {
    success: true,
    source: "sheets-direct",
    fetchedAt: new Date().toISOString(),
    visits,
    ptoSessions,
    handwritten,
    archiveNotes,
    topSkus,
    accuracy,
  };
}

export const getSiteDetailsServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: SiteDetailsRequest) => ({
    siteKey: String(data?.siteKey || "").trim(),
    address: String(data?.address || "").trim(),
    city: String(data?.city || "").trim(),
    customerNo: String(data?.customerNo || "").trim(),
    hasCoords: Boolean(data?.hasCoords),
  }))
  .handler(async ({ data }): Promise<SiteDetailsPayload> => {
    const { baseUrl, token } = resolveGasConfig();

    if (baseUrl && token) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const qs = new URLSearchParams({
          action: "getSiteDetails",
          token,
          siteKey: data.siteKey,
          address: data.address,
          city: data.city,
          customerNo: data.customerNo,
        });
        const res = await fetch(`${baseUrl}?${qs.toString()}`, {
          method: "GET",
          signal: controller.signal,
          headers: { Accept: "application/json" },
          redirect: "follow",
        });

        const text = await res.text();
        let json: Record<string, unknown> | null = null;
        try {
          json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        } catch {
          json = null;
        }

        if (
          res.ok &&
          json &&
          json["success"] === true &&
          Array.isArray(json["visits"]) &&
          json["accuracy"] &&
          typeof json["accuracy"] === "object"
        ) {
          return {
            success: true,
            source: "gas-live",
            fetchedAt: String(json["fetchedAt"] || new Date().toISOString()),
            visits: json["visits"] as SiteVisitRecord[],
            ptoSessions: Array.isArray(json["ptoSessions"])
              ? (json["ptoSessions"] as SitePtoSessionRecord[])
              : [],
            handwritten: Array.isArray(json["handwritten"])
              ? (json["handwritten"] as SiteHandwrittenRecord[])
              : [],
            archiveNotes: Array.isArray(json["archiveNotes"])
              ? (json["archiveNotes"] as SiteArchiveNoteRecord[])
              : [],
            topSkus: Array.isArray(json["topSkus"]) ? (json["topSkus"] as SiteSkuAggregate[]) : [],
            accuracy: json["accuracy"] as SiteDetailsPayload["accuracy"],
          };
        }
      } catch {
        // Fall through gracefully to direct sheet cross-referencing
      } finally {
        clearTimeout(timer);
      }
    }

    return buildSiteDetailsDirectly(data);
  });
