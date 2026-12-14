/**
 * מאגר הודעות WhatsApp בזיכרון תהליך (מתאים ל-Preview / עד חיבור Supabase)
 */

export type StoredWaMessage = {
  id: string;
  waId: string;
  profileName: string;
  direction: "inbound" | "outbound";
  type: string;
  body: string;
  timestamp: string;
  status?: string;
  phoneNumberId?: string;
  createdAt: string;
};

export type WaThread = {
  waId: string;
  profileName: string;
  lastBody: string;
  lastAt: string;
  unread: number;
  messages: StoredWaMessage[];
};

const g = globalThis as unknown as {
  __noaWaStore?: {
    messages: Map<string, StoredWaMessage>;
    threads: Map<string, WaThread>;
  };
};

function store() {
  if (!g.__noaWaStore) {
    g.__noaWaStore = {
      messages: new Map(),
      threads: new Map(),
    };
  }
  return g.__noaWaStore;
}

function isoFromWaTs(ts: string): string {
  const n = Number(ts);
  if (Number.isFinite(n) && n > 1_000_000_000) {
    return new Date(n * 1000).toISOString();
  }
  return new Date().toISOString();
}

export async function ingestInboundMessage(input: {
  waId: string;
  profileName: string;
  messageId: string;
  timestamp: string;
  type: string;
  body: string;
  phoneNumberId: string;
}): Promise<StoredWaMessage> {
  const s = store();
  const createdAt = isoFromWaTs(input.timestamp);
  const msg: StoredWaMessage = {
    id: input.messageId,
    waId: input.waId,
    profileName: input.profileName || input.waId,
    direction: "inbound",
    type: input.type,
    body: input.body,
    timestamp: input.timestamp,
    status: "received",
    phoneNumberId: input.phoneNumberId,
    createdAt,
  };
  s.messages.set(msg.id, msg);

  const thread = s.threads.get(input.waId) || {
    waId: input.waId,
    profileName: msg.profileName,
    lastBody: "",
    lastAt: createdAt,
    unread: 0,
    messages: [],
  };
  thread.profileName = msg.profileName || thread.profileName;
  thread.lastBody = msg.body;
  thread.lastAt = createdAt;
  thread.unread += 1;
  thread.messages = [...thread.messages.filter((m) => m.id !== msg.id), msg].slice(-200);
  s.threads.set(input.waId, thread);
  return msg;
}

export async function updateMessageStatusInStore(
  messageId: string,
  status: string,
): Promise<boolean> {
  const s = store();
  const msg = s.messages.get(messageId);
  if (!msg) return false;
  msg.status = status;
  s.messages.set(messageId, msg);
  const thread = s.threads.get(msg.waId);
  if (thread) {
    thread.messages = thread.messages.map((m) =>
      m.id === messageId ? { ...m, status } : m,
    );
    s.threads.set(msg.waId, thread);
  }
  return true;
}

export function listThreads(): WaThread[] {
  const s = store();
  return [...s.threads.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export function getThread(waId: string): WaThread | null {
  return store().threads.get(waId) || null;
}

export function markThreadRead(waId: string): void {
  const s = store();
  const t = s.threads.get(waId);
  if (!t) return;
  t.unread = 0;
  s.threads.set(waId, t);
}
