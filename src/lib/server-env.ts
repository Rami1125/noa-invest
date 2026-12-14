/**
 * קריאת משתני סביבה לשרת — תומך בשני מאגרים / שמות כפולים (*2)
 * עדיפות: NAME2 → NAME → aliases
 */
function firstEnv(...keys: string[]): string {
  for (const k of keys) {
    const v = (process.env[k] || "").trim();
    if (v) return v;
  }
  return "";
}

/** Service Account לגיליון Google */
export function getGoogleServiceAccountEmail(): string {
  return firstEnv(
    "GOOGLE_SERVICE_ACCOUNT_EMAIL2",
    "GOOGLE_SERVICE_ACCOUNT_EMAIL",
    "GCP_CLIENT_EMAIL",
  );
}

export function getGooglePrivateKey(): string {
  const raw = firstEnv(
    "GOOGLE_PRIVATE_KEY2",
    "GOOGLE_PRIVATE_KEY",
    "GCP_PRIVATE_KEY",
  );
  // Vercel stores PEM with literal \n — convert to real newlines
  if (!raw) return "";
  // Vercel often stores PEM as a single line with literal \n sequences
  const lit = String.fromCharCode(92) + "n"; // backslash + n
  return raw.includes(lit) ? raw.split(lit).join(String.fromCharCode(10)) : raw;
}

export function getGoogleCredentialsFromEnv(): { email: string; privateKey: string } | null {
  const email = getGoogleServiceAccountEmail();
  const privateKey = getGooglePrivateKey();
  if (email && privateKey) return { email, privateKey };
  return null;
}

/** GAS Web App URL */
export function getGasUrl(defaultUrl = ""): string {
  return (
    firstEnv("GAS_URL2", "GAS_URL", "GAS_EXEC_URL", "APPS_SCRIPT_URL") || defaultUrl
  );
}

/** טוקן ל-GAS (Script Property) */
export function getApiToken(): string {
  return firstEnv("API_TOKEN2", "API_TOKEN", "GAS_API_TOKEN", "NOA_API_KEY", "API_KEY");
}

export function requireApiToken(): string {
  const t = getApiToken();
  if (!t) {
    throw new Error(
      "API_TOKEN / API_TOKEN2 לא מוגדר בשרת (Environment Variables)",
    );
  }
  return t;
}
