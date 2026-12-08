/**
 * Webhook Meta WhatsApp — /api/wa-webhook
 * (שם קובץ בסגנון api.backend.ts לזיהוי file-based)
 */
import { createAPIFileRoute } from "@tanstack/react-start/api";
import {
  parseInboundWebhook,
  parseStatusWebhook,
  verifyWebhookChallenge,
} from "@/lib/whatsapp/whatsapp.server";
import {
  ingestInboundMessage,
  updateMessageStatusInStore,
} from "@/lib/whatsapp/store";

export const APIRoute = createAPIFileRoute("/api/wa-webhook")({
  GET: async ({ request }) => {
    const url = new URL(request.url);
    const result = verifyWebhookChallenge({
      mode: url.searchParams.get("hub.mode"),
      verifyToken: url.searchParams.get("hub.verify_token"),
      challenge: url.searchParams.get("hub.challenge"),
    });
    if (!result.ok) {
      return new Response(result.error, {
        status: result.status,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return new Response(result.challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
  POST: async ({ request }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const inbound = parseInboundWebhook(body);
    const statuses = parseStatusWebhook(body);
    let storedMessages = 0;
    for (const m of inbound) {
      try {
        await ingestInboundMessage({
          waId: m.waId,
          profileName: m.profileName,
          messageId: m.messageId,
          timestamp: m.timestamp,
          type: m.type,
          body: m.body,
          phoneNumberId: m.phoneNumberId,
        });
        storedMessages += 1;
      } catch (e) {
        console.error("[wa-webhook] ingest failed", e);
      }
    }
    let statusUpdates = 0;
    for (const st of statuses) {
      try {
        if (await updateMessageStatusInStore(st.messageId, st.status)) statusUpdates += 1;
      } catch (e) {
        console.error("[wa-webhook] status update failed", e);
      }
    }
    return new Response(
      JSON.stringify({ ok: true, received: storedMessages, statusUpdates }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  },
});
