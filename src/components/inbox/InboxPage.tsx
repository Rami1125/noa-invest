/**
 * תיבת דואר WhatsApp (Kapso-style) — RTL, מובייל + דסקטופ
 */
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  MessageCircle,
  RefreshCw,
  Search,
  Phone,
  UserRound,
  Inbox,
  Loader2,
} from "lucide-react";

type ThreadRow = {
  waId: string;
  profileName: string;
  lastBody: string;
  lastAt: string;
  unread: number;
  messages: Array<{
    id: string;
    direction: "inbound" | "outbound";
    body: string;
    createdAt: string;
    status?: string;
    type: string;
  }>;
};

const TZ = "Asia/Jerusalem";

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("he-IL", {
      timeZone: TZ,
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

async function fetchThreads(): Promise<ThreadRow[]> {
  try {
    const res = await fetch("/api/wa-webhook?action=listThreads", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (Array.isArray(data?.threads)) return data.threads as ThreadRow[];
    return [];
  } catch {
    return [];
  }
}

export default function InboxPage() {
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const threadsQ = useQuery({
    queryKey: ["wa-inbox-threads"],
    queryFn: fetchThreads,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });

  const threads = threadsQ.data ?? [];

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return threads;
    return threads.filter(
      (t) =>
        t.profileName.toLowerCase().includes(term) ||
        t.waId.includes(term) ||
        t.lastBody.toLowerCase().includes(term),
    );
  }, [threads, q]);

  const selected = useMemo(
    () => filtered.find((t) => t.waId === selectedId) || filtered[0] || null,
    [filtered, selectedId],
  );

  const onSelect = useCallback((waId: string) => {
    setSelectedId(waId);
  }, []);

  return (
    <div
      dir="rtl"
      className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#0b141a] text-[#e9edef] md:flex-row"
    >
      <aside
        className={
          "flex w-full shrink-0 flex-col border-white/5 md:w-80 md:border-l " +
          (selected && selectedId ? "hidden md:flex" : "flex")
        }
      >
        <header className="flex items-center gap-2 border-b border-white/5 bg-[#1f2c34] px-3 py-3">
          <Inbox className="h-5 w-5 text-[#00a884]" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[16px] font-semibold text-white">תיבת דואר WhatsApp</h1>
            <p className="text-[11px] text-[#8696a0]">{threads.length} שיחות · Kapso</p>
          </div>
          <button
            type="button"
            onClick={() => void threadsQ.refetch()}
            className="rounded-full p-2 text-[#aebac1] hover:bg-white/10"
            aria-label="רענון"
          >
            <RefreshCw className={"h-4 w-4 " + (threadsQ.isFetching ? "animate-spin" : "")} />
          </button>
        </header>

        <div className="border-b border-white/5 bg-[#1f2c34] px-2 py-2">
          <div className="flex items-center gap-2 rounded-lg bg-[#2a3942] px-2 py-1.5">
            <Search className="h-4 w-4 text-[#8696a0]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="חיפוש שם / טלפון…"
              className="w-full bg-transparent text-[14px] text-[#e9edef] outline-none placeholder:text-[#8696a0]"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {threadsQ.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-[#8696a0]">
              <Loader2 className="h-4 w-4 animate-spin" /> טוען שיחות…
            </div>
          ) : filtered.length === 0 ? (
            <div className="space-y-2 px-4 py-10 text-center text-[13px] text-[#8696a0]">
              <MessageCircle className="mx-auto h-8 w-8 opacity-40" />
              <p>אין שיחות עדיין.</p>
              <p className="text-[11px]">הודעות נכנסות מ-Meta Webhook יופיעו כאן אוטומטית.</p>
            </div>
          ) : (
            filtered.map((t) => {
              const active = selected?.waId === t.waId;
              return (
                <button
                  key={t.waId}
                  type="button"
                  onClick={() => onSelect(t.waId)}
                  className={
                    "flex w-full items-start gap-3 border-b border-white/5 px-3 py-3 text-right transition " +
                    (active ? "bg-[#2a3942]" : "hover:bg-white/5")
                  }
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884]/20 text-[#00a884]">
                    <UserRound className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[14px] font-semibold text-white">
                        {t.profileName || t.waId}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#8696a0]">{formatTime(t.lastAt)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="truncate text-[12px] text-[#8696a0]">{t.lastBody || "—"}</span>
                      {t.unread > 0 ? (
                        <span className="shrink-0 rounded-full bg-[#00a884] px-1.5 text-[10px] font-bold text-white">
                          {t.unread}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <section
        className={
          "flex min-h-0 min-w-0 flex-1 flex-col " + (!selected ? "hidden md:flex" : "flex")
        }
      >
        {selected ? (
          <>
            <header className="flex items-center gap-3 border-b border-white/5 bg-[#1f2c34] px-3 py-2.5">
              <button
                type="button"
                className="rounded-full p-2 text-[#aebac1] hover:bg-white/10 md:hidden"
                onClick={() => setSelectedId(null)}
              >
                ←
              </button>
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00a884]/20 text-[#00a884]">
                <UserRound className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-semibold text-white">{selected.profileName}</div>
                <div className="flex items-center gap-1 text-[11px] text-[#8696a0]">
                  <Phone className="h-3 w-3" />
                  {selected.waId}
                </div>
              </div>
            </header>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-[#0b141a] px-3 py-3">
              {(selected.messages || []).map((m) => {
                const inbound = m.direction === "inbound";
                return (
                  <div
                    key={m.id}
                    className={"flex " + (inbound ? "justify-end" : "justify-start")}
                  >
                    <div
                      className={
                        "max-w-[min(100%,22rem)] rounded-2xl px-3 py-2 text-[14px] leading-relaxed shadow-sm " +
                        (inbound
                          ? "rounded-tl-md bg-white text-[#111b21]"
                          : "rounded-tr-md bg-[#dcf8c6] text-[#111b21]")
                      }
                    >
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                      <div className="mt-1 flex justify-end gap-1 text-[10px] text-[#667781]">
                        <span>{formatTime(m.createdAt)}</span>
                        {m.status ? <span>· {m.status}</span> : null}
                      </div>
                    </div>
                  </div>
                );
              })}
              {(selected.messages || []).length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#8696a0]">אין הודעות בשיחה זו</p>
              ) : null}
            </div>

            <div className="border-t border-white/5 bg-[#1f2c34] px-3 py-2 text-[11px] text-[#8696a0]">
              קריאה בלבד מ-Webhook · שליחה יוצאת תתווסף בחיבור Meta מלא
            </div>
          </>
        ) : (
          <div className="hidden flex-1 flex-col items-center justify-center gap-2 text-[#8696a0] md:flex">
            <MessageCircle className="h-12 w-12 opacity-30" />
            <p className="text-[14px]">בחרו שיחה מהרשימה</p>
          </div>
        )}
      </section>
    </div>
  );
}
