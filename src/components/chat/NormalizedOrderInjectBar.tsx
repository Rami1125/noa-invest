import { useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Search,
  Send,
  UserPlus,
  UserCheck,
} from "lucide-react";
import type { NormalizeOrderResult } from "@/lib/order-normalizer.functions";
import {
  lookupCustomerInRepoFn,
  saveAndInjectNormalizedOrderFn,
  type CustomerLookupResult,
  type NormalizationMemoryStore,
  type SavedNormalizedOrder,
} from "@/lib/order-memory.functions";

function isSafeHttpUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export interface CustomerDraftSeed {
  customerName: string;
  customerNo: string;
  address: string;
  contactPhone: string;
  lookup: CustomerLookupResult | null;
}

export function NormalizedOrderInjectBar({
  rawMessage,
  result,
  initialDraft,
  onMemoryUpdated,
}: {
  rawMessage: string;
  result: NormalizeOrderResult;
  initialDraft?: CustomerDraftSeed | undefined;
  onMemoryUpdated: (store: NormalizationMemoryStore, savedCount: number) => void;
}) {
  const [customerName, setCustomerName] = useState(
    initialDraft?.customerName || result.customerProfile.customerName || "",
  );
  const [customerNo, setCustomerNo] = useState(
    initialDraft?.customerNo || result.customerProfile.customerNo || "",
  );
  const [address, setAddress] = useState(
    initialDraft?.address || result.customerProfile.fixedSiteAddress || "",
  );
  const [contactPhone, setContactPhone] = useState(
    initialDraft?.contactPhone || "",
  );
  const [notes, setNotes] = useState("");

  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookup, setLookup] = useState<CustomerLookupResult | null>(() => {
    if (initialDraft?.lookup) return initialDraft.lookup;
    if (result.customerProfile.customerNo && result.customerProfile.customerName) {
      return {
        status: "matched",
        matched: {
          customerNo: result.customerProfile.customerNo,
          name: result.customerProfile.customerName,
          address: result.customerProfile.fixedSiteAddress || "",
          phone: "",
          source: "index",
        },
        candidates: [],
        queryName: result.customerProfile.customerName,
        queryNo: result.customerProfile.customerNo,
      };
    }
    return null;
  });

  const [actionBusy, setActionBusy] = useState<"save" | "inject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedOrder, setSavedOrder] = useState<SavedNormalizedOrder | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);

  const matchedLines = result.lines.filter((l) => l.status === "matched" && l.sku);
  const isMatched = lookup?.status === "matched" && Boolean(lookup.matched);

  const runLookup = async () => {
    if (lookupBusy) return;
    setActionError(null);
    setLookupBusy(true);
    try {
      const res = await lookupCustomerInRepoFn({
        data: { customerName, customerNo },
      });
      setLookup(res);
      if (res.status === "matched" && res.matched) {
        setCustomerNo(res.matched.customerNo);
        setCustomerName(res.matched.name);
        if (!address && res.matched.address) setAddress(res.matched.address);
        if (!contactPhone && res.matched.phone) setContactPhone(res.matched.phone);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setLookupBusy(false);
    }
  };

  const applyCandidate = (cand: {
    customerNo: string;
    name: string;
    address: string;
    phone: string;
  }) => {
    setCustomerNo(cand.customerNo);
    setCustomerName(cand.name);
    if (cand.address) setAddress(cand.address);
    if (cand.phone) setContactPhone(cand.phone);
    setLookup({
      status: "matched",
      matched: { ...cand, source: "index" },
      candidates: [],
      queryName: cand.name,
      queryNo: cand.customerNo,
    });
    setActionError(null);
  };

  const handlePersist = async (injectToSheet: boolean) => {
    const cleanName = customerName.trim();
    if (!cleanName) {
      setActionError("יש להזין שם לקוח לפני שמירה או הזרקת ההזמנה.");
      return;
    }
    if (injectToSheet && !address.trim()) {
      setActionError("יש להזין כתובת אתר להזרקת ההזמנה לגיליון.");
      return;
    }
    if (injectToSheet && matchedLines.length === 0) {
      setActionError("אין שורות מאומתות במילון להזרקת הזמנה.");
      return;
    }

    setActionError(null);
    setActionBusy(injectToSheet ? "inject" : "save");
    try {
      const rulesToLearn = matchedLines
        .filter((l) => l.originalName.trim() && l.sku && l.originalName.trim() !== l.sku)
        .map((l) => ({
          slang: l.originalName.trim(),
          sku: l.sku!,
          officialName: l.officialName,
          unit: l.dictUnit,
          category: l.category,
          note: `${l.officialName} (נלמד מהזמנה מנורמלת)`,
        }));

      const res = await saveAndInjectNormalizedOrderFn({
        data: {
          rawMessage,
          customerNo: customerNo.trim(),
          customerName: cleanName,
          isNewCustomer: !isMatched,
          address: address.trim(),
          contactPhone: contactPhone.trim(),
          contactName: cleanName,
          warehouse: result.summary.recommendedWarehouse,
          driver: result.summary.recommendedDriver,
          notes: notes.trim(),
          totalWeightKg: result.summary.totalWeightKg,
          totalWeightTons: result.summary.totalWeightTons,
          deposit60002: result.summary.depositsEstimate.bags60002,
          deposit60060: result.summary.depositsEstimate.pallets60060,
          deposit60006: result.summary.depositsEstimate.blocks60006,
          deposit60004: result.summary.depositsEstimate.drums60004,
          lines: result.lines.map((l) => ({
            originalName: l.originalName,
            sku: l.sku,
            officialName: l.officialName,
            quantity: l.quantity,
            unit: l.status === "matched" ? l.dictUnit : l.requestedUnit,
            status: l.status,
            depositCode: l.depositCode,
            depositUnits: l.depositUnits,
            weightKg: l.totalWeightKg,
          })),
          rulesToLearn,
          injectToSheet,
        },
      });

      setSavedOrder(res.order);
      onMemoryUpdated(res.store, res.rulesSavedCount);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(null);
    }
  };

  const copyWhatsapp = () => {
    if (!savedOrder?.whatsappMessage) return;
    void navigator.clipboard.writeText(savedOrder.whatsappMessage);
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 1600);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-400/25 bg-[#09131d] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          {isMatched ? (
            <UserCheck className="h-4 w-4 text-emerald-400" />
          ) : (
            <UserPlus className="h-4 w-4 text-amber-300" />
          )}
          <span>זיהוי לקוח, שמירת זיכרון נרמול והזרקת הזמנה</span>
        </div>

        {lookup ? (
          isMatched ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              מזוהה במאגר: {lookup.matched?.name} (#{lookup.matched?.customerNo})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" />
              לא מזוהה במאגר — יצירת לקוח חדש
            </span>
          )
        ) : (
          <span className="text-[11px] text-slate-400">
            הזינו שם או מספר לקוח ולחצו «זהה במאגר»
          </span>
        )}
      </div>

      {/* שדות כתיבה ללקוח, כתובת וטלפון */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input
          value={customerName}
          onChange={(e) => {
            setCustomerName(e.target.value);
            if (lookup?.status === "matched") setLookup(null);
          }}
          placeholder="שם לקוח…"
          aria-label="שם לקוח"
          className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60"
        />
        <input
          value={customerNo}
          onChange={(e) => {
            setCustomerNo(e.target.value);
            if (lookup?.status === "matched") setLookup(null);
          }}
          placeholder="מספר לקוח (אופציונלי לחדש)…"
          aria-label="מספר לקוח"
          className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60"
        />
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="כתובת אתר להזרקה…"
          aria-label="כתובת אתר"
          className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60"
        />
        <input
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          placeholder="טלפון איש קשר (אופציונלי)…"
          aria-label="טלפון איש קשר"
          className="h-9 rounded-lg border border-white/15 bg-black/35 px-2.5 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/60"
        />
      </div>

      {/* הצעות לקוחות קרובים מהמאגר */}
      {lookup && lookup.status === "not_found" && lookup.candidates.length > 0 && (
        <div className="space-y-1 rounded-lg border border-white/10 bg-black/25 p-2">
          <div className="text-[11px] font-semibold text-slate-300">
            נמצאו לקוחות דומים במאגר — לחץ לבחירה:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {lookup.candidates.map((c) => (
              <button
                key={`${c.customerNo}-${c.name}`}
                type="button"
                onClick={() => applyCandidate(c)}
                className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20"
              >
                {c.name} (#{c.customerNo})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* הערה קצרה + כפתורי פעולה */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="הערת הזמנה / מנוף (אופציונלי)…"
          aria-label="הערת הזמנה"
          className="h-9 min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-400/50"
        />

        <button
          type="button"
          onClick={() => void runLookup()}
          disabled={lookupBusy || (!customerName.trim() && !customerNo.trim())}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-45"
        >
          {lookupBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          זהה במאגר
        </button>

        <button
          type="button"
          onClick={() => void handlePersist(false)}
          disabled={actionBusy !== null || !customerName.trim()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-45"
        >
          {actionBusy === "save" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <BookmarkCheck className="h-3.5 w-3.5" />
          )}
          שמור זיכרון נרמול
        </button>

        <button
          type="button"
          onClick={() => void handlePersist(true)}
          disabled={actionBusy !== null || !customerName.trim() || matchedLines.length === 0}
          className={
            "inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold text-white disabled:opacity-45 " +
            (isMatched
              ? "bg-emerald-600 hover:bg-emerald-500"
              : "bg-amber-600 hover:bg-amber-500")
          }
        >
          {actionBusy === "inject" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : isMatched ? (
            <Send className="h-3.5 w-3.5" />
          ) : (
            <UserPlus className="h-3.5 w-3.5" />
          )}
          {isMatched
            ? `הזרק הזמנה ללקוח קיים (#${customerNo || lookup?.matched?.customerNo})`
            : "צור לקוח חדש והזרק הזמנה"}
        </button>
      </div>

      {actionError && (
        <div className="rounded-lg border border-rose-400/40 bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-200">
          {actionError}
        </div>
      )}

      {savedOrder && (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs " +
            (savedOrder.status === "injected"
              ? "border-emerald-400/40 bg-emerald-950/35 text-emerald-100"
              : savedOrder.status === "failed"
                ? "border-amber-400/40 bg-amber-950/35 text-amber-100"
                : "border-sky-400/40 bg-sky-950/35 text-sky-100")
          }
        >
          <div className="space-y-0.5">
            {savedOrder.status === "injected" ? (
              <div className="font-bold">
                הוזרקה הזמנה #{savedOrder.injectedOrderId} ללקוח {savedOrder.customerName} (#
                {savedOrder.customerNo})
                {savedOrder.isNewCustomer ? " · סומן כלקוח חדש (ממתין לקומקס)" : ""}
              </div>
            ) : savedOrder.status === "failed" ? (
              <div className="font-bold">
                הזיכרון נשמר, אך ההזרקה ל־Apps Script נכשלה: {savedOrder.injectError}
              </div>
            ) : (
              <div className="font-bold">
                הזמנה וזיכרון נרמול נשמרו ללקוח {savedOrder.customerName}
                {savedOrder.customerNo ? ` (#${savedOrder.customerNo})` : ""}
              </div>
            )}
            <div className="text-[11px] opacity-90">
              נשמרו/עודכנו <strong>{savedOrder.rulesSavedCount}</strong> כללי נרמול שישמשו אוטומטית בהזמנות הבאות.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {savedOrder.whatsappMessage && (
              <button
                type="button"
                onClick={copyWhatsapp}
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/30 px-2.5 py-1 text-[11px] font-bold hover:bg-black/50"
              >
                <Copy className="h-3 w-3" />
                {copiedWa ? "הועתק!" : "העתק WhatsApp"}
              </button>
            )}
            {isSafeHttpUrl(savedOrder.driveFolderUrl) && (
              <a
                href={savedOrder.driveFolderUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/30 px-2.5 py-1 text-[11px] font-bold hover:bg-black/50"
              >
                <ExternalLink className="h-3 w-3" />
                תיקיית Drive
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
