import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  clearGoogleSheetsTokenCache,
  readServiceAccount,
  runGoogleSheetsOperation,
} from "../lib/flow/google-sheets";

function serviceAccountEnv() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return JSON.stringify({
    type: "service_account",
    client_email: "workflow-studio-test@socialbot-test.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  });
}

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

test("Google Sheets reports missing or malformed server credentials clearly", () => {
  assert.throws(() => readServiceAccount(""), /Set GOOGLE_SERVICE_ACCOUNT_JSON/);
  assert.throws(() => readServiceAccount("not-json"), /not valid JSON/);
  assert.throws(() => readServiceAccount(JSON.stringify({ client_email: "x@example.com", private_key: "no" })), /client_email and private_key/);
});

test("Google Sheets Read uses fixed Google endpoints and returns bounded cell data", async () => {
  const previous = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = serviceAccountEnv();
  clearGoogleSheetsTokenCache();
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher: typeof fetch = async (input: any, init: any = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token") {
      const form = new URLSearchParams(String(init.body));
      const assertion = form.get("assertion") || "";
      const [header, claims] = assertion.split(".");
      assert.equal(JSON.parse(Buffer.from(header, "base64url").toString()).alg, "RS256");
      assert.equal(JSON.parse(Buffer.from(claims, "base64url").toString()).scope, "https://www.googleapis.com/auth/spreadsheets");
      return jsonResponse({ access_token: "fake-access-token", expires_in: 3600 });
    }
    return jsonResponse({ range: "Posts!A1:B2", majorDimension: "ROWS", values: [["Title", "Summary"], ["AI news", "A summary"]] });
  };
  try {
    const result = await runGoogleSheetsOperation({ operation: "read", spreadsheet_id: "sheet_id-123456", range: "Posts!A1:B2" }, fetcher);
    assert.equal(result.row_count, 2);
    assert.deepEqual(result.values, [["Title", "Summary"], ["AI news", "A summary"]]);
    assert.match(calls[1].url, /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/sheet_id-123456\/values\/Posts!/);
    assert.equal(calls[1].init.headers && (calls[1].init.headers as any).Authorization, "Bearer fake-access-token");
    assert.equal(JSON.stringify(result).includes("fake-access-token"), false);
    await assert.rejects(() => runGoogleSheetsOperation(
      { operation: "read", spreadsheet_id: "sheet_id-123456", range: "Posts!A:Z" },
      async () => new Response("x".repeat(1_000_001))
    ), /exceeded the 1 MB limit/);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    else process.env.GOOGLE_SERVICE_ACCOUNT_JSON = previous;
    clearGoogleSheetsTokenCache();
  }
});

test("Google Sheets Append interpolates safely, validates rows, and reports update counts", async () => {
  const previous = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = serviceAccountEnv();
  clearGoogleSheetsTokenCache();
  let appendBody: any;
  let appendUrl = "";
  let sheetCalls = 0;
  const fetcher: typeof fetch = async (input: any, init: any = {}) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") return jsonResponse({ access_token: "append-token", expires_in: 3600 });
    appendUrl = url;
    sheetCalls++;
    appendBody = JSON.parse(String(init.body));
    return jsonResponse({ updates: { updatedRange: "Posts!A3:C3", updatedRows: 1, updatedCells: 3 } });
  };
  try {
    const result = await runGoogleSheetsOperation({
      operation: "append",
      spreadsheet_id: "sheet_id-123456",
      range: "Posts!A:C",
      values: [["AI launch", "New model", 0.94]],
    }, fetcher);
    assert.equal(sheetCalls, 1);
    assert.deepEqual(appendBody.values, [["AI launch", "New model", 0.94]]);
    assert.match(appendUrl, /valueInputOption=RAW/); // Telegram text that starts with '=' remains plain data, not a formula
    assert.equal(result.updated_rows, 1);
    assert.equal(result.range, "Posts!A3:C3");
    await assert.rejects(() => runGoogleSheetsOperation({ operation: "append", spreadsheet_id: "sheet_id-123456", range: "Posts!A:C", values: [[{ formula: "=IMPORTXML(...)" }]] }, fetcher), /must be text, a number/);
    await assert.rejects(() => runGoogleSheetsOperation({ operation: "read", spreadsheet_id: "https://attacker.example/sheet_id-123456", range: "A1" }, fetcher), /Spreadsheet ID/);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    else process.env.GOOGLE_SERVICE_ACCOUNT_JSON = previous;
    clearGoogleSheetsTokenCache();
  }
});
