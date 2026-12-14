/**
 * Webhook Meta WhatsApp — /api/wa-webhook
 * + GET ?action=listThreads לרשימת שיחות בתיבת הדואר
 */
import { createFileRoute } from "@tanstack/react-router";
import {
  parseInboundWebhook,
  parseStatusWebhook,
  verifyWebhookChallenge,
} from "@/lib/whatsapp/whatsapp.server";
import {
  ingestInboundMessage,
  listThreads,
  updateMessageStatusInStore,
} from "@/lib/whatsapp/store";

export const Route = createFileRoute("/api/wa-webhook")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const url = new URL(request.url);
        const action = url.searchParams.get("action");

        if (action === "listThreads") {
          const threads = listThreads();
          return Response.json({ ok: true, threads });
        }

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
      POST: async ({ request }: { request: Request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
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
            if (await updateMessageStatusInStore(st.messageId, st.status)) {
              statusUpdates += 1;
            }
          } catch (e) {
            console.error("[wa-webhook] status update failed", e);
          }
        }
        return Response.json({ ok: true, received: storedMessages, statusUpdates });
      },
    },
  },
});
