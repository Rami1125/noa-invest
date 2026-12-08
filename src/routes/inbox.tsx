/**
 * /inbox — תיבת דואר WhatsApp בסגנון Kapso
 * File-based route (TanStack Start) — חובה תחת src/routes
 */
import { createFileRoute } from "@tanstack/react-router";
import InboxPage from "@/components/inbox/InboxPage";

export const Route = createFileRoute("/inbox")({
  head: () => ({
    meta: [{ title: "תיבת דואר WhatsApp · נועה · ח. סבן" }],
  }),
  component: InboxPage,
});
