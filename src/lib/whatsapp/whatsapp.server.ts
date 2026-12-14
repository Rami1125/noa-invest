/**
 * Meta WhatsApp Cloud API — אימות webhook ופירוק payload
 */

export type InboundWaMessage = {
  waId: string;
  profileName: string;
  messageId: string;
  timestamp: string;
  type: string;
  body: string;
  phoneNumberId: string;
};

export type WaStatusUpdate = {
  messageId: string;
  status: string;
  timestamp: string;
  recipientId: string;
};

export function verifyWebhookChallenge(input: {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
}): { ok: true; challenge: string } | { ok: false; status: number; error: string } {
  const expected = (
    process.env.WA_WEBHOOK_VERIFY_TOKEN ||
    process.env.WHATSAPP_VERIFY_TOKEN ||
    process.env.API_TOKEN ||
    ""
  ).trim();

  if (input.mode !== "subscribe") {
    return { ok: false, status: 400, error: "hub.mode must be subscribe" };
  }
  if (!expected) {
    return { ok: false, status: 500, error: "WA_WEBHOOK_VERIFY_TOKEN not configured" };
  }
  if ((input.verifyToken || "").trim() !== expected) {
    return { ok: false, status: 403, error: "verify token mismatch" };
  }
  if (!input.challenge) {
    return { ok: false, status: 400, error: "missing hub.challenge" };
  }
  return { ok: true, challenge: input.challenge };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function extractTextBody(msg: Record<string, unknown>): string {
  const type = String(msg.type || "unknown");
  if (type === "text") {
    const t = asRecord(msg.text);
    return String(t?.body || "").trim();
  }
  if (type === "button") {
    const b = asRecord(msg.button);
    return String(b?.text || b?.payload || "").trim();
  }
  if (type === "interactive") {
    const inter = asRecord(msg.interactive);
    const btn = asRecord(inter?.button_reply);
    const list = asRecord(inter?.list_reply);
    return String(btn?.title || list?.title || list?.id || "").trim();
  }
  if (type === "image" || type === "audio" || type === "video" || type === "document") {
    const media = asRecord(msg[type]);
    const caption = String(media?.caption || "").trim();
    return caption || `[${type}]`;
  }
  return `[${type}]`;
}

/** הודעות נכנסות מ-Meta webhook body */
export function parseInboundWebhook(body: unknown): InboundWaMessage[] {
  const root = asRecord(body);
  if (!root) return [];
  const entries = Array.isArray(root.entry) ? root.entry : [];
  const out: InboundWaMessage[] = [];

  for (const entry of entries) {
    const e = asRecord(entry);
    if (!e) continue;
    const changes = Array.isArray(e.changes) ? e.changes : [];
    for (const change of changes) {
      const ch = asRecord(change);
      const value = asRecord(ch?.value);
      if (!value) continue;
      const metadata = asRecord(value.metadata);
      const phoneNumberId = String(metadata?.phone_number_id || "");
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contact0 = asRecord(contacts[0]);
      const profile = asRecord(contact0?.profile);
      const profileName = String(profile?.name || "");
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const raw of messages) {
        const msg = asRecord(raw);
        if (!msg) continue;
        const waId = String(msg.from || contact0?.wa_id || "").trim();
        const messageId = String(msg.id || "").trim();
        if (!waId || !messageId) continue;
        out.push({
          waId,
          profileName: profileName || waId,
          messageId,
          timestamp: String(msg.timestamp || Math.floor(Date.now() / 1000)),
          type: String(msg.type || "unknown"),
          body: extractTextBody(msg),
          phoneNumberId,
        });
      }
    }
  }
  return out;
}

/** עדכוני סטטוס מסירה */
export function parseStatusWebhook(body: unknown): WaStatusUpdate[] {
  const root = asRecord(body);
  if (!root) return [];
  const entries = Array.isArray(root.entry) ? root.entry : [];
  const out: WaStatusUpdate[] = [];

  for (const entry of entries) {
    const e = asRecord(entry);
    if (!e) continue;
    const changes = Array.isArray(e.changes) ? e.changes : [];
    for (const change of changes) {
      const ch = asRecord(change);
      const value = asRecord(ch?.value);
      if (!value) continue;
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const raw of statuses) {
        const st = asRecord(raw);
        if (!st) continue;
        const messageId = String(st.id || "").trim();
        if (!messageId) continue;
        out.push({
          messageId,
          status: String(st.status || ""),
          timestamp: String(st.timestamp || ""),
          recipientId: String(st.recipient_id || ""),
        });
      }
    }
  }
  return out;
}
