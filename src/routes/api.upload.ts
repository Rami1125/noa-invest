/**
 * Upload proxy to Google Apps Script (GAS) Web App.
 * Env:
 *   APPS_SCRIPT_URL or GAS_URL or GAS_URL2  — Web App …/exec
 *   NOA_API_KEY or API_TOKEN or API_TOKEN2    — same as Script Properties API_KEY
 */
import { createFileRoute } from "@tanstack/react-router";
import { getGasUrl, getApiToken } from "@/lib/server-env";

function resolveGasUrl(): string {
  return (
    getGasUrl() ||
    process.env["APPS_SCRIPT_URL"] ||
    process.env["GAS_URL"] ||
    ""
  ).trim();
}

function resolveToken(): string {
  return (
    getApiToken() ||
    process.env["NOA_API_KEY"] ||
    process.env["API_TOKEN"] ||
    process.env["API_KEY"] ||
    ""
  ).trim();
}

export const Route = createFileRoute("/api/upload")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        try {
          const gasUrl = resolveGasUrl();
          const token = resolveToken();
          if (!gasUrl || !token) {
            console.error(
              "upload: missing APPS_SCRIPT_URL/GAS_URL/GAS_URL2 or NOA_API_KEY/API_TOKEN/API_TOKEN2",
            );
            return Response.json({ ok: false, error: "server_misconfigured" }, { status: 500 });
          }

          const contentType = request.headers.get("content-type") || "";
          let body: unknown;
          if (contentType.includes("application/json")) {
            body = await request.json();
          } else {
            const text = await request.text();
            try {
              body = JSON.parse(text);
            } catch {
              body = { raw: text };
            }
          }

          const payload =
            typeof body === "object" && body !== null
              ? { ...(body as Record<string, unknown>), token }
              : { data: body, token };

          const res = await fetch(gasUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            redirect: "follow",
            signal: AbortSignal.timeout(60_000),
          });

          const text = await res.text();
          return new Response(text, {
            status: res.status,
            headers: {
              "Content-Type": res.headers.get("content-type") || "application/json",
            },
          });
        } catch (e) {
          console.error("upload proxy error", e);
          return Response.json(
            { ok: false, error: e instanceof Error ? e.message : String(e) },
            { status: 500 },
          );
        }
      },
    },
  },
});
