export type Filter = "all" | "critical" | "delayed" | "normal" | "missing_gps";
export type Sort = "severity" | "p80" | "visits" | "distance";
export type SeverityLevel = "normal" | "delayed" | "critical" | "unknown";

export interface SiteRecord {
  id: string;
  siteKey?: string | undefined;
  customer: string;
  customerCode: string;
  address: string;
  city: string;
  visits: number | null;
  repeatVisitCount?: number | undefined;
  accuracyScore?: number | undefined;
  avgStopMin: number | null;
  maxStopMin: number | null;
  p80Min: number | null;
  lat: number | null;
  lng: number | null;
  distHarashKm: number | null;
  driveHarashMin: number | null;
  distTalmidKm: number | null;
  driveTalmidMin: number | null;
}

export interface SiteAccuracyMetrics {
  repeatVisitCount: number;
  avgStopMin: number | null;
  p80StopMin: number | null;
  ptoVsHandwritingDeltaMin: number | null;
  gpsConfidence: "verified" | "missing";
  accuracyScore: number;
  scoredPoints: number;
  maxPoints: number;
}

export interface SiteVisitRecord {
  visitKey: string;
  date: string;
  driver: string;
  truck: string;
  arrival: string;
  departure: string;
  stopDurationMin: number | null;
  deliveryNoteId: string;
  source: string;
  qualityFlags: string;
}

export interface SitePtoSessionRecord {
  date: string;
  truck: string;
  driver: string;
  openTime: string;
  closeTime: string;
  netMinutes: number | null;
  address: string;
  matchStatus: string;
}

export interface SiteHandwrittenRecord {
  date: string;
  driver: string;
  truck: string;
  craneWindow: string;
  unloadMin: number | null;
  waitMin: number | null;
  delayNote: string;
  returnsCredits: string;
  signatureStatus: string;
  warehouseStamp: string;
  deliveryNoteId: string;
}

export interface SiteArchiveNoteRecord {
  noteId: string;
  date: string;
  customerNo: string;
  customerName: string;
  address: string;
  skuCount: number;
  totalQty: number;
  deposits60002: number;
  deposits60060: number;
  drivePdfUrl: string;
  itemsSummary: string;
}

export interface SiteSkuAggregate {
  sku: string;
  name: string;
  unit: string;
  totalQty: number;
  noteCount: number;
  isDeposit: boolean;
}

export interface SiteDetailsPayload {
  success: boolean;
  source: string;
  fetchedAt: string;
  visits: SiteVisitRecord[];
  ptoSessions: SitePtoSessionRecord[];
  handwritten: SiteHandwrittenRecord[];
  archiveNotes: SiteArchiveNoteRecord[];
  topSkus: SiteSkuAggregate[];
  accuracy: SiteAccuracyMetrics;
}

export const warehouses = [
  {
    id: "harash_10",
    name: "מחסן החרש 10",
    address: "החרש 10, הוד השרון",
    lat: 32.1508,
    lng: 34.8926,
  },
  {
    id: "hatalmid_6",
    name: "מחסן התלמיד 6",
    address: "התלמיד 6, הוד השרון",
    lat: 32.1544,
    lng: 34.8886,
  },
];

export function validCoordinates(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0) &&
    lat >= 29 &&
    lat <= 34 &&
    lng >= 33 &&
    lng <= 37
  );
}

export function validThresholds(delayed: number, critical: number): boolean {
  return (
    Number.isFinite(delayed) &&
    Number.isFinite(critical) &&
    delayed >= 1 &&
    critical > delayed &&
    critical <= 120
  );
}

export function severity(
  p80Min: number | null,
  delayed: number,
  critical: number,
): SeverityLevel {
  if (p80Min === null || !Number.isFinite(p80Min)) return "unknown";
  if (p80Min >= critical) return "critical";
  if (p80Min >= delayed) return "delayed";
  return "normal";
}

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  critical: 3,
  delayed: 2,
  normal: 1,
  unknown: 0,
};

export function normalizeSiteText(input: unknown): string {
  return String(input ?? "")
    .replace(/[\u200f\u200e]/g, "")
    .toLowerCase()
    .replace(/["'״׳’`.,_\-/\\():;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDigits(input: unknown): string {
  return String(input ?? "")
    .replace(/\.0+$/, "")
    .replace(/[^0-9]/g, "");
}

export function addressMatchesSite(
  rowAddr: string,
  rowCity: string,
  targetAddr: string,
  targetCity: string,
): boolean {
  const tAddr = normalizeSiteText(targetAddr);
  if (!tAddr || tAddr.length < 3) return false;
  const rAddr = normalizeSiteText(rowAddr);
  if (!rAddr) return false;
  if (rAddr === tAddr) return true;
  if (rAddr.includes(tAddr) || tAddr.includes(rAddr)) return true;

  const rTokens = rAddr.split(" ").filter((t) => t.length >= 2);
  const tTokens = tAddr.split(" ").filter((t) => t.length >= 2);
  if (!rTokens.length || !tTokens.length) return false;

  const tNums = tTokens.filter((t) => /^\d+$/.test(t));
  let hits = 0;
  let numHit = false;
  for (const tok of tTokens) {
    if (rTokens.includes(tok)) {
      hits++;
      if (/^\d+$/.test(tok)) numHit = true;
    }
  }

  let cityOk = true;
  const tCity = normalizeSiteText(targetCity);
  const rCity = normalizeSiteText(rowCity);
  if (tCity && rCity) {
    cityOk = rCity.includes(tCity) || tCity.includes(rCity);
  }

  if (hits >= 2 && cityOk) return true;
  if (hits >= 1 && numHit && tNums.length > 0 && cityOk && tTokens.length <= 3) return true;
  return false;
}

export function computePercentile(sortedArr: number[], p: number): number | null {
  if (!sortedArr.length) return null;
  const idx = Math.max(0, Math.min(sortedArr.length - 1, Math.ceil((p / 100) * sortedArr.length) - 1));
  const value = sortedArr[idx];
  return value === undefined ? null : Math.round(value * 10) / 10;
}

export function computeSiteAccuracyScore(params: {
  repeatVisitCount: number;
  avgStopMin: number | null;
  p80StopMin: number | null;
  ptoVsHandwritingDeltaMin: number | null;
  hasCoords: boolean;
}): SiteAccuracyMetrics {
  const repeatCount = Math.max(0, Math.round(params.repeatVisitCount || 0));
  const avg = params.avgStopMin;
  const p80 = params.p80StopMin;
  const deltaMin = params.ptoVsHandwritingDeltaMin;
  const hasCoords = Boolean(params.hasCoords);

  let score = 0;
  let maxPossible = 0;

  // GPS confidence (25 pts)
  maxPossible += 25;
  const gpsConfidence: "verified" | "missing" = hasCoords ? "verified" : "missing";
  if (hasCoords) score += 25;

  // Repeat visits confidence (30 pts)
  maxPossible += 30;
  if (repeatCount >= 5) score += 30;
  else if (repeatCount >= 3) score += 22;
  else if (repeatCount >= 1) score += 12;

  // Duration completeness (20 pts)
  maxPossible += 20;
  if (avg !== null && p80 !== null) score += 20;
  else if (avg !== null || p80 !== null) score += 10;

  // PTO vs handwriting cross-check (25 pts — scored strictly when both exist)
  if (deltaMin !== null && Number.isFinite(deltaMin)) {
    maxPossible += 25;
    if (deltaMin <= 5) score += 25;
    else if (deltaMin <= 15) score += 17;
    else if (deltaMin <= 30) score += 8;
  }

  return {
    repeatVisitCount: repeatCount,
    avgStopMin: avg,
    p80StopMin: p80,
    ptoVsHandwritingDeltaMin: deltaMin,
    gpsConfidence,
    accuracyScore: maxPossible > 0 ? Math.round((score / maxPossible) * 100) : 0,
    scoredPoints: score,
    maxPoints: maxPossible,
  };
}

export function isSafeHttpUrl(rawUrl: unknown): boolean {
  const s = String(rawUrl ?? "").trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function filterSites(
  sites: SiteRecord[],
  query: string,
  filter: Filter,
  sort: Sort,
  delayed: number,
  critical: number,
  origin: string,
): SiteRecord[] {
  const q = query.trim().toLowerCase();

  const filtered = sites.filter((s) => {
    const sev = severity(s.p80Min, delayed, critical);
    if (filter === "missing_gps" && validCoordinates(s.lat, s.lng)) return false;
    if (
      (filter === "critical" || filter === "delayed" || filter === "normal") &&
      sev !== filter
    ) {
      return false;
    }

    if (!q) return true;
    return (
      s.customer.toLowerCase().includes(q) ||
      s.customerCode.toLowerCase().includes(q) ||
      s.address.toLowerCase().includes(q) ||
      s.city.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    if (sort === "p80") return (b.p80Min ?? -1) - (a.p80Min ?? -1);
    if (sort === "visits") return (b.visits ?? 0) - (a.visits ?? 0);
    if (sort === "distance") {
      const distA = origin === "hatalmid_6" ? a.distTalmidKm : a.distHarashKm;
      const distB = origin === "hatalmid_6" ? b.distTalmidKm : b.distHarashKm;
      return (distA ?? 9999) - (distB ?? 9999);
    }

    const rankDiff =
      SEVERITY_RANK[severity(b.p80Min, delayed, critical)] -
      SEVERITY_RANK[severity(a.p80Min, delayed, critical)];
    if (rankDiff !== 0) return rankDiff;
    return (b.p80Min ?? -1) - (a.p80Min ?? -1);
  });
}
