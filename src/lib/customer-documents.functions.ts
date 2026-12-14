import { getGasUrl, getApiToken } from "@/lib/server-env";

const DEFAULT_GAS_URL =
  "https://script.google.com/macros/s/AKfycbzGOG7GxiXkT-OtUw4obBvGkyw_wKRhv2Jjf4I8qbLATIIMKAN099UHJqqYjdfKV-WwWw/exec";

export type CustomerDocumentMeta = {
  id?: string;
  name?: string;
  url?: string;
  mimeType?: string;
  [key: string]: unknown;
};

export async function fetchCustomerDocuments(customerNo: string): Promise<CustomerDocumentMeta[]> {
  const no = String(customerNo || "").trim();
  if (!no) return [];
  try {
    const token = getApiToken();
    if (!token) throw new Error("API_TOKEN / API_TOKEN2 לא מוגדר בשרת");
    const gasUrl = getGasUrl(DEFAULT_GAS_URL);
    const u = new URL(gasUrl);
    u.searchParams.set("action", "getCustomerDocuments");
    u.searchParams.set("token", token);
    u.searchParams.set("customerNo", no);
    const res = await fetch(u.toString(), { redirect: "follow", signal: AbortSignal.timeout(45_000) });
    const text = await res.text();
    const data = JSON.parse(text);
    if (data?.error) throw new Error(String(data.error));
    const docs = data?.documents || data?.files || data?.rows || [];
    return Array.isArray(docs) ? docs : [];
  } catch (e) {
    console.warn("[customer-documents]", e instanceof Error ? e.message : e);
    return [];
  }
}
