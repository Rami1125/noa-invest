/**
 * /logistics-dict — קטלוג מילון לוגיסטי מלא + העשרת ידע טכני + ADMIN/Studio
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageOff,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Truck,
  Warehouse,
  X,
  Shield,
  Video,
  Pencil,
  Save,
  Film,
} from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import {
  getLogisticsDictFn,
  refreshLogisticsDictFn,
  enrichProductKnowledgeFn,
  updateLogisticsDictItemFn,
  resolveLinkedProductsFn,
  suggestPrerequisiteFromDictFn,
  type LogisticsDictItem,
  type ProductKnowledge,
} from "@/lib/logistics-dict.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/logistics-dict")({
  head: () => ({
    meta: [
      { title: "מילון לוגיסטי — ח. סבן" },
      { name: "description", content: "קטלוג מלא מטאב מילון_לוגיסט · מק״ט, מחיר, מחסן, ידע טכני, סרטון, מדד ידע" },
    ],
  }),
  component: LogisticsDictPage,
});

const PAGE_SIZE = 100;
type PriceFilter = "all" | "with_price" | "no_price" | "no_image" | "no_video" | "low_knowledge";

function knowledgeTone(score: number): string {
  if (score >= 80) return "bg-emerald-500/15 text-emerald-800 border-emerald-500/30";
  if (score >= 60) return "bg-amber-500/15 text-amber-900 border-amber-500/30";
  return "bg-rose-500/15 text-rose-800 border-rose-500/30";
}

function youtubeEmbed(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace("/", "").trim();
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (u.hostname.includes("youtube.com")) {
      const id = u.searchParams.get("v");
      if (id) return `https://www.youtube.com/embed/${id}`;
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts[0] === "embed" && parts[1]) return `https://www.youtube.com/embed/${parts[1]}`;
      if (parts[0] === "shorts" && parts[1]) return `https://www.youtube.com/embed/${parts[1]}`;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function useDebounced(value: string, ms: number): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function formatPrice(n: number | null): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    maximumFractionDigits: 2,
  }).format(n);
}

function LogisticsDictPage() {
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 180);
  const [category, setCategory] = useState("");
  const [warehouse, setWarehouse] = useState("");
  const [driver, setDriver] = useState("");
  const [priceFilter, setPriceFilter] = useState<PriceFilter>("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<LogisticsDictItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adminMode, setAdminMode] = useState(false);
  const [adminPin, setAdminPin] = useState(() => {
    try {
      return sessionStorage.getItem("logistics-admin-pin") || "";
    } catch {
      return "";
    }
  });

  const q = useQuery({
    queryKey: ["logistics-dict-full"],
    queryFn: () => getLogisticsDictFn(),
    staleTime: 10 * 60_000,
  });

  const items = q.data?.items ?? [];

  const filtered = useMemo(() => {
    const term = debounced.trim().toLowerCase();
    return items.filter((it) => {
      if (category && it.category !== category) return false;
      if (warehouse && it.warehouse !== warehouse) return false;
      if (driver && it.driverTruck !== driver) return false;
      if (priceFilter === "with_price" && it.listPrice == null && it.netPrice == null) return false;
      if (priceFilter === "no_price" && (it.listPrice != null || it.netPrice != null)) return false;
      if (priceFilter === "no_image" && it.imageUrl) return false;
      if (priceFilter === "no_video" && it.videoUrl) return false;
      if (priceFilter === "low_knowledge" && (it.knowledgeScore ?? 0) >= 60) return false;
      if (!term) return true;
      return (
        it.sku.toLowerCase().includes(term) ||
        it.name.toLowerCase().includes(term) ||
        it.keywords.toLowerCase().includes(term) ||
        it.category.toLowerCase().includes(term)
      );
    });
  }, [items, debounced, category, warehouse, driver, priceFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [debounced, category, warehouse, driver, priceFilter]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refreshLogisticsDictFn();
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <PageHeader
        title="מילון לוגיסטי"
        subtitle={
          q.isLoading
            ? "טוען מילון_לוגיסט…"
            : q.isError
              ? "שגיאה בטעינה"
              : `${q.data?.source ?? "מילון_לוגיסט"} · ${q.data?.total ?? 0} מוצרים · ${q.data?.readVia ?? ""}`
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (adminMode) {
                  setAdminMode(false);
                  return;
                }
                const pin = window.prompt("קוד מנהל (LOGISTICS_ADMIN_PIN):", adminPin) || "";
                if (!pin.trim()) return;
                setAdminPin(pin.trim());
                try {
                  sessionStorage.setItem("logistics-admin-pin", pin.trim());
                } catch {
                  /* ignore */
                }
                setAdminMode(true);
              }}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition",
                adminMode
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-900"
                  : "hover:bg-muted",
              )}
            >
              <Shield className="h-4 w-4" />
              {adminMode ? "מצב מנהל פעיל" : "ADMIN"}
            </button>
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={q.isFetching || refreshing}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition hover:bg-muted"
            >
              <RefreshCw className={cn("h-4 w-4", (q.isFetching || refreshing) && "animate-spin")} />
              רענון
            </button>
          </div>
        }
      />

      <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 md:px-8" dir="rtl">
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Kpi label="סה״כ מוצרים" value={q.isLoading ? "…" : String(q.data?.total ?? 0)} />
          <Kpi label="תוצאות מסוננות" value={q.isLoading ? "…" : String(filtered.length)} />
          <Kpi label="עם מחיר" value={q.isLoading ? "…" : String(q.data?.withPrice ?? 0)} />
          <Kpi label="עם סרטון" value={q.isLoading ? "…" : String(q.data?.withVideo ?? 0)} />
          <Kpi label="ממוצע מדד ידע" value={q.isLoading ? "…" : String(q.data?.avgKnowledgeScore ?? 0)} />
          <Kpi label="ידע חלקי (<60)" value={q.isLoading ? "…" : String(q.data?.lowKnowledgeCount ?? 0)} />
        </section>

        <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="חיפוש מק״ט, שם, סלנג, קטגוריה…"
              className="w-full rounded-xl border bg-background py-2.5 pr-10 pl-3 text-sm outline-none focus:border-primary"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {([["all", "הכל"], ["with_price", "עם מחיר"], ["no_price", "חסר מחיר"], ["no_image", "חסר תמונה"], ["no_video", "חסר סרטון"], ["low_knowledge", "ידע חלקי"]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setPriceFilter(k)} className={cn("rounded-full border px-3 py-1.5 text-xs font-bold transition", priceFilter === k ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-background text-muted-foreground hover:bg-muted")}>
                {label}
              </button>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border bg-background px-3 py-2 text-sm">
              <option value="">כל הקטגוריות</option>
              {(q.data?.categories ?? []).map((c) => (
                <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
              ))}
            </select>
            <select value={warehouse} onChange={(e) => setWarehouse(e.target.value)} className="rounded-xl border bg-background px-3 py-2 text-sm">
              <option value="">כל המחסנים</option>
              {(q.data?.warehouses ?? []).map((c) => (
                <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
              ))}
            </select>
            <select value={driver} onChange={(e) => setDriver(e.target.value)} className="rounded-xl border bg-background px-3 py-2 text-sm">
              <option value="">כל הנהגים</option>
              {(q.data?.drivers ?? []).map((c) => (
                <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
              ))}
            </select>
          </div>
        </section>

        {q.isLoading && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            טוען קטלוג מלא ממילון_לוגיסט…
          </div>
        )}

        {q.isError && (
          <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <div className="font-bold">שגיאה בטעינת המילון</div>
              <div className="text-xs opacity-80">{q.error instanceof Error ? q.error.message : String(q.error)}</div>
            </div>
          </div>
        )}

        {!q.isLoading && !q.isError && (
          <div className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {pageItems.map((it) => (
                <button
                  key={it.sku + (it.sheetRow || "")}
                  type="button"
                  onClick={() => setSelected(it)}
                  className="flex gap-3 rounded-2xl border bg-card p-3 text-right shadow-sm transition hover:border-primary/40 hover:shadow-md"
                >
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border bg-muted/40">
                    {it.imageUrl ? (
                      <img src={it.imageUrl} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-muted-foreground"><Package className="h-6 w-6 opacity-40" /></div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-bold text-muted-foreground">{it.sku}</div>
                    <div className="line-clamp-2 text-sm font-bold leading-snug">{it.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {it.category && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold">{it.category}</span>}
                      {it.videoUrl && <span className="rounded-full bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">סרטון</span>}
                      <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px] font-bold", knowledgeTone(it.knowledgeScore ?? 0))}>
                        ידע {it.knowledgeScore ?? 0}
                      </span>
                      {(it.prerequisiteSkus?.length ?? 0) > 0 && (
                        <span className="rounded-full bg-[#1769AA]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#1769AA]">חובה לפני</span>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-bold text-primary">{formatPrice(it.netPrice ?? it.listPrice)}</div>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button type="button" disabled={safePage <= 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40">
                <ChevronRight className="h-4 w-4" /> הקודם
              </button>
              <span className="text-xs text-muted-foreground">עמוד {safePage + 1} / {pageCount}</span>
              <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} className="inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40">
                הבא <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {selected && (
        <ProductDrawer
          item={selected}
          adminMode={adminMode}
          adminPin={adminPin}
          onClose={() => setSelected(null)}
          onSaved={(next) => {
            setSelected(next);
            void q.refetch();
          }}
        />
      )}
    </>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-3 shadow-sm">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function ProductDrawer({
  item,
  onClose,
  adminMode,
  adminPin,
  onSaved,
}: {
  item: LogisticsDictItem;
  onClose: () => void;
  adminMode: boolean;
  adminPin: string;
  onSaved: (item: LogisticsDictItem) => void;
}) {
  const [knowledge, setKnowledge] = useState<ProductKnowledge | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [form, setForm] = useState({
    name: item.name,
    category: item.category,
    unit: item.unit,
    keywords: item.keywords,
    techInfo: item.techInfo,
    techUrl: item.techUrl,
    videoUrl: item.videoUrl || "",
    mediaCode: item.mediaCode,
    imageUrl: item.imageUrl,
    deposit: item.deposit,
    weightKg: item.weightKg == null ? "" : String(item.weightKg),
    warehouse: item.warehouse,
    driverTruck: item.driverTruck,
    listPrice: item.listPrice == null ? "" : String(item.listPrice),
    netPrice: item.netPrice == null ? "" : String(item.netPrice),
    prerequisiteSkus: (item.prerequisiteSkus || []).join(", "),
    relatedSkus: (item.relatedSkus || []).join(", "),
    confirmPriceChange: false as boolean,
  });
  const [linkedPre, setLinkedPre] = useState<{ sku: string; name: string }[]>([]);
  const [linkedRel, setLinkedRel] = useState<{ sku: string; name: string }[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { sku: string; name: string; unit: string; reason: string }[]
  >([]);

  useEffect(() => {
    setForm({
      name: item.name,
      category: item.category,
      unit: item.unit,
      keywords: item.keywords,
      techInfo: item.techInfo,
      techUrl: item.techUrl,
      videoUrl: item.videoUrl || "",
      mediaCode: item.mediaCode,
      imageUrl: item.imageUrl,
      deposit: item.deposit,
      weightKg: item.weightKg == null ? "" : String(item.weightKg),
      warehouse: item.warehouse,
      driverTruck: item.driverTruck,
      listPrice: item.listPrice == null ? "" : String(item.listPrice),
      netPrice: item.netPrice == null ? "" : String(item.netPrice),
      prerequisiteSkus: (item.prerequisiteSkus || []).join(", "),
      relatedSkus: (item.relatedSkus || []).join(", "),
      confirmPriceChange: false,
    });
    setEditing(false);
    setSaveMsg("");
    setSuggestions([]);
  }, [item]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (item.prerequisiteSkus?.length) {
          const rows = await resolveLinkedProductsFn({ data: { skus: item.prerequisiteSkus } });
          if (!cancelled) setLinkedPre(rows.map((r) => ({ sku: r.sku, name: r.name })));
        } else if (!cancelled) setLinkedPre([]);
        if (item.relatedSkus?.length) {
          const rows = await resolveLinkedProductsFn({ data: { skus: item.relatedSkus } });
          if (!cancelled) setLinkedRel(rows.map((r) => ({ sku: r.sku, name: r.name })));
        } else if (!cancelled) setLinkedRel([]);
      } catch {
        if (!cancelled) {
          setLinkedPre([]);
          setLinkedRel([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr("");
    setKnowledge(null);
    void (async () => {
      try {
        const data = await enrichProductKnowledgeFn({
          data: {
            sku: item.sku,
            name: item.name,
            category: item.category,
            unit: item.unit,
            keywords: item.keywords,
            techInfo: item.techInfo,
            techUrl: item.techUrl,
            deposit: item.deposit,
            weightKg: item.weightKg,
            warehouse: item.warehouse,
            listPrice: item.listPrice,
            netPrice: item.netPrice,
          },
        });
        if (!cancelled) setKnowledge(data);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item]);

  const embed = item.videoUrl ? youtubeEmbed(item.videoUrl) : null;

  async function onSave() {
    setSaving(true);
    setSaveMsg("");
    try {
      const parseSkus = (raw: string) =>
        raw
          .split(/[,;\s]+/)
          .map((s) => s.trim())
          .filter((s) => /^\d{4,12}$/.test(s));
      const priceChanged =
        (form.listPrice !== "" && Number(form.listPrice) !== (item.listPrice ?? NaN)) ||
        (form.netPrice !== "" && Number(form.netPrice) !== (item.netPrice ?? NaN));
      const res = await updateLogisticsDictItemFn({
        data: {
          sku: item.sku,
          sheetRow: item.sheetRow,
          name: form.name,
          category: form.category,
          unit: form.unit,
          keywords: form.keywords,
          techInfo: form.techInfo,
          techUrl: form.techUrl,
          videoUrl: form.videoUrl,
          mediaCode: form.mediaCode,
          imageUrl: form.imageUrl,
          deposit: form.deposit,
          weightKg: form.weightKg === "" ? null : Number(form.weightKg),
          warehouse: form.warehouse,
          driverTruck: form.driverTruck,
          listPrice: form.listPrice === "" ? undefined : Number(form.listPrice),
          netPrice: form.netPrice === "" ? undefined : Number(form.netPrice),
          confirmPriceChange: priceChanged ? form.confirmPriceChange === true : undefined,
          prerequisiteSkus: parseSkus(form.prerequisiteSkus),
          relatedSkus: parseSkus(form.relatedSkus),
          adminPin,
        },
      });
      setSaveMsg("נשמר לגיליון מילון_לוגיסט");
      setEditing(false);
      onSaved(res.item);
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-start" dir="rtl">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="סגור" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col overflow-y-auto border-l bg-card shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-card/95 px-4 py-3 backdrop-blur">
          <div>
            <h2 className="font-display text-base font-bold">כרטיס מוצר מקצועי</h2>
            <p className="text-[11px] text-muted-foreground">מקור אמת לצ׳אט נועה · מילון_לוגיסט</p>
          </div>
          <div className="flex items-center gap-2">
            {adminMode && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold",
                  editing ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
                )}
              >
                <Pencil className="h-3.5 w-3.5" />
                {editing ? "תצוגה" : "עריכה"}
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-xl border p-2 hover:bg-muted">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4">
          <div className="aspect-video overflow-hidden rounded-2xl border bg-muted/30">
            {item.imageUrl ? (
              <img src={item.imageUrl} alt={item.name} className="h-full w-full object-contain" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                <ImageOff className="h-8 w-8 opacity-50" />
                <span className="text-xs">אין תמונה במאגר</span>
              </div>
            )}
          </div>

          <div>
            <div className="text-[11px] font-bold text-muted-foreground">מק״ט {item.sku}</div>
            <h3 className="text-lg font-black leading-snug text-[#102A43]">{item.name}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {item.category && (
                <span className="rounded-full bg-[#1769AA]/10 px-2 py-0.5 text-[11px] font-bold text-[#1769AA]">{item.category}</span>
              )}
              {item.unit && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{item.unit}</span>}
              {item.videoUrl && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                  <Film className="h-3 w-3" /> סרטון
                </span>
              )}
            </div>
          </div>

          <section className="grid grid-cols-2 gap-2 text-sm">
            <Field label="מחירון" value={formatPrice(item.listPrice)} />
            <Field label="נטו לפני מע״מ" value={formatPrice(item.netPrice)} />
            <Field label="משקל יח׳ (ק״ג)" value={item.weightKg == null ? "—" : String(item.weightKg)} />
            <Field label="פקדון" value={item.deposit || "—"} />
            <Field label="מחסן" value={item.warehouse || "—"} />
            <Field label="נהג / משאית" value={item.driverTruck || "—"} />
            <Field label="קוד מדיה" value={item.mediaCode || "—"} />
            <Field label="שורה בגיליון" value={item.sheetRow ? String(item.sheetRow) : "—"} />
          </section>

          <section className="space-y-2 rounded-2xl border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-black text-[#102A43]">מדד ידע לנציג</div>
              <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-bold", knowledgeTone(item.knowledgeScore ?? 0))}>
                {item.knowledgeScore ?? 0}/100
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-[#1769AA] transition-all"
                style={{ width: `${Math.min(100, item.knowledgeScore ?? 0)}%` }}
              />
            </div>
            {(item.knowledgeGaps?.length ?? 0) > 0 && (
              <p className="text-[11px] text-muted-foreground">
                חסר: {(item.knowledgeGaps || []).join(" · ")}
              </p>
            )}
          </section>

          {(linkedPre.length > 0 || linkedRel.length > 0) && (
            <section className="space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="text-sm font-black text-amber-950">מערכת מוצרים (חובה לפני / מקשר)</div>
              {linkedPre.length > 0 && (
                <div>
                  <div className="mb-1 text-[11px] font-bold text-amber-900">חובה לפני יישום</div>
                  <ul className="space-y-1 text-sm">
                    {linkedPre.map((x) => (
                      <li key={x.sku} className="rounded-lg bg-background/80 px-2 py-1.5">
                        <span className="font-bold">{x.sku}</span> · {x.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {linkedRel.length > 0 && (
                <div>
                  <div className="mb-1 text-[11px] font-bold text-amber-900">מוצרים מקשרים</div>
                  <ul className="space-y-1 text-sm">
                    {linkedRel.map((x) => (
                      <li key={x.sku} className="rounded-lg bg-background/80 px-2 py-1.5">
                        <span className="font-bold">{x.sku}</span> · {x.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          <section className="space-y-2 rounded-2xl border border-[#102A43]/10 bg-[#F3F7FB] p-3">
            <div className="flex items-center gap-2 text-sm font-black text-[#102A43]">
              <Video className="h-4 w-4 text-[#1769AA]" />
              סרטון הדרכה / מוצר
            </div>
            {embed ? (
              <div className="aspect-video overflow-hidden rounded-xl border bg-black">
                <iframe
                  title={`סרטון ${item.name}`}
                  src={embed}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : item.videoUrl ? (
              <a href={item.videoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs font-bold text-primary">
                <ExternalLink className="h-3.5 w-3.5" /> פתח סרטון
              </a>
            ) : (
              <p className="text-xs text-muted-foreground">
                אין סרטון משויך. במצב מנהל ניתן להוסיף קישור YouTube.
              </p>
            )}
          </section>

          {adminMode && editing && (
            <section className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-3">
              <div className="flex items-center gap-2 text-sm font-black text-amber-950">
                <Shield className="h-4 w-4" />
                סטודיו אדמין — עריכת נתוני מוצר
              </div>
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2 text-[11px] leading-relaxed text-rose-950">
                עדכון מחיר ופקדון משפיע על מילון_לוגיסט ועל הצ׳אט. סמנו אישור מחיר במפורש לפני שמירה.
              </div>
              {([
                ["name", "שם מוצר רשמי"],
                ["category", "קטגוריה"],
                ["unit", "יחידת מידה"],
                ["keywords", "סלנג / מילות מפתח מקצועי"],
                ["techInfo", "מידע טכני"],
                ["techUrl", "קישור מפרט (techUrl)"],
                ["videoUrl", "קישור סרטון (YouTube)"],
                ["imageUrl", "קישור תמונה"],
                ["mediaCode", "קוד מדיה"],
                ["deposit", "פקדון"],
                ["weightKg", "משקל / מידה (ק\"ג)"],
                ["listPrice", "מחיר מחירון"],
                ["netPrice", "מחיר נטו"],
                ["prerequisiteSkus", "חובה לפני — מק\"טים (פסיקים)"],
                ["relatedSkus", "מוצרים מקשרים — מק\"טים (פסיקים)"],
                ["warehouse", "מחסן"],
                ["driverTruck", "נהג / משאית"],
              ] as const).map(([key, label]) => (
                <label key={key} className="block space-y-1">
                  <span className="text-[10px] font-bold text-muted-foreground">{label}</span>
                  {key === "techInfo" || key === "keywords" ? (
                    <textarea
                      value={String(form[key] ?? "")}
                      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      rows={key === "techInfo" ? 3 : 2}
                      className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                    />
                  ) : (
                    <input
                      value={String(form[key] ?? "")}
                      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="w-full rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                      dir={key.toLowerCase().includes("url") || key === "mediaCode" || key.includes("Sku") ? "ltr" : "rtl"}
                    />
                  )}
                </label>
              ))}
              <label className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-background px-3 py-2 text-xs">
                <input
                  type="checkbox"
                  checked={form.confirmPriceChange}
                  onChange={(e) => setForm((f) => ({ ...f, confirmPriceChange: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-bold text-rose-800">מאשר עדכון מחיר בגיליון</span>
                  <span className="block text-muted-foreground">חובה רק אם שינית מחירון / נטו</span>
                </span>
              </label>

              <button
                type="button"
                disabled={suggesting}
                onClick={() => {
                  setSuggesting(true);
                  void (async () => {
                    try {
                      const res = await suggestPrerequisiteFromDictFn({
                        data: { sku: item.sku, name: item.name, category: item.category },
                      });
                      setSuggestions(
                        res.suggestions.map((s) => ({
                          sku: s.sku,
                          name: s.name,
                          unit: s.unit,
                          reason: s.reason,
                        })),
                      );
                      if (!res.suggestions.length) setSaveMsg(res.note);
                    } catch (e) {
                      setSaveMsg(e instanceof Error ? e.message : String(e));
                    } finally {
                      setSuggesting(false);
                    }
                  })();
                }}
                className="inline-flex w-full min-h-10 items-center justify-center gap-2 rounded-xl border border-[#1769AA]/40 bg-[#1769AA]/10 px-3 text-xs font-bold text-[#102A43] disabled:opacity-60"
              >
                {suggesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                הצע מוצר חובה-לפני מהמילון
              </button>

              {suggestions.length > 0 && (
                <div className="space-y-1 rounded-xl border bg-background p-2">
                  <div className="text-[11px] font-bold">הצעות (יש לאמת מול יצרן)</div>
                  {suggestions.map((s) => (
                    <button
                      key={s.sku}
                      type="button"
                      className="flex w-full flex-col rounded-lg border px-2 py-1.5 text-right text-xs hover:bg-muted"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          prerequisiteSkus: f.prerequisiteSkus
                            ? `${f.prerequisiteSkus}, ${s.sku}`
                            : s.sku,
                        }))
                      }
                    >
                      <span className="font-bold">{s.sku} · {s.name}</span>
                      <span className="text-muted-foreground">{s.reason}</span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={() => void onSave()}
                className="inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-xl bg-[#102A43] px-3 text-sm font-bold text-white disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                שמור לגיליון
              </button>
              {saveMsg && (
                <p className={cn("text-xs font-semibold", saveMsg.includes("נשמר") ? "text-emerald-700" : "text-rose-700")}>
                  {saveMsg}
                </p>
              )}
            </section>
          )}

          <section className="space-y-2 rounded-2xl border p-3">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Sparkles className="h-4 w-4 text-primary" />
              ידע טכני מאומת / מועשר
            </div>
            {loading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> מעשיר ידע מהגיליון ומקורות…
              </div>
            )}
            {err && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {err}
              </div>
            )}
            {knowledge && (
              <div className="space-y-3 text-sm">
                {knowledge.summary && <p className="leading-relaxed font-medium">{knowledge.summary}</p>}
                <KnowledgeBlock title="שימושים" items={knowledge.uses} icon={<Package className="h-3.5 w-3.5" />} />
                <KnowledgeBlock title="טיפול באתר" items={knowledge.handling} icon={<Truck className="h-3.5 w-3.5" />} />
                <KnowledgeBlock title="טיפים לנציג" items={knowledge.siteTips} icon={<BookOpen className="h-3.5 w-3.5" />} />
                <KnowledgeBlock title="בטיחות" items={knowledge.safety} />
                <div className="border-t pt-2 text-[10px] text-muted-foreground">
                  מקורות: {knowledge.sources.join(" · ")}
                  {knowledge.fromAi ? " · תוכן AI — לא מחליף מפרט יצרן" : ""}
                </div>
              </div>
            )}
          </section>

          {item.keywords && (
            <div>
              <div className="mb-1 text-xs font-bold text-muted-foreground">סלנג / מילות מפתח (גיליון)</div>
              <p className="rounded-xl bg-muted/50 p-3 text-sm">{item.keywords}</p>
            </div>
          )}
          {item.techInfo && (
            <div>
              <div className="mb-1 text-xs font-bold text-muted-foreground">מידע טכני מהגיליון</div>
              <p className="whitespace-pre-wrap rounded-xl border p-3 text-sm leading-relaxed">{item.techInfo}</p>
            </div>
          )}
          {item.techUrl && (
            <a href={item.techUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary">
              <ExternalLink className="h-4 w-4" /> קישור טכני מקור
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}

function KnowledgeBlock({ title, items, icon }: { title: string; items: string[]; icon?: ReactNode }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-1 flex items-center gap-1 font-bold text-muted-foreground">{icon}{title}</div>
      <ul className="list-inside list-disc space-y-0.5 leading-relaxed">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-muted/20 p-2">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}
