/** Small, server-only Google Sheets v4 integration using a service account.
 * Credentials are read only from GOOGLE_SERVICE_ACCOUNT_JSON (server env),
 * never from a graph definition, request, database row, or API response.
 */

import { createHash, createSign } from "node:crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const RESPONSE_LIMIT = 1_000_000;
const REQUEST_TIMEOUT_MS = 15_000;

type ServiceAccount = { client_email: string; private_key: string };
type TokenCache = { key: string; accessToken: string; expiresAt: number };
let tokenCache: TokenCache | null = null;

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

export function readServiceAccount(raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON): ServiceAccount {
  if (!raw?.trim()) {
    throw new Error("Google Sheets is not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON on the server and share the spreadsheet with its service-account email.");
  }
  let value: any;
  try { value = JSON.parse(raw); } catch { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON."); }
  if (
    !value ||
    typeof value.client_email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(value.client_email) ||
    typeof value.private_key !== "string" ||
    !value.private_key.includes("BEGIN PRIVATE KEY")
  ) {
    throw new Error("Google service-account JSON must include a valid client_email and private_key.");
  }
  return { client_email: value.client_email, private_key: value.private_key };
}

function makeAssertion(account: ServiceAccount, nowSeconds = Math.floor(Date.now() / 1000)) {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: SHEETS_SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(account.private_key).toString("base64url")}`;
}

async function responseJsonLimited(response: Response, label: string) {
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > RESPONSE_LIMIT) throw new Error(`${label} response exceeded the 1 MB limit.`);
  if (!response.body) return {};
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > RESPONSE_LIMIT) {
        await reader.cancel();
        throw new Error(`${label} response exceeded the 1 MB limit.`);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try { return text ? JSON.parse(text) : {}; }
  catch { throw new Error(`${label} returned invalid JSON.`); }
}

async function accessToken(fetcher: typeof fetch = fetch): Promise<string> {
  const account = readServiceAccount();
  const fingerprint = createHash("sha256").update(`${account.client_email}\n${account.private_key}`).digest("hex");
  if (tokenCache?.key === fingerprint && tokenCache.expiresAt > Date.now() + 60_000) {
    return tokenCache.accessToken;
  }
  const assertion = makeAssertion(account);
  const response = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await responseJsonLimited(response, "Google OAuth");
  if (!response.ok || typeof data.access_token !== "string") {
    const message = typeof data.error_description === "string"
      ? data.error_description
      : typeof data.error === "string" ? data.error : `HTTP ${response.status}`;
    throw new Error(`Google OAuth failed: ${message}`);
  }
  const expiresIn = Math.max(60, Math.min(Number(data.expires_in) || 3600, 3600));
  tokenCache = { key: fingerprint, accessToken: data.access_token, expiresAt: Date.now() + expiresIn * 1000 };
  return data.access_token;
}

function validateTarget(spreadsheetId: unknown, range: unknown) {
  const id = typeof spreadsheetId === "string" ? spreadsheetId.trim() : "";
  const a1 = typeof range === "string" ? range.trim() : "";
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(id)) throw new Error("Spreadsheet ID is required and must contain only letters, numbers, underscores, or hyphens.");
  if (!a1 || a1.length > 200 || /[\u0000-\u001f\u007f]/.test(a1)) throw new Error("Enter a valid A1 range, such as Posts!A1:D.");
  return { id, a1 };
}

function validateRows(value: unknown): any[][] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 1000) {
    throw new Error("Append values must be a JSON array containing 1–1000 rows.");
  }
  let cells = 0;
  const rows = value.map((row, rowIndex) => {
    if (!Array.isArray(row) || row.length < 1 || row.length > 100) {
      throw new Error(`Append row ${rowIndex + 1} must contain 1–100 cells.`);
    }
    cells += row.length;
    return row.map((cell, columnIndex) => {
      if (cell === null || typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean") {
        if (typeof cell === "number" && !Number.isFinite(cell)) throw new Error("Append values cannot contain NaN or Infinity.");
        if (typeof cell === "string" && cell.length > 10_000) throw new Error(`Cell at row ${rowIndex + 1}, column ${columnIndex + 1} exceeds 10,000 characters.`);
        return cell;
      }
      throw new Error(`Cell at row ${rowIndex + 1}, column ${columnIndex + 1} must be text, a number, a boolean, or null.`);
    });
  });
  if (cells > 10_000) throw new Error("Append requests are limited to 10,000 cells.");
  return rows;
}

export async function runGoogleSheetsOperation(
  config: {
    operation: "read" | "append";
    spreadsheet_id: string;
    range: string;
    values?: unknown;
  },
  fetcher: typeof fetch = fetch
): Promise<Record<string, any>> {
  const { id, a1 } = validateTarget(config.spreadsheet_id, config.range);
  const token = await accessToken(fetcher);
  const encodedRange = encodeURIComponent(a1);
  const endpoint = `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodedRange}`;
  let response: Response;
  if (config.operation === "read") {
    response = await fetcher(`${endpoint}?valueRenderOption=FORMATTED_VALUE`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } else {
    const values = validateRows(config.values);
    response = await fetcher(`${endpoint}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ majorDimension: "ROWS", values }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }
  const data = await responseJsonLimited(response, "Google Sheets");
  if (!response.ok) {
    const message = typeof data?.error?.message === "string" ? data.error.message : `HTTP ${response.status}`;
    throw new Error(`Google Sheets ${config.operation} failed: ${message}`);
  }
  if (config.operation === "read") {
    const values = Array.isArray(data.values) ? data.values : [];
    return {
      spreadsheet_id: id,
      range: String(data.range || a1),
      major_dimension: data.majorDimension || "ROWS",
      values,
      row_count: values.length,
    };
  }
  return {
    spreadsheet_id: id,
    range: String(data.updates?.updatedRange || a1),
    updated_rows: Number(data.updates?.updatedRows || 0),
    updated_cells: Number(data.updates?.updatedCells || 0),
  };
}

/** Test-only helper; never returns credential material. */
export function clearGoogleSheetsTokenCache() {
  tokenCache = null;
}
