import { createServerFn } from "@tanstack/react-start";
import { realDeps, runTool } from "./ai.functions";

export type QuickParam = "date" | "days" | "customer" | "note_id";

export type QuickDef = {
  id: string;
  label: string;
  group: string;
  params: QuickParam[];
};

export type QuickResult = {
  question?: string;
  text: string;
  source: "sheet" | "ai";
  columns?: string[];
  rows?: string[][];
  ids?: string[];
};

export const QUICK_CATALOG: QuickDef[] = [
  { id: "day_summary", label: "סיכום יום מלא", group: "יומי", params: ["date"] },
  { id: "missing_gps", label: "תעודות ללא התאמת GPS", group: "בקרת איכות", params: ["days"] },
  { id: "missing_scan", label: "תעודות ללא סריקה", group: "בקרת איכות", params: ["days"] },
  { id: "customer_summary", label: "סיכום פקדונות ללקוח", group: "לקוחות", params: ["customer", "days"] },
  { id: "get_note", label: "פרטי תעודת משלוח", group: "תעודות", params: ["note_id"] },
];

type QuickInput = { id: string; params?: Record<string, string> };

function daysAgoIso(days: number): string {
  const safeDays = Math.min(Math.max(days || 7, 1), 365);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(
    Date.now() - safeDays * 86_400_000,
  );
}

export const askNoaQuick = createServerFn({ method: "POST" })
  .inputValidator((input: QuickInput) => ({
    id: String(input?.id || ""),
    params: input?.params ?? {},
  }))
  .handler(async ({ data }): Promise<QuickResult> => {
    const def = QUICK_CATALOG.find((q) => q.id === data.id);
    if (!def) throw new Error(`שאלה מהירה לא מוכרת: ${data.id}`);

    const params = data.params || {};
    const ctx = { mode: "internal" as const, deps: realDeps };

    if (def.id === "day_summary") {
      const date = String(params["date"] || daysAgoIso(1));
      const res = await runTool("day_summary", { date }, ctx);
      const dep = (res["deposits_net"] ?? {}) as Record<string, number>;
      const ids = Array.isArray(res["net_ids"]) ? (res["net_ids"] as string[]).map(String) : [];
      return {
        question: `סיכום יום ${date}`,
        source: "sheet",
        text: [
          `תעודות נטו: ${res["notes_net"] ?? 0} (סטורנו/החזרות: ${res["storno_or_return"] ?? 0})`,
          `לקוחות ייחודיים: ${res["unique_customers"] ?? 0}`,
          `דקות מנוף: ${res["crane_minutes"] ?? 0}`,
          `פקדונות נטו — בלות 60002: ${dep["bags_60002"] ?? 0}, סבן 60060: ${dep["saban_60060"] ?? 0}, בלוקים 60006: ${dep["blocks_60006"] ?? 0}`,
        ].join("\n"),
        ids,
      };
    }

    if (def.id === "missing_gps" || def.id === "missing_scan") {
      const days = Number(params["days"]) || 7;
      const dateFrom = daysAgoIso(days);
      const args =
        def.id === "missing_gps"
          ? { has_gps_match: false, date_from: dateFrom, limit: 25 }
          : { missing: ["scan"], date_from: dateFrom, limit: 25 };
      const res = await runTool("filter_notes", args, ctx);
      const ids = Array.isArray(res["sample_ids"])
        ? (res["sample_ids"] as string[]).map(String)
        : [];
      return {
        question: `${def.label} (${days} ימים אחרונים)`,
        source: "sheet",
        text: `נמצאו ${res["count"] ?? 0} תעודות מתוך ${res["total_notes_in_scope"] ?? 0} בטווח.`,
        ids,
      };
    }

    if (def.id === "customer_summary") {
      const customer = String(params["customer"] || "").trim();
      if (!customer) throw new Error("יש להזין מספר לקוח או חלק מהשם");
      const days = Number(params["days"]) || 30;
      const isNo = /^\d+$/.test(customer);
      const res = await runTool(
        "customer_summary",
        {
          ...(isNo ? { customer_no: customer } : { name: customer }),
          date_from: daysAgoIso(days),
        },
        ctx,
      );
      if (res["error"]) {
        return { question: `סיכום לקוח: ${customer}`, source: "sheet", text: String(res["error"]) };
      }
      const dep = (res["deposits_net"] ?? {}) as Record<string, number>;
      const latest = Array.isArray(res["latest"]) ? (res["latest"] as Record<string, unknown>[]) : [];
      return {
        question: `סיכום לקוח (${days} ימים): ${Array.isArray(res["names"]) ? (res["names"] as string[]).join(", ") : customer}`,
        source: "sheet",
        text: [
          `תעודות נטו: ${res["notes_net"] ?? 0} (סה״כ ${res["notes_total"] ?? 0})`,
          `דקות מנוף: ${res["crane_minutes"] ?? 0}`,
          `פקדונות נטו — בלות 60002: ${dep["bags_60002"] ?? 0}, סבן 60060: ${dep["saban_60060"] ?? 0}, בלוקים 60006: ${dep["blocks_60006"] ?? 0}`,
        ].join("\n"),
        columns: ["תעודה", "תאריך", "כתובת", "פקדונות"],
        rows: latest.map((n) => [
          String(n["id"] ?? ""),
          String(n["date"] ?? ""),
          String(n["address"] ?? ""),
          String(n["deposits_raw"] ?? ""),
        ]),
        ids: latest.map((n) => String(n["id"] ?? "")).filter(Boolean),
      };
    }

    const noteId = String(params["note_id"] || "").trim();
    if (!noteId) throw new Error("יש להזין מספר תעודה");
    const res = await runTool("get_note", { note_id: noteId }, ctx);
    if (res["error"]) {
      return { question: `תעודה ${noteId}`, source: "sheet", text: String(res["error"]) };
    }
    const note = (res["note"] ?? {}) as Record<string, unknown>;
    return {
      question: `תעודה ${noteId}`,
      source: "sheet",
      text: [
        `לקוח: ${note["customer"] ?? ""} (${note["customerNo"] ?? ""})`,
        `תאריך: ${note["date"] ?? ""} ${note["time"] ?? ""}`,
        `כתובת: ${note["address"] ?? ""}`,
        `נהג / משאית: ${note["driver"] ?? "—"} / ${note["truck"] ?? "—"}`,
        `פקדונות: ${note["deposits_raw"] || "—"}`,
        `מנוף: ${note["craneNotes"] || "—"}`,
      ].join("\n"),
      ids: [noteId],
    };
  });
