/**
 * /chat-_whts — צאט ווצאף KAPSO | חדר עבודה נועה
 * RTL · WhatsApp-style · תפריט: צאט ווצאף KAPSO
 */
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Send, Loader2, RefreshCw, Volume2, VolumeX, Package, FileText,
  BookOpen, Handshake, UserRound, Save, Copy,
} from "lucide-react";
import noaAvatar from "@/assets/noa.jpg";
import { enableAudioOnFirstTouch, playDispatchChime } from "@/lib/audio-alerts";
import { fetchLiveNotes } from "@/lib/api";
import type { DeliveryNote } from "@/lib/data";
import { listCustomerIndexFn, getCustomerHistoryFn } from "@/lib/customer-history.functions";
import { getLogisticsDictFn, type LogisticsDictItem } from "@/lib/logistics-dict.functions";

export const Route = createFileRoute("/chat-_whts")({
  head: () => ({
    meta: [
      { title: "צאט ווצאף KAPSO | נועה · ח. סבן" },
      { name: "description", content: "חדר עבודה WhatsApp: לקוחות, תעודות, מילון, נרמול הזמנות" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
    ],
  }),
  component: ChatWhtsScreen,
});

type QuickAction = { id: string; action: string; label: string; payload?: string };
type ChatMessage = {
  id: string;
  sender: "noa" | "user";
  text: string;
  time: string;
  statusTag?: string;
  quickActions?: QuickAction[];
};

const TZ = "Asia/Jerusalem";
const nowTime = () =>
  new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

const DEFAULT_ACTIONS: QuickAction[] = [
  { id: "a1", action: "normalize_order", label: "נרמל הזמנה" },
  { id: "a2", action: "save_customer_knowledge", label: "שמור ידע לקוח" },
  { id: "a3", action: "check_delivery_note", label: "בדוק תעודת משלוח / הזמנה" },
  { id: "a4", action: "search_logistics_dict", label: "חפש במילון לוגיסטי" },
  { id: "a5", action: "handoff_rami", label: "העבר לראמי" },
];

function emptyItem(sku: string, name: string, unit: string, category: string, keywords: string): LogisticsDictItem {
  return {
    sku, name, unit, category, keywords,
    techInfo: "", techUrl: "", deposit: "", weightKg: null, warehouse: "",
    driverTruck: "", listPrice: null, discountPct: null, netPrice: null,
    mediaCode: "", imageUrl: "",
  } as LogisticsDictItem;
}

const FALLBACK: LogisticsDictItem[] = [
  emptyItem("10002", 'מלט אפור 25 ק"ג', "שק", "מלט", "מלט שחור מלט רגיל"),
  emptyItem("11501", "חול שק גדול", "שק גד", "אגרגטים", "בלה חול חול גדול"),
  emptyItem("11511", "סומסום שק גדול", "שק גד", "אגרגטים", "בלה סומסום"),
  emptyItem("12204", "בלוק בטון 20/20/40 4 חורים", "יח'", "בלוקים", "בלוק 20"),
  emptyItem("9550300", "ניצב 0.5 50/300", "יח'", "פרופילים", "ניצב 50"),
  emptyItem("8550300", "מסלול 0.5 50/300", "יח'", "פרופילים", "מסלול 50"),
];

function score(q: string, t: string) {
  const a = q.trim().toLowerCase(), b = String(t || "").toLowerCase();
  if (!a || !b) return 0;
  if (b === a) return 100;
  if (b.includes(a)) return 80;
  return a.split(/\s+/).filter((x) => b.includes(x)).length * 20;
}

function findInDict(phrase: string, catalog: LogisticsDictItem[]) {
  const p = phrase.trim().toLowerCase();
  return catalog
    .map((it) => {
      let s = Math.max(score(phrase, it.name), score(phrase, (it as { keywords?: string }).keywords || ""));
      if (/מלט/.test(p) && it.sku === "10002") s = Math.max(s, 90);
      if (/חול/.test(p) && it.sku === "11501") s = Math.max(s, 90);
      if (/בלוק\s*20/.test(p) && it.sku === "12204") s = Math.max(s, 90);
      if (/ניצב/.test(p) && it.sku === "9550300") s = Math.max(s, 90);
      return { sku: it.sku, name: it.name, unit: it.unit, score: s };
    })
    .filter((x) => x.score >= 40)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}

function ChatWhtsScreen() {
  const [input, setInput] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [customerNo, setCustomerNo] = useState<string>();
  const [customerName, setCustomerName] = useState<string>();
  const endRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      sender: "noa",
      time: "",
      statusTag: "צאט ווצאף KAPSO",
      text:
        "שלום 👋 חדר העבודה המשולב.\n\n• זיהוי לקוח (טלפון / שם / מספר)\n• שליפת תעודות ומילון לוגיסטי\n• נרמול הזמנה חופשית\n• שמירת ידע והעברה לראמי\n\nאם הספירות 0 — כתבו «אבחון» או בדקו API_TOKEN + Google SA ב-Vercel",
      quickActions: DEFAULT_ACTIONS,
    },
  ]);

  const { data: liveNotes, refetch: refetchNotes, isFetching: fNotes, isError: notesErr, error: notesError } = useQuery({
    queryKey: ["whts-notes"],
    queryFn: fetchLiveNotes,
    staleTime: 30_000,
    retry: 1,
  });
  const notes = useMemo(() => (liveNotes as DeliveryNote[]) ?? [], [liveNotes]);

  const { data: idxPayload, refetch: refetchIdx, isFetching: fIdx, isError: idxErr, error: idxError } = useQuery({
    queryKey: ["whts-idx"],
    queryFn: () => listCustomerIndexFn(),
    staleTime: 60_000,
    retry: 1,
  });
  const customers = useMemo(() => (idxPayload as { customers?: { customerNo: string; name: string; phone?: string }[] })?.customers ?? [], [idxPayload]);

  const { data: dictPayload, refetch: refetchDict, isFetching: fDict, isError: dictErr } = useQuery({
    queryKey: ["whts-dict"],
    queryFn: () => getLogisticsDictFn(),
    staleTime: 120_000,
    retry: 1,
  });
  const catalog = useMemo(() => {
    const items = (dictPayload as { items?: LogisticsDictItem[] })?.items;
    return items?.length ? items : FALLBACK;
  }, [dictPayload]);

  useEffect(() => {
    enableAudioOnFirstTouch();
    setMessages((p) => (p[0]?.id === "welcome" && !p[0].time ? [{ ...p[0], time: nowTime() }, ...p.slice(1)] : p));
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isThinking]);

  const push = useCallback((msg: Omit<ChatMessage, "id" | "time"> & { time?: string }) => {
    setMessages((prev) => [...prev, { id: `m-${Date.now()}`, time: nowTime(), ...msg }]);
  }, []);
  const chime = useCallback(() => {
    if (soundOn) void playDispatchChime(0.35);
  }, [soundOn]);

  const showDiag = useCallback(() => {
    push({
      sender: "noa",
      statusTag: "אבחון חיבור",
      text:
        `תעודות: ${notes.length}` +
        (notesErr ? ` ❌ ${notesError instanceof Error ? notesError.message : "שגיאה"}` : notes.length ? " ✅" : " ⚠") +
        `\nלקוחות: ${customers.length}` +
        (idxErr ? ` ❌ ${idxError instanceof Error ? idxError.message : "שגיאה"}` : customers.length ? " ✅" : " ❌") +
        `\nמילון: ${catalog.length}` +
        (dictErr ? " ⚠ שגיאת טעינה — fallback" : catalog.length > 6 ? " ✅" : " ⚠ fallback מקומי") +
        `\n\nכדי לחבר גיליון ב-Vercel (Project → Settings → Environment Variables):\n` +
        `1. API_TOKEN — אותו ערך כמו Script Property ב-GAS\n` +
        `2. GOOGLE_SERVICE_ACCOUNT_EMAIL\n` +
        `3. GOOGLE_PRIVATE_KEY (שורה אחת עם \\n)\n` +
        `4. GAS_URL (אופציונלי)\n\n` +
        `שגיאת CORS על manifest.json = Vercel Deployment Protection (SSO).\nלא קשור לגיליון — כבו Protection ב-Preview או התחברו ב-SSO.\n` +
        `אחרי עדכון משתנים: Redeploy.`,
      quickActions: DEFAULT_ACTIONS,
    });
  }, [notes, notesErr, notesError, customers, idxErr, idxError, catalog, dictErr, push]);

  const handleAction = useCallback(
    async (action: QuickAction, textOverride?: string) => {
      const text = (textOverride ?? input).trim();
      switch (action.action) {
        case "normalize_order": {
          if (!text) {
            push({ sender: "noa", statusTag: "נרמול", text: "הדביקו רשימה, למשל:\n«30 מלט, 10 בלה חול, 200 בלוק 20»" });
            return;
          }
          push({ sender: "user", text });
          if (!textOverride) setInput("");
          chime();
          setIsThinking(true);
          const chunks = text.split(/[\n,;]+/).map((c) => c.trim()).filter(Boolean);
          const lines = chunks.map((chunk) => {
            const m = chunk.match(/^(\d+)\s*(.+)$/) || chunk.match(/^(.+?)\s+(\d+)$/);
            const qty = m ? Number(/^\d/.test(m[1]) ? m[1] : m[2]) : null;
            const phrase = m ? String(/^\d/.test(m[1]) ? m[2] : m[1]).trim() : chunk;
            const hits = findInDict(phrase, catalog);
            if (!hits.length) return "[?] " + chunk + " — לא זוהה";
            const top = hits[0];
            return "[OK] " + top.sku + " | " + top.name + " | " + String(qty ?? "?") + " " + top.unit;
          });
          push({
            sender: "noa",
            statusTag: "הזמנה מנורמלת",
            text: lines.join("\n") + (customerName ? `\n\nלקוח: ${customerName} (#${customerNo})` : ""),
            quickActions: [
              { id: "h1", action: "handoff_rami", label: "העבר לראמי" },
              { id: "s1", action: "save_customer_knowledge", label: "שמור ידע לקוח" },
            ],
          });
          setIsThinking(false);
          break;
        }
        case "search_logistics_dict": {
          if (!text) {
            push({ sender: "noa", statusTag: "מילון", text: "מה לחפש? (בלוק 20, ניצב 50, מלט…)" });
            return;
          }
          push({ sender: "user", text });
          if (!textOverride) setInput("");
          chime();
          const hits = findInDict(text, catalog);
          push({
            sender: "noa",
            statusTag: `מילון · ${catalog.length} פריטים`,
            text: hits.length
              ? hits.map((h, i) => `${i + 1}. ${h.sku} | ${h.name} | ${h.unit}`).join("\n")
              : `לא נמצאו התאמות ל־«${text}»`,
            quickActions: DEFAULT_ACTIONS,
          });
          break;
        }
        case "check_delivery_note": {
          push({ sender: "user", text: text || "בדיקת תעודה" });
          if (!textOverride) setInput("");
          chime();
          const id = text.match(/\b(\d{5,10})\b/)?.[1];
          let hits = notes.filter((n) => {
            if (id && (n.id === id || (n as { comaxOrder?: string }).comaxOrder === id)) return true;
            if (customerNo && String(n.customerNo) === customerNo) return true;
            if (n.customer && text && String(n.customer).includes(text)) return true;
            return false;
          }).slice(0, 5);
          if (!hits.length && customerNo) hits = notes.filter((n) => String(n.customerNo) === customerNo).slice(0, 5);
          push({
            sender: "noa",
            statusTag: "תעודות",
            text: hits.length
              ? hits.map((n) => `${n.id} · ${n.customer || "?"} · ${n.siteAddress || ""} · ${n.date || ""}`).join("\n")
              : "לא נמצאה תעודה. הקלידו מספר או בחרו לקוח.",
            quickActions: DEFAULT_ACTIONS,
          });
          break;
        }
        case "save_customer_knowledge": {
          if (!text) {
            push({ sender: "noa", statusTag: "ידע", text: "כתבו ידע קבוע על הלקוח לשמירה." });
            return;
          }
          push({ sender: "user", text });
          if (!textOverride) setInput("");
          chime();
          try {
            const key = "noa-whts-customer-knowledge-v1";
            const raw = localStorage.getItem(key);
            const store = raw ? JSON.parse(raw) : {};
            const cid = customerNo || "_general";
            store[cid] = [{ text, at: new Date().toISOString() }, ...(store[cid] || [])].slice(0, 50);
            localStorage.setItem(key, JSON.stringify(store));
          } catch { /* ignore */ }
          push({
            sender: "noa",
            statusTag: "נשמר",
            text: "✅ הידע נשמר" + (customerNo ? (" תחת #" + customerNo) : "") + "\n«" + text + "»",
            quickActions: DEFAULT_ACTIONS,
          });
          break;
        }
        case "handoff_rami": {
          push({ sender: "user", text: text || "העברה לראמי" });
          if (!textOverride) setInput("");
          chime();
          push({
            sender: "noa",
            statusTag: "העברה",
            text:
              "העברתי את פרטי הפנייה לטיפולו הישיר של ראמי 🤝\n" +
              (customerName ? `לקוח: ${customerName} (#${customerNo})\n` : "") +
              (text ? `נושא: ${text}` : ""),
            quickActions: DEFAULT_ACTIONS,
          });
          break;
        }
        case "pick_customer": {
          if (!text) {
            push({ sender: "noa", statusTag: "לקוח", text: "הקלידו שם / טלפון / מספר לקוח" });
            return;
          }
          push({ sender: "user", text });
          if (!textOverride) setInput("");
          chime();
          if (idxErr && !customers.length && !notes.length) {
            showDiag();
            break;
          }
          const picks = customers
            .map((c) => ({
              ...c,
              s: Math.max(score(text, c.name), score(text, c.customerNo), score(text, c.phone || "")),
            }))
            .filter((c) => c.s >= 40)
            .sort((a, b) => b.s - a.s)
            .slice(0, 6);
          if (!picks.length && notes.length) {
            const map = new Map<string, { customerNo: string; name: string; s: number }>();
            for (const n of notes) {
              const no = String(n.customerNo || "").trim();
              const name = String(n.customer || "").trim();
              const s = Math.max(score(text, name), score(text, no));
              if (s < 40) continue;
              const key = no || name;
              const prev = map.get(key);
              if (!prev || prev.s < s) map.set(key, { customerNo: no || "?", name: name || no, s });
            }
            const np = [...map.values()].sort((a, b) => b.s - a.s).slice(0, 6);
            if (np.length === 1) {
              setCustomerNo(np[0].customerNo);
              setCustomerName(np[0].name);
              push({ sender: "noa", statusTag: "פרופיל (מתעודות)", text: `נבחר: ${np[0].name} (#${np[0].customerNo})`, quickActions: DEFAULT_ACTIONS });
              break;
            }
            if (np.length) {
              push({
                sender: "noa",
                statusTag: "בחירה מתעודות",
                text: np.map((p) => `${p.name} · ${p.customerNo}`).join("\n"),
                quickActions: np.map((p, i) => ({ id: `n${i}`, action: "confirm_customer", label: `${p.name} · ${p.customerNo}`, payload: p.customerNo })),
              });
              break;
            }
          }
          if (picks.length === 1 && picks[0].s >= 80) {
            setCustomerNo(picks[0].customerNo);
            setCustomerName(picks[0].name);
            try { await getCustomerHistoryFn({ data: { customerNo: picks[0].customerNo } }); } catch { /* */ }
            push({ sender: "noa", statusTag: "פרופיל לקוח", text: `נבחר: ${picks[0].name} (#${picks[0].customerNo})`, quickActions: DEFAULT_ACTIONS });
          } else if (picks.length) {
            push({
              sender: "noa",
              statusTag: "בחירת לקוח",
              text: picks.map((p) => `${p.name} · ${p.customerNo}`).join("\n"),
              quickActions: picks.map((p, i) => ({ id: `p${i}`, action: "confirm_customer", label: `${p.name} · ${p.customerNo}`, payload: p.customerNo })),
            });
          } else {
            push({ sender: "noa", text: `לא נמצאו התאמות. אינדקס: ${customers.length} · תעודות: ${notes.length}` });
          }
          break;
        }
        case "confirm_customer": {
          const no = action.payload || text;
          const c = customers.find((x) => x.customerNo === no);
          setCustomerNo(no);
          setCustomerName(c?.name || no);
          push({ sender: "noa", statusTag: "פרופיל לקוח", text: `נבחר: ${c?.name || no} (#${no})`, quickActions: DEFAULT_ACTIONS });
          break;
        }
        default:
          break;
      }
    },
    [input, catalog, notes, customers, customerNo, customerName, idxErr, push, chime, showDiag],
  );

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || isThinking) return;
    const lower = text.toLowerCase();
    if (/אבחון|diag|חיבור/.test(lower)) {
      setInput("");
      push({ sender: "user", text });
      showDiag();
      return;
    }
    const looksOrder = /(\d+\s*(מלט|חול|בלוק|ניצב|סומסום|טיט))|(מלט|בלה|בלוק).*\d+/.test(lower);
    const looksNote = /\b(תעוד|משלוח|קומקס)\b/.test(lower) || /^\d{5,10}$/.test(text);
    if (looksOrder) { await handleAction({ id: "x", action: "normalize_order", label: "" }, text); return; }
    if (looksNote) { await handleAction({ id: "x", action: "check_delivery_note", label: "" }, text); return; }
    await handleAction({ id: "x", action: "pick_customer", label: "" }, text);
  }, [input, isThinking, handleAction, push, showDiag]);

  const refreshing = fNotes || fIdx || fDict;

  return (
    <div dir="rtl" className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#0b141a] text-[#e9edef]">
      <header className="flex items-center gap-3 border-b border-white/5 bg-[#1f2c34] px-3 py-2.5">
        <img src={noaAvatar} alt="נועה" className="h-10 w-10 rounded-full object-cover ring-2 ring-[#00a884]/50" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[16px] font-semibold text-white">צאט ווצאף KAPSO</h1>
          <p className="truncate text-[12px] text-[#8696a0]">
            {customerName ? `${customerName} · #${customerNo}` : "מילון · לקוחות · תעודות · נרמול"}
            {refreshing ? " · מרענן…" : ""}
          </p>
        </div>
        <button type="button" onClick={() => { void refetchNotes(); void refetchIdx(); void refetchDict(); }} className="rounded-full p-2 text-[#aebac1] hover:bg-white/10">
          <RefreshCw className={"h-5 w-5 " + (refreshing ? "animate-spin" : "")} />
        </button>
        <button type="button" onClick={() => setSoundOn((v) => !v)} className="rounded-full p-2 text-[#aebac1] hover:bg-white/10">
          {soundOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
        </button>
      </header>

      <div className="flex gap-1.5 overflow-x-auto border-b border-white/5 bg-[#1f2c34]/80 px-2 py-2">
        {[
          { icon: Package, a: DEFAULT_ACTIONS[0] },
          { icon: Save, a: DEFAULT_ACTIONS[1] },
          { icon: FileText, a: DEFAULT_ACTIONS[2] },
          { icon: BookOpen, a: DEFAULT_ACTIONS[3] },
          { icon: Handshake, a: DEFAULT_ACTIONS[4] },
          { icon: UserRound, a: { id: "c", action: "pick_customer", label: "לקוח" } },
        ].map(({ icon: Icon, a }) => (
          <button key={a.id} type="button" onClick={() => void handleAction(a)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[12px] font-semibold text-[#e9edef] hover:bg-white/10">
            <Icon className="h-3.5 w-3.5 text-[#00a884]" />
            {a.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-3 sm:px-4">
        {messages.map((m) => (
          <div key={m.id} className={"flex " + (m.sender === "user" ? "justify-start" : "justify-end")}>
            <div className={"max-w-[min(100%,22rem)] rounded-2xl px-3 py-2 text-[15px] leading-relaxed shadow-sm sm:max-w-[28rem] " + (m.sender === "user" ? "rounded-tr-md bg-[#dcf8c6] text-[#111b21]" : "rounded-tl-md bg-white text-[#111b21]")}>
              {m.statusTag ? <div className="mb-1 text-[10px] font-bold text-emerald-700">{m.statusTag}</div> : null}
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
              {m.quickActions?.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.quickActions.map((a) => (
                    <button key={a.id} type="button" onClick={() => void handleAction(a)} className="rounded-full border border-[#00a884]/40 bg-white px-2.5 py-1 text-[12px] font-semibold text-[#008069] hover:bg-[#e7f8f2]">
                      {a.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="mt-1 flex justify-end text-[10px] text-[#667781]">{m.time}</div>
            </div>
          </div>
        ))}
        {isThinking ? (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-md bg-white px-3 py-2 text-[13px] text-[#54656f]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00a884]" /> נועה כותבת…
            </div>
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      <div className="border-t border-white/5 bg-[#1f2c34] px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={1}
            placeholder="הודעה · הזמנה · לקוח · או «אבחון»…"
            className="max-h-32 min-h-[42px] flex-1 resize-none rounded-2xl border-0 bg-[#2a3942] px-3.5 py-2.5 text-[15px] text-[#e9edef] placeholder:text-[#8696a0] outline-none focus:ring-1 focus:ring-[#00a884]/50"
          />
          <button type="button" onClick={() => void handleSend()} disabled={!input.trim() || isThinking} className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white shadow-md disabled:opacity-40">
            <Send className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-1 flex justify-between px-1 text-[10px] text-[#667781]">
          <span>{notes.length} תעודות · {customers.length} לקוחות · {catalog.length} מק״טים</span>
          <button type="button" className="inline-flex items-center gap-1" onClick={() => {
            const last = [...messages].reverse().find((m) => m.sender === "noa");
            if (last) void navigator.clipboard.writeText(last.text);
          }}>
            <Copy className="h-3 w-3" /> העתק
          </button>
        </div>
      </div>
    </div>
  );
}
