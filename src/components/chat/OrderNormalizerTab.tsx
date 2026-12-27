import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  History,
  Info,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  UserPlus,
  Warehouse,
  XCircle,
} from "lucide-react";
import { getLogisticsDictFn, type LogisticsDictItem } from "@/lib/logistics-dict.functions";
import {
  normalizeOrderWithNoaFn,
  type CloseSuggestion,
  type NormalizeOrderResult,
  type TrainingRule,
} from "@/lib/order-normalizer.functions";
import {
  deleteLearnedRuleFn,
  getNormalizationMemoryFn,
  lookupCustomerInRepoFn,
  saveLearnedRulesFn,
  type CustomerLookupResult,
  type NormalizationMemoryStore,
  type SavedNormalizedOrder,
} from "@/lib/order-memory.functions";
import { NormalizedOrderInjectBar } from "./NormalizedOrderInjectBar";
import type { DeliveryNote } from "@/lib/data";
import { normalizeHebrew } from "@/lib/new-order/hebrew-normalize";
import { playDispatchChime } from "@/lib/audio-alerts";

const TRAINING_STORAGE_KEY = "noa-order-training-rules-v1";

type NormTurn = {
  id: string;
  time: string;
  message: string;
  customerOverride?: string | undefined;
  result?: NormalizeOrderResult | undefined;
  error?: string | undefined;
};

const SAMPLE_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: "שלד + משלים + לא נמצא",
    text: "אהלן ראמי תביא למחר בבוקר 30 שקי מלט שחור, 6 בלות חול, 200 בלוק 20, חבילת נייר טואלט ו-2 קפה שחור, ועוד 4 גלילי יריעה מיוחדת כחולה X9",
  },
  {
    label: "גמר + סתירת מידות",
    text: "שלום צריך 25 לוחות גבס רגיל, 40 ניצב 50, 30 מסלול 70, 4 דליים דבק קרמיקה ו-2 סוכר",
  },
  {
    label: "הזמנת סלנג חופשית",
    text: "5 בלות סומסום, 15 שק טיט, 2 קלקר 3 ס״מ ומוצר סבן פלוס 999",
  },
];

function loadTrainingRules(): TrainingRule[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(TRAINING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTrainingRules(rules: TrainingRule[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(TRAINING_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore quota errors
  }
}

export function OrderNormalizerTab({
  notes,
  initialCustomerNo,
  isSoundEnabled,
}: {
  notes: DeliveryNote[];
  initialCustomerNo?: string;
  isSoundEnabled: boolean;
}) {
  const [input, setInput] = useState("");
  const [customerOverride, setCustomerOverride] = useState(initialCustomerNo || "");
  const [isRunning, setIsRunning] = useState(false);
  const [turns, setTurns] = useState<NormTurn[]>([]);
  const [rules, setRules] = useState<TrainingRule[]>([]);
  const [orderHistory, setOrderHistory] = useState<SavedNormalizedOrder[]>([]);
  const [showRules, setShowRules] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [ruleModalSlang, setRuleModalSlang] = useState<string | null>(null);
  const [ruleSearch, setRuleSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [draftCustName, setDraftCustName] = useState("");
  const [draftCustNo, setDraftCustNo] = useState(initialCustomerNo || "");
  const [draftAddress, setDraftAddress] = useState("");
  const [draftPhone, setDraftPhone] = useState("");
  const [draftLookup, setDraftLookup] = useState<CustomerLookupResult | null>(null);
  const [draftLookupBusy, setDraftLookupBusy] = useState(false);
  const [draftLookupError, setDraftLookupError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const syncRulesFromStore = useCallback((store: NormalizationMemoryStore) => {
    const mapped: TrainingRule[] = store.rules.map((r) => ({
      id: r.id,
      slang: r.slang,
      sku: r.sku,
      note: r.note || r.officialName,
    }));
    setRules(mapped);
    saveTrainingRules(mapped);
    setOrderHistory(store.history || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const localInitial = loadTrainingRules();
    const timer = setTimeout(() => {
      if (!cancelled) setRules(localInitial);
    }, 0);
    getNormalizationMemoryFn()
      .then((store) => {
        if (cancelled) return;
        if (store.rules.length > 0 || store.history.length > 0) {
          syncRulesFromStore(store);
        } else if (localInitial.length > 0) {
          // העלאת כללים קיימים מהדפדפן לזיכרון השרת בפעם הראשונה
          saveLearnedRulesFn({
            data: {
              rules: localInitial.map((r) => ({
                slang: r.slang,
                sku: r.sku,
                officialName: r.note || r.sku,
                note: r.note,
              })),
            },
          })
            .then((res) => {
              if (!cancelled) syncRulesFromStore(res.store);
            })
            .catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [syncRulesFromStore]);

  useEffect(() => {
    if (initialCustomerNo) setCustomerOverride(initialCustomerNo);
  }, [initialCustomerNo]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, isRunning]);

  const { data: dictPayload, isFetching: isFetchingDict } = useQuery({
    queryKey: ["noa-norm-logistics-dict"],
    queryFn: () => getLogisticsDictFn(),
    staleTime: 120_000,
    retry: 1,
  });
  const dictItems = useMemo(() => dictPayload?.items ?? [], [dictPayload]);

  const uniqueCustomers = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notes) {
      const no = String(n.customerNo || "").trim();
      const name = String(n.customer || "").trim();
      if (no && !map.has(no)) map.set(no, name || no);
    }
    return [...map.entries()]
      .map(([no, name]) => ({ no, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "he"))
      .slice(0, 120);
  }, [notes]);

  const filteredDictForRule = useMemo(() => {
    const q = normalizeHebrew(ruleSearch);
    if (!q) return dictItems.slice(0, 12);
    return dictItems
      .filter((it) => {
        const hay = normalizeHebrew(`${it.sku} ${it.name} ${it.keywords} ${it.category}`);
        return q.split(/\s+/).every((tok) => hay.includes(tok));
      })
      .slice(0, 12);
  }, [dictItems, ruleSearch]);

  const now = () =>
    new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });

  const runNormalize = useCallback(
    async (textOverride?: string, rulesOverride?: TrainingRule[]) => {
      const message = (textOverride ?? input).trim();
      if (!message || isRunning) return;

      const activeRules = rulesOverride ?? rules;
      const turnId = `norm-${Date.now()}`;
      const trimmedCust = (
        draftCustNo.trim() ||
        draftCustName.trim() ||
        customerOverride.trim()
      ).trim();
      const isNo = /^\d{3,10}$/.test(trimmedCust);

      setTurns((prev) => [
        ...prev,
        {
          id: turnId,
          time: now(),
          message,
          customerOverride: trimmedCust || undefined,
        },
      ]);
      if (!textOverride) setInput("");
      setIsRunning(true);
      if (isSoundEnabled) void playDispatchChime(0.3);

      try {
        const result = await normalizeOrderWithNoaFn({
          data: {
            message,
            ...(isNo ? { customerNo: trimmedCust } : {}),
            ...(trimmedCust && !isNo ? { customerQuery: trimmedCust } : {}),
            trainingRules: activeRules,
            useAi: true,
          },
        });
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, result } : t)),
        );
      } catch (err) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, error: err instanceof Error ? err.message : String(err) }
              : t,
          ),
        );
      } finally {
        setIsRunning(false);
      }
    },
    [input, isRunning, rules, customerOverride, draftCustNo, draftCustName, isSoundEnabled],
  );

  const runDraftLookup = async () => {
    if (draftLookupBusy || (!draftCustName.trim() && !draftCustNo.trim())) return;
    setDraftLookupBusy(true);
    setDraftLookupError(null);
    try {
      const res = await lookupCustomerInRepoFn({
        data: { customerName: draftCustName.trim(), customerNo: draftCustNo.trim() },
      });
      setDraftLookup(res);
      if (res.status === "matched" && res.matched) {
        setDraftCustNo(res.matched.customerNo);
        setDraftCustName(res.matched.name);
        setCustomerOverride(res.matched.customerNo || res.matched.name);
        if (res.matched.address) setDraftAddress(res.matched.address);
        if (res.matched.phone) setDraftPhone(res.matched.phone);
      }
    } catch (err) {
      setDraftLookupError(err instanceof Error ? err.message : String(err));
    } finally {
      setDraftLookupBusy(false);
    }
  };

  const addTrainingRule = (slang: string, item: LogisticsDictItem | "NOT_FOUND") => {
    const cleanSlang = slang.trim();
    if (!cleanSlang) return;
    const newRule: TrainingRule =
      item === "NOT_FOUND"
        ? { id: `tr-${Date.now()}`, slang: cleanSlang, sku: "NOT_FOUND", note: "לא קיים במילון" }
        : { id: `tr-${Date.now()}`, slang: cleanSlang, sku: item.sku, note: item.name };

    const next = [
      newRule,
      ...rules.filter((r) => normalizeHebrew(r.slang) !== normalizeHebrew(cleanSlang)),
    ];
    setRules(next);
    saveTrainingRules(next);
    setRuleModalSlang(null);
    setRuleSearch("");

    void saveLearnedRulesFn({
      data: {
        rules: [
          item === "NOT_FOUND"
            ? { slang: cleanSlang, sku: "NOT_FOUND", officialName: "לא נמצא", note: "לא קיים במילון" }
            : {
                slang: cleanSlang,
                sku: item.sku,
                officialName: item.name,
                unit: item.unit,
                category: item.category,
                note: item.name,
              },
        ],
      },
    })
      .then((res) => syncRulesFromStore(res.store))
      .catch(() => undefined);
  };

  const approveCloseSuggestion = (
    slang: string,
    suggestion: CloseSuggestion,
    sourceMessage: string,
  ) => {
    const cleanSlang = slang.trim();
    if (!cleanSlang) return;
    const newRule: TrainingRule = {
      id: `tr-${Date.now()}`,
      slang: cleanSlang,
      sku: suggestion.sku,
      note: `${suggestion.officialName} (אושר מהצעה קרובה)`,
    };
    const next = [
      newRule,
      ...rules.filter((r) => normalizeHebrew(r.slang) !== normalizeHebrew(cleanSlang)),
    ];
    setRules(next);
    saveTrainingRules(next);
    void saveLearnedRulesFn({
      data: {
        rules: [
          {
            slang: cleanSlang,
            sku: suggestion.sku,
            officialName: suggestion.officialName,
            unit: suggestion.unit,
            category: suggestion.category,
            note: `${suggestion.officialName} (אושר מהצעה קרובה)`,
          },
        ],
      },
    })
      .then((res) => syncRulesFromStore(res.store))
      .catch(() => undefined);
    void runNormalize(sourceMessage, next);
  };

  const removeRule = (id: string) => {
    const next = rules.filter((r) => r.id !== id);
    setRules(next);
    saveTrainingRules(next);
    void deleteLearnedRuleFn({ data: { id } })
      .then((store) => syncRulesFromStore(store))
      .catch(() => undefined);
  };

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* סרגל חיבורים + פרופיל לקוח + כללי אימון */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0c1722]/80 px-3 py-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300">
            <BookOpen className="h-3.5 w-3.5" />
            מילון_לוגיסט מלא:{" "}
            {isFetchingDict && !dictItems.length
              ? "טוען…"
              : `${dictItems.length} מק״טים · ${dictPayload?.categories?.length ?? 0} קטגוריות`}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
            <Package className="h-3.5 w-3.5 text-sky-400" />
            היסטוריית גיליון: {notes.length} תעודות
          </span>
          <button
            type="button"
            onClick={() => {
              setShowRules((v) => !v);
              setShowHistory(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-400/20"
          >
            <Sparkles className="h-3.5 w-3.5" />
            זיכרון נרמול ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setShowHistory((v) => !v);
              setShowRules(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-400/10 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-400/20"
          >
            <History className="h-3.5 w-3.5" />
            היסטוריית הזמנות ({orderHistory.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            list="noa-norm-customers"
            value={customerOverride}
            onChange={(e) => setCustomerOverride(e.target.value)}
            placeholder="לקוח: זיהוי אוטומטי או מס׳/שם…"
            className="h-8 w-52 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/50"
          />
          <datalist id="noa-norm-customers">
            {uniqueCustomers.map((c) => (
              <option key={c.no} value={c.no}>
                {c.name} (#{c.no})
              </option>
            ))}
          </datalist>
          {customerOverride ? (
            <button
              type="button"
              onClick={() => setCustomerOverride("")}
              className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10"
            >
              נקה
            </button>
          ) : null}
        </div>
      </div>

      {/* סרגל זיהוי לקוח במאגר — גלוי תמיד לפני ואחרי נרמול הזמנה */}
      <div className="space-y-2 border-b border-emerald-400/20 bg-[#08121c] px-3 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            {draftLookup?.status === "matched" && draftLookup.matched ? (
              <UserCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <UserPlus className="h-4 w-4 text-amber-300" />
            )}
            <span>זיהוי לקוח במאגר (לקוח קיים או חדש)</span>
          </div>

          {draftLookup ? (
            draftLookup.status === "matched" && draftLookup.matched ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                מזוהה במאגר: {draftLookup.matched.name} (#{draftLookup.matched.customerNo})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                לא מזוהה במאגר — ייווצר לקוח חדש (500500)
              </span>
            )
          ) : (
            <span className="text-[11px] text-slate-400">
              הזינו שם או מספר לקוח ולחצו «זהה במאגר»
            </span>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-12">
          <input
            value={draftCustName}
            onChange={(e) => {
              setDraftCustName(e.target.value);
              if (draftLookup?.status === "matched") setDraftLookup(null);
            }}
            placeholder="שם לקוח…"
            aria-label="שם לקוח לזיהוי"
            className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60 lg:col-span-3"
          />
          <input
            list="noa-norm-customers"
            value={draftCustNo}
            onChange={(e) => {
              const val = e.target.value;
              setDraftCustNo(val);
              setCustomerOverride(val);
              if (draftLookup?.status === "matched") setDraftLookup(null);
            }}
            placeholder="מספר לקוח…"
            aria-label="מספר לקוח לזיהוי"
            className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60 lg:col-span-2"
          />
          <input
            value={draftAddress}
            onChange={(e) => setDraftAddress(e.target.value)}
            placeholder="כתובת אתר…"
            aria-label="כתובת אתר לזיהוי"
            className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60 lg:col-span-3"
          />
          <input
            value={draftPhone}
            onChange={(e) => setDraftPhone(e.target.value)}
            placeholder="טלפון איש קשר…"
            aria-label="טלפון איש קשר לזיהוי"
            className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60 lg:col-span-2"
          />
          <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-2">
            <button
              type="button"
              onClick={() => void runDraftLookup()}
              disabled={draftLookupBusy || (!draftCustName.trim() && !draftCustNo.trim())}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-45"
            >
              {draftLookupBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              זהה במאגר
            </button>
            {(draftCustName || draftCustNo || draftAddress || draftPhone || draftLookup) ? (
              <button
                type="button"
                onClick={() => {
                  setDraftCustName("");
                  setDraftCustNo("");
                  setDraftAddress("");
                  setDraftPhone("");
                  setDraftLookup(null);
                  setDraftLookupError(null);
                  setCustomerOverride("");
                }}
                className="h-9 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
              >
                נקה
              </button>
            ) : null}
          </div>
        </div>

        {draftLookupError ? (
          <div className="rounded-lg border border-rose-400/40 bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-200">
            {draftLookupError}
          </div>
        ) : null}

        {draftLookup && draftLookup.status === "not_found" && draftLookup.candidates.length > 0 ? (
          <div className="space-y-1 rounded-lg border border-white/10 bg-black/25 p-2">
            <div className="text-[11px] font-semibold text-slate-300">
              נמצאו לקוחות דומים במאגר — לחץ לבחירה:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {draftLookup.candidates.map((c) => (
                <button
                  key={`${c.customerNo}-${c.name}`}
                  type="button"
                  onClick={() => {
                    setDraftCustNo(c.customerNo);
                    setDraftCustName(c.name);
                    setCustomerOverride(c.customerNo || c.name);
                    if (c.address) setDraftAddress(c.address);
                    if (c.phone) setDraftPhone(c.phone);
                    setDraftLookupError(null);
                    setDraftLookup({
                      status: "matched",
                      matched: { ...c, source: "index" },
                      candidates: [],
                      queryName: c.name,
                      queryNo: c.customerNo,
                    });
                  }}
                  className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  {c.name} (#{c.customerNo})
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* מגירת זיכרון נרמול שמור מהזמנה להזמנה */}
      {showRules && (
        <div className="border-b border-amber-400/20 bg-amber-950/20 px-3 py-2.5 sm:px-5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-amber-200">
            <span>זיכרון נרמול פעיל (נשמר בשרת + דפדפן ומוזרק אוטומטית לכל הזמנה חדשה)</span>
            <button
              type="button"
              onClick={() => setShowRules(false)}
              className="text-slate-400 hover:text-white"
            >
              סגור
            </button>
          </div>
          {rules.length === 0 ? (
            <p className="text-xs text-slate-400">
              עדיין אין כללי נרמול שמורים. לחצו על «למד כלל» ליד שורה או «שמור זיכרון נרמול» אחרי הזמנה מנורמלת.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {rules.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-black/30 px-2.5 py-1 text-xs text-amber-100"
                >
                  <span>«{r.slang}»</span>
                  <span className="text-slate-400">←</span>
                  <span className="font-mono font-bold text-emerald-300">
                    {r.sku === "NOT_FOUND" ? "לא נמצא" : `${r.sku} (${r.note || ""})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeRule(r.id)}
                    className="text-rose-300 hover:text-rose-200"
                    title="מחק כלל"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* מגירת היסטוריית הזמנות מנורמלות שהוזרקו או נשמרו */}
      {showHistory && (
        <div className="max-h-56 overflow-y-auto border-b border-sky-400/20 bg-sky-950/20 px-3 py-2.5 sm:px-5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-sky-200">
            <span>היסטוריית הזמנות מנורמלות ({orderHistory.length})</span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-slate-400 hover:text-white"
            >
              סגור
            </button>
          </div>
          {orderHistory.length === 0 ? (
            <p className="text-xs text-slate-400">
              עדיין לא נשמרו או הוזרקו הזמנות מנורמלות.
            </p>
          ) : (
            <div className="space-y-1.5">
              {orderHistory.slice(0, 15).map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-white">{h.customerName}</span>
                    {h.customerNo ? (
                      <span className="mr-1.5 font-mono text-slate-400">#{h.customerNo}</span>
                    ) : null}
                    <span className="mr-2 text-[11px] text-slate-400">
                      {h.lines.filter((l) => l.status === "matched").length} פריטים · {h.rulesSavedCount} כללים נשמרו ·{" "}
                      {new Date(h.createdAt).toLocaleString("he-IL")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        "rounded px-2 py-0.5 text-[10px] font-bold " +
                        (h.status === "injected"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : h.status === "failed"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-sky-500/20 text-sky-300")
                      }
                    >
                      {h.status === "injected"
                        ? `הוזרקה #${h.injectedOrderId}`
                        : h.status === "failed"
                          ? "שמורה (כשל הזרקה)"
                          : "נשמרה"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setInput(h.rawMessage);
                        setCustomerOverride(h.customerNo || h.customerName);
                        setShowHistory(false);
                      }}
                      className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/15"
                    >
                      טען מחדש
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* תצוגת שיחה ופלט נרמול */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-5">
        {turns.length === 0 && (
          <div className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-slate-200">
            <div className="mb-2 flex items-center gap-2 font-bold text-emerald-300">
              <ClipboardCheck className="h-4 w-4" />
              מצב אימון ונרמול הזמנות — נועה AI
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              הדביקו כאן הודעת הזמנה חופשית או בסלנג קבלנים. נועה תפרק את השורות ותבצע התאמה אך ורק מול{" "}
              <span className="font-bold text-white">מילון_לוגיסט</span>, תאכוף כלל{" "}
              <span className="font-bold text-rose-300">«לא נמצא»</span> קשיח ללא ניחושים, תצליב היגיון מוצרים (כולל פריטים משלימים כמו קפה/נייר טואלט מול סתירות מידה) ותתאים את הקריאה לפרופיל הלקוח מההיסטוריה.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SAMPLE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setInput(p.text)}
                  className="rounded-xl border border-white/15 bg-black/25 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  טען דוגמה: {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <div key={turn.id} className="space-y-3">
            {/* הודעת המקור */}
            <div className="flex justify-start">
              <div className="max-w-[min(100%,42rem)] rounded-2xl bg-emerald-700/85 px-4 py-2.5 text-sm text-white shadow">
                <div className="mb-1 flex items-center gap-2 text-[10px] font-bold text-emerald-100/80">
                  <span>הודעת הזמנה לבדיקה</span>
                  {turn.customerOverride ? <span>· לקוח: {turn.customerOverride}</span> : null}
                  <span>· {turn.time}</span>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{turn.message}</div>
              </div>
            </div>

            {/* שגיאה */}
            {turn.error ? (
              <div className="flex justify-end">
                <div className="max-w-[min(100%,46rem)] rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                  שגיאת נרמול: {turn.error}
                </div>
              </div>
            ) : null}

            {/* פלט נרמול מובנה */}
            {turn.result ? (
              <div className="flex justify-end">
                <div className="w-full max-w-5xl space-y-3 rounded-2xl border border-white/15 bg-[#0c1722] p-4 shadow-lg">
                  {/* כותרת כרטיס + פעולות */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
                        {turn.result.engine === "gemini_plus_dict"
                          ? "Gemini + מילון_לוגיסט מאומת"
                          : "מילון_לוגיסט דטרמיניסטי"}
                      </span>
                      <span className="text-xs text-slate-400">
                        {turn.result.summary.matchedCount}/{turn.result.summary.totalLines} אומתו במילון ({turn.result.dictTotalItems} רשומות · {turn.result.dictCategoriesCount} קטגוריות)
                      </span>
                      {turn.result.summary.notFoundCount > 0 ? (
                        <span className="rounded-lg bg-rose-500/20 px-2 py-0.5 text-xs font-bold text-rose-300">
                          {turn.result.summary.notFoundCount} ❌ לא נמצא
                        </span>
                      ) : (
                        <span className="rounded-lg bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                          100% מאומת
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void runNormalize(turn.message)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        נרמל מחדש
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(`${turn.id}-txt`, turn.result!.formattedText)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedId === `${turn.id}-txt` ? "הועתק!" : "העתק פלט"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(`${turn.id}-json`, JSON.stringify(turn.result, null, 2))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedId === `${turn.id}-json` ? "JSON הועתק!" : "JSON"}
                      </button>
                    </div>
                  </div>

                  {/* פרופיל לקוח מזוהה */}
                  <div className="rounded-xl border border-sky-400/20 bg-sky-950/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <UserCheck className="h-4 w-4 text-sky-400" />
                        <span className="text-sm font-bold text-white">
                          {turn.result.customerProfile.customerName
                            ? `${turn.result.customerProfile.customerName}${
                                turn.result.customerProfile.customerNo
                                  ? ` (#${turn.result.customerProfile.customerNo})`
                                  : ""
                              }`
                            : "לקוח כללי (לא זוהה מספר לקוח)"}
                        </span>
                        {turn.result.customerProfile.profileTags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md border border-sky-400/30 bg-sky-400/15 px-2 py-0.5 text-[11px] font-bold text-sky-200"
                          >
                            {tag}
                          </span>
                        ))}
                        {turn.result.customerProfile.profileTags.length === 0 ? (
                          <span className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
                            {turn.result.customerProfile.primaryProfile}
                          </span>
                        ) : null}
                        {turn.result.customerProfile.depositExempt ? (
                          <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
                            פטור פקדונות
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-400">
                        {turn.result.customerProfile.historyNotesCount > 0
                          ? `${turn.result.customerProfile.historyNotesCount} תעודות עבר`
                          : "ללא היסטוריית תעודות"}
                        {turn.result.customerProfile.preferredDriver
                          ? ` · נהג מועדף: ${turn.result.customerProfile.preferredDriver}`
                          : ""}
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                      {turn.result.customerProfile.adaptationNote}
                      {turn.result.customerProfile.depositExemptReason
                        ? ` (${turn.result.customerProfile.depositExemptReason})`
                        : ""}
                    </p>
                  </div>

                  {/* טבלת שורות מנורמלות */}
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-white/5 text-[11px] text-slate-400">
                        <tr>
                          <th className="px-3 py-2 font-semibold">#</th>
                          <th className="px-3 py-2 font-semibold">טקסט מקורי</th>
                          <th className="px-3 py-2 font-semibold">כמות / יח׳</th>
                          <th className="px-3 py-2 font-semibold">התאמה במילון_לוגיסט</th>
                          <th className="px-3 py-2 font-semibold">מק״ט</th>
                          <th className="px-3 py-2 font-semibold">קטגוריה</th>
                          <th className="px-3 py-2 font-semibold">משקל</th>
                          <th className="px-3 py-2 font-semibold">פקדון</th>
                          <th className="px-3 py-2 font-semibold">מחסן / נהג</th>
                          <th className="px-3 py-2 font-semibold">אימון</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {turn.result.lines.map((line, i) => {
                          const isMissing = line.status === "not_found";
                          return (
                            <tr
                              key={`${turn.id}-l-${i}`}
                              className={isMissing ? "bg-rose-950/25" : "hover:bg-white/[0.02]"}
                            >
                              <td className="px-3 py-2 font-mono text-slate-400">{i + 1}</td>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-white">{line.originalName}</div>
                                {line.rawLine !== line.originalName ? (
                                  <div className="text-[11px] text-slate-400">
                                    מקור מלא: «{line.rawLine}»
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-200">
                                {line.quantity ?? "—"} {line.requestedUnit || (isMissing ? "" : line.dictUnit)}
                              </td>
                              <td className="px-3 py-2">
                                {isMissing ? (
                                  <div className="space-y-1.5">
                                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-bold text-rose-200">
                                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                                      לא נמצא
                                    </div>
                                    {line.closeSuggestions?.length > 0 ? (
                                      <div className="rounded-lg border border-amber-400/25 bg-amber-950/30 p-2">
                                        <div className="mb-1 text-[11px] font-bold text-amber-200">
                                          הצעות קרובות מהמילון לאישור ראמי:
                                        </div>
                                        <div className="space-y-1">
                                          {line.closeSuggestions.map((s) => (
                                            <div
                                              key={s.sku}
                                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-black/30 px-2 py-1 text-[11px]"
                                            >
                                              <div className="text-slate-200">
                                                <span className="font-mono font-bold text-amber-300">{s.sku}</span>
                                                {" · "}
                                                <span>{s.officialName}</span>
                                                {" · "}
                                                <span className="text-slate-400">יח׳ במילון: {s.unit}</span>
                                              </div>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  approveCloseSuggestion(line.originalName, s, turn.message)
                                                }
                                                className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                                              >
                                                אשר התאמה
                                              </button>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    ) : null}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 font-semibold text-emerald-200">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                    <span>{line.officialName}</span>
                                  </div>
                                )}
                                {line.note ? (
                                  <div className="mt-0.5 text-[11px] text-slate-400">{line.note}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-200">
                                {line.sku || "—"}
                              </td>
                              <td className="px-3 py-2 text-slate-300">{line.category}</td>
                              <td className="px-3 py-2 font-mono text-slate-300">
                                {line.totalWeightKg != null
                                  ? `${line.totalWeightKg} ק״ג`
                                  : line.unitWeightKg != null
                                    ? `${line.unitWeightKg} ק״ג/יח׳`
                                    : "—"}
                              </td>
                              <td className="px-3 py-2 text-slate-300">
                                {line.depositCode ? (
                                  <div>
                                    <span className="font-mono font-bold text-white">
                                      {line.depositCode} × {line.depositUnits}
                                    </span>
                                    <div className="text-[10px] text-slate-400">
                                      {line.depositRuleNote}
                                    </div>
                                  </div>
                                ) : (
                                  line.deposit
                                )}
                              </td>
                              <td className="px-3 py-2 text-slate-300">
                                <div>{line.warehouse || "—"}</div>
                                {line.driverTruck && line.driverTruck !== "—" ? (
                                  <div className="text-[10px] text-slate-400">{line.driverTruck}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRuleModalSlang(line.originalName);
                                    setRuleSearch(line.originalName);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                                >
                                  <Plus className="h-3 w-3" />
                                  למד כלל
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* הצלבת היגיון מוצרים */}
                  {turn.result.coherenceFlags.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-slate-300">
                        הצלבת היגיון מוצרים ופרופיל (דגלי בדיקה לראמי):
                      </div>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {turn.result.coherenceFlags.map((f, idx) => (
                          <div
                            key={idx}
                            className={
                              "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs " +
                              (f.severity === "check"
                                ? "border-amber-400/35 bg-amber-500/10 text-amber-100"
                                : "border-white/10 bg-white/5 text-slate-200")
                            }
                          >
                            {f.severity === "check" ? (
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                            ) : (
                              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                            )}
                            <div>
                              <div className="font-bold">{f.title}</div>
                              <div className="text-[11px] opacity-85">{f.detail}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* סיכום משקלים, פקדונות, מחסן מוצא ונהג/משאית */}
                  <div className="grid gap-2 rounded-xl bg-black/30 p-3 text-xs text-slate-300 sm:grid-cols-3">
                    <div>
                      <div className="text-[11px] text-slate-400">משקל מאומת (פריטים עם משקל במילון)</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-white">
                        {turn.result.summary.totalWeightKg} ק״ג ({turn.result.summary.totalWeightTons} טון)
                      </div>
                      {turn.result.summary.missingWeightLines > 0 ? (
                        <div className="text-[10px] text-amber-300">
                          ל-{turn.result.summary.missingWeightLines} שורות מאומתות חסר משקל במילון
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">
                        פקדונות לפי סיווג המילון{turn.result.summary.depositsEstimate.exempt ? " (פטור ללקוח)" : ""}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-200">
                        בלות 60002:{" "}
                        <strong className="text-white">{turn.result.summary.depositsEstimate.bags60002}</strong>
                        {" · "}
                        סבן 60060:{" "}
                        <strong className="text-white">{turn.result.summary.depositsEstimate.pallets60060}</strong>
                        {" · "}
                        בלוקים 60006:{" "}
                        <strong className="text-white">{turn.result.summary.depositsEstimate.blocks60006}</strong>
                        {" · "}
                        חביות 60004:{" "}
                        <strong className="text-white">{turn.result.summary.depositsEstimate.drums60004}</strong>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">מחסן מוצא · נהג ומשאית מומלצת</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-semibold text-white">
                        <span className="inline-flex items-center gap-1">
                          <Warehouse className="h-3.5 w-3.5 text-sky-400" />
                          {turn.result.summary.recommendedWarehouse}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Truck className="h-3.5 w-3.5 text-emerald-400" />
                          {turn.result.summary.recommendedDriver} ({turn.result.summary.recommendedTruck})
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">{turn.result.summary.truckReason}</div>
                    </div>
                  </div>

                  {/* זיהוי לקוח, שמירת זיכרון נרמול והזרקת הזמנה (לקוח קיים או חדש) */}
                  <NormalizedOrderInjectBar
                    rawMessage={turn.message}
                    result={turn.result}
                    initialDraft={{
                      customerName: draftCustName,
                      customerNo: draftCustNo,
                      address: draftAddress,
                      contactPhone: draftPhone,
                      lookup: draftLookup,
                    }}
                    onMemoryUpdated={(store) => syncRulesFromStore(store)}
                  />

                  {/* שאלת אישור קצרה לפני המשך טיפול */}
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-3 py-2 text-xs font-semibold text-emerald-200">
                    {turn.result.confirmationQuestion}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ))}

        {isRunning && (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              נועה מפרקת ומצליבה מול מילון_לוגיסט והיסטוריית הלקוח…
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* חלונית לימוד כלל אימון ישירות מתוך המילון */}
      {ruleModalSlang !== null && (
        <div className="border-t border-amber-400/30 bg-[#101e2d] px-3 py-3 sm:px-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-amber-200">
              לימוד כלל אימון לביטוי: «{ruleModalSlang}»
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => addTrainingRule(ruleModalSlang, "NOT_FOUND")}
                className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25"
              >
                סמן קבוע כ״לא נמצא״
              </button>
              <button
                type="button"
                onClick={() => setRuleModalSlang(null)}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300"
              >
                ביטול
              </button>
            </div>
          </div>
          <input
            value={ruleSearch}
            onChange={(e) => setRuleSearch(e.target.value)}
            placeholder="חפש מק״ט או שם רשמי במילון_לוגיסט…"
            className="mb-2 h-9 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/50"
          />
          <div className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {filteredDictForRule.map((it) => (
              <button
                key={it.sku}
                type="button"
                onClick={() => addTrainingRule(ruleModalSlang, it)}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-right text-xs text-slate-200 hover:border-emerald-400/40 hover:bg-emerald-500/10"
              >
                <span className="truncate font-semibold">{it.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-emerald-300">
                  {it.sku}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* שורת הזנה */}
      <div className="border-t border-white/10 bg-[#0c1722] px-3 py-3 sm:px-5">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SAMPLE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setInput(p.text)}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
            >
              דוגמה: {p.label}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runNormalize();
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void runNormalize();
              }
            }}
            rows={2}
            placeholder="הדביקו הודעת הזמנה חופשית או סלנג קבלנים לנרמול ואימון… (Enter לשליחה)"
            className="min-h-[44px] flex-1 resize-none rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <button
            type="submit"
            disabled={isRunning || !input.trim()}
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white disabled:opacity-40"
            title="נרמל הזמנה"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
