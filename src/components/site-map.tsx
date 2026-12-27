import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, ExternalLink, Maximize2, Navigation, Radio } from "lucide-react";
import {
  validCoordinates,
  warehouses as defaultWarehouses,
  type SiteRecord,
} from "@/lib/sites-model";

interface SiteMapProps {
  sites: SiteRecord[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  delayed: number;
  critical: number;
  origin: string;
  warehouses?: { id: string; name: string; lat: number; lng: number }[];
}

interface LeafletLayer {
  addTo: (target: LeafletMap | LeafletLayerGroup) => this;
  bindPopup: (html: string) => this;
  on: (event: string, fn: () => void) => this;
  openPopup: () => void;
}

interface LeafletLayerGroup {
  addTo: (target: LeafletMap) => this;
  clearLayers: () => void;
  addLayer: (layer: LeafletLayer) => void;
  zoomToShowLayer?: (layer: LeafletLayer, cb: () => void) => void;
}

interface LeafletBounds {
  extend: (latlng: [number, number]) => void;
  isValid: () => boolean;
}

interface LeafletMap {
  setView: (latlng: [number, number], zoom: number) => this;
  fitBounds: (bounds: LeafletBounds, opts: Record<string, unknown>) => void;
  flyTo: (latlng: [number, number], zoom: number, opts?: Record<string, unknown>) => void;
  invalidateSize: () => void;
  remove: () => void;
}

interface LeafletGlobal {
  map: (el: HTMLElement, opts: Record<string, unknown>) => LeafletMap;
  tileLayer: (url: string, opts: Record<string, unknown>) => { addTo: (map: LeafletMap) => unknown };
  layerGroup: () => LeafletLayerGroup;
  markerClusterGroup?: (opts?: Record<string, unknown>) => LeafletLayerGroup;
  circleMarker: (latlng: [number, number], opts: Record<string, unknown>) => LeafletLayer;
  circle: (latlng: [number, number], opts: Record<string, unknown>) => LeafletLayer;
  latLngBounds: (arr: [number, number][]) => LeafletBounds;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ensureCss(id: string, href: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

function loadScript(id: string, src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset["loaded"] === "true") return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed ${src}`)), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset["loaded"] = "true";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed ${src}`));
    document.head.appendChild(script);
  });
}

async function loadLeafletWithCluster(): Promise<LeafletGlobal> {
  if (typeof window === "undefined") throw new Error("SSR");
  ensureCss("leaflet-cdn-css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
  const win = window as unknown as { L?: LeafletGlobal };
  if (!win.L) {
    await loadScript("leaflet-cdn-js", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
  }
  if (!win.L) throw new Error("כשל בטעינת ספריית המפה");

  // Safely load markercluster plugin from CDN; fall back cleanly to L.layerGroup if unavailable
  try {
    ensureCss(
      "leaflet-cluster-css",
      "https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css",
    );
    ensureCss(
      "leaflet-cluster-default-css",
      "https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css",
    );
    if (typeof win.L.markerClusterGroup !== "function") {
      await loadScript(
        "leaflet-cluster-js",
        "https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js",
      );
    }
  } catch {
    // Non-fatal: cluster plugin optional
  }

  return win.L;
}

function pinColor(p80: number | null, delayed: number, critical: number): string {
  if (p80 === null) return "#64748B";
  if (p80 >= critical) return "#DC2626";
  if (p80 >= delayed) return "#D97706";
  return "#1769AA";
}

export default function SiteMap({
  sites,
  selectedId,
  onSelect,
  delayed,
  critical,
  origin,
  warehouses = defaultWarehouses,
}: SiteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const warehouseLayerRef = useRef<LeafletLayerGroup | null>(null);
  const ringsLayerRef = useRef<LeafletLayerGroup | null>(null);
  const pinLayerRef = useRef<LeafletLayerGroup | null>(null);
  const markersByIdRef = useRef<Record<string, LeafletLayer>>({});
  const lastBoundsRef = useRef<LeafletBounds | null>(null);
  const didInitialFitRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [showRings, setShowRings] = useState(false);

  const validPinCount = useMemo(
    () => sites.filter((s) => validCoordinates(s.lat, s.lng)).length,
    [sites],
  );

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedId) || null,
    [sites, selectedId],
  );

  useEffect(() => {
    let cancelled = false;
    loadLeafletWithCluster()
      .then((L) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, { zoomControl: true }).setView([32.15, 34.89], 11);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap",
        }).addTo(map);

        mapRef.current = map;
        ringsLayerRef.current = L.layerGroup().addTo(map);
        warehouseLayerRef.current = L.layerGroup().addTo(map);
        pinLayerRef.current =
          typeof L.markerClusterGroup === "function"
            ? L.markerClusterGroup({
                maxClusterRadius: 42,
                spiderfyOnMaxZoom: true,
                showCoverageOnHover: false,
                zoomToBoundsOnClick: true,
              }).addTo(map)
            : L.layerGroup().addTo(map);

        setReady(true);
        setTimeout(() => map.invalidateSize(), 80);
      })
      .catch((e) => console.error(e));

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      warehouseLayerRef.current = null;
      ringsLayerRef.current = null;
      pinLayerRef.current = null;
      didInitialFitRef.current = false;
    };
  }, []);

  const fitAllBounds = useCallback(() => {
    const map = mapRef.current;
    const bounds = lastBoundsRef.current;
    if (!map || !bounds || !bounds.isValid()) return;
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14, animate: true });
  }, []);

  // Render optional 10km / 20km radius rings around active origin warehouse
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L;
    const ringsLayer = ringsLayerRef.current;
    if (!ready || !L || !ringsLayer) return;
    ringsLayer.clearLayers();
    if (!showRings) return;

    const activeWarehouse = warehouses.find((w) => w.id === origin) || warehouses[0];
    if (!activeWarehouse || !validCoordinates(activeWarehouse.lat, activeWarehouse.lng)) return;

    [
      { radius: 20000, color: "#64748B", dashArray: "6 6", fillOpacity: 0.03 },
      { radius: 10000, color: "#1769AA", dashArray: "4 4", fillOpacity: 0.06 },
    ].forEach((ring) => {
      L.circle([activeWarehouse.lat, activeWarehouse.lng], {
        radius: ring.radius,
        color: ring.color,
        weight: 1.5,
        dashArray: ring.dashArray,
        fillColor: ring.color,
        fillOpacity: ring.fillOpacity,
        interactive: false,
      }).addTo(ringsLayer);
    });
  }, [ready, showRings, origin, warehouses]);

  // Render warehouse pins & clustered customer pins
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletGlobal }).L;
    const map = mapRef.current;
    const wLayer = warehouseLayerRef.current;
    const pLayer = pinLayerRef.current;
    if (!ready || !L || !map || !wLayer || !pLayer) return;

    wLayer.clearLayers();
    pLayer.clearLayers();
    markersByIdRef.current = {};
    const bounds = L.latLngBounds([]);

    warehouses.forEach((w) => {
      if (!validCoordinates(w.lat, w.lng)) return;
      const isOrigin = w.id === origin;
      L.circleMarker([w.lat, w.lng], {
        radius: isOrigin ? 12 : 9,
        fillColor: isOrigin ? "#102A43" : "#20A4C8",
        color: isOrigin ? "#BAE6FD" : "#FFFFFF",
        weight: isOrigin ? 3 : 2,
        fillOpacity: 1,
      })
        .bindPopup(
          `<div dir="rtl" style="font-family:Rubik,Heebo,sans-serif;min-width:140px;">
            <strong>${escapeHtml(w.name)}</strong><br/>
            <span style="font-size:12px;color:#475569;">${isOrigin ? "מחסן מוצא פעיל" : "מחסן ח. סבן"}</span>
          </div>`,
        )
        .addTo(wLayer);
      bounds.extend([w.lat, w.lng]);
    });

    sites.forEach((site) => {
      if (!validCoordinates(site.lat, site.lng)) return;
      const lat = site.lat;
      const lng = site.lng as number;
      const isSelected = site.id === selectedId;
      const marker = L.circleMarker([lat, lng], {
        radius: isSelected ? 11 : 7,
        fillColor: pinColor(site.p80Min, delayed, critical),
        color: isSelected ? "#102A43" : "#FFFFFF",
        weight: isSelected ? 3 : 2,
        opacity: 1,
        fillOpacity: 0.94,
      });

      const safeVisits = site.repeatVisitCount ?? site.visits ?? "—";
      const safeP80 = site.p80Min !== null ? `${site.p80Min} דק׳` : "—";
      marker.bindPopup(
        `<div dir="rtl" style="font-family:Rubik,Heebo,sans-serif;min-width:185px;">
          <div style="font-weight:700;color:#102A43;font-size:13px;">${escapeHtml(site.customer)}</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">${escapeHtml(site.address)}${site.city ? `, ${escapeHtml(site.city)}` : ""}</div>
          <div style="font-size:12px;margin-top:6px;padding-top:5px;border-top:1px solid #e2e8f0;">
            ביקורים: <strong>${escapeHtml(safeVisits)}</strong> · P80: <strong>${escapeHtml(safeP80)}</strong>
          </div>
          ${site.accuracyScore != null ? `<div style="font-size:11px;color:#1769AA;margin-top:3px;">ציון אימות אתר: <strong>${escapeHtml(site.accuracyScore)}%</strong></div>` : ""}
        </div>`,
      );

      marker.on("click", () => onSelect(site.id));
      pLayer.addLayer(marker);
      markersByIdRef.current[site.id] = marker;
      bounds.extend([lat, lng]);
    });

    lastBoundsRef.current = bounds;
    if (!didInitialFitRef.current && !selectedId && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
      didInitialFitRef.current = true;
    }
  }, [ready, sites, selectedId, delayed, critical, origin, warehouses, onSelect]);

  // Smooth zoom + popup open when selectedId changes (supports MarkerClusterGroup)
  useEffect(() => {
    const map = mapRef.current;
    const pLayer = pinLayerRef.current;
    if (!ready || !map || !selectedSite) return;
    if (!validCoordinates(selectedSite.lat, selectedSite.lng)) return;

    const targetLat = selectedSite.lat;
    const targetLng = selectedSite.lng as number;
    const marker = markersByIdRef.current[selectedSite.id];
    map.flyTo([targetLat, targetLng], 16, { duration: 0.6 });

    if (marker) {
      const open = () => {
        try {
          marker.openPopup();
        } catch {
          // ignore if unmounted
        }
      };
      const zoomFn = pLayer?.zoomToShowLayer;
      if (zoomFn && pLayer) {
        setTimeout(() => zoomFn.call(pLayer, marker, open), 220);
      } else {
        setTimeout(open, 380);
      }
    }
  }, [ready, selectedSite]);

  return (
    <div className="relative w-full">
      <div className="map-controls-bar">
        <span className="gps-coverage-pill" title="אתרים עם קואורדינטות GPS מאומתות מתוך הסינון הנוכחי">
          <Crosshair size={13} />
          <strong>
            {validPinCount}/{sites.length}
          </strong>{" "}
          סיכות פעילות
        </span>
        <div className="map-controls-actions">
          <button
            type="button"
            className={`map-ctrl-btn ${showRings ? "is-active" : ""}`}
            onClick={() => setShowRings((prev) => !prev)}
          >
            <Radio size={13} />
            טבעות 10/20 ק״מ
          </button>
          <button
            type="button"
            className="map-ctrl-btn"
            onClick={fitAllBounds}
            disabled={validPinCount === 0 && warehouses.length === 0}
          >
            <Maximize2 size={13} />
            התאם מפה לסיכות
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="map-frame min-h-[500px] w-full rounded-xl overflow-hidden"
      />

      {selectedSite && !validCoordinates(selectedSite.lat, selectedSite.lng) && (
        <div className="missing-gps-banner" role="status">
          <div className="missing-gps-text">
            <strong>לאתר {selectedSite.customer} אין עדיין קואורדינטות GPS מאומתות</strong>
            <span>
              {selectedSite.address}
              {selectedSite.city ? `, ${selectedSite.city}` : ""} — הרץ{" "}
              <code>enrichSitesDistanceAndGps()</code> בגיליון כדי למקם סיכה על המפה.
            </span>
          </div>
          <div className="missing-gps-links">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selectedSite.address} ${selectedSite.city}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={13} />
              חפש במפות
            </a>
            <a
              href={`https://waze.com/ul?q=${encodeURIComponent(`${selectedSite.address} ${selectedSite.city}`)}&navigate=yes`}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation size={13} />
              Waze
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
