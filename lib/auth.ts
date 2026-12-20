/** Stateless HMAC session tokens — works with Authorization header (primary,
 *  survives third-party cookie blocking) and cookies (fallback). */

import { createHmac, timingSafeEqual } from "crypto";
import { config } from "./config";

const SESSION_TTL = 60 * 60 * 24 * 14; // 14 days

function sign(payload: string): string {
  return createHmac("sha256", config.secretKey).update(payload).digest("hex");
}

export function issueSession(): string {
  const nonce = require("crypto").randomBytes(8).toString("hex");
  const exp = String(Math.floor(Date.now() / 1000) + SESSION_TTL);
  return `${exp}.${nonce}.${sign(`${exp}.${nonce}`)}`;
}

export function validSession(token: string | null | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  const expected = sign(`${exp}.${nonce}`);
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  } catch {
    return false;
  }
  const expN = Number(exp);
  return Number.isFinite(expN) && expN * 1000 > Date.now();
}

/** Extract the session token from a Request (Bearer header → X-Session-Token → cookie). */
export function extractToken(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const tok = auth.slice(7).trim();
    if (tok) return tok;
  }
  const headerTok = req.headers.get("x-session-token");
  if (headerTok) return headerTok;
  const cookie = req.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)sb_session=([^;]+)/);
  return m ? m[1] : null;
}

export function isAuthorized(req: Request): boolean {
  return validSession(extractToken(req));
}

/** Route-handler guard: returns a 401 Response when unauthorized. */
export function requireAuth(req: Request): Response | null {
  return isAuthorized(req) ? null : Response.json({ detail: "unauthorized" }, { status: 401 });
}

export function loginCookie(token: string): string {
  return `sb_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL}`;
}

export function logoutCookie(): string {
  return "sb_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}
