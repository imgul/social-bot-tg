import { issueSession, loginCookie } from "@/lib/auth";
import { config } from "@/lib/config";

export async function POST(req: Request) {
  let password = "";
  try {
    const body = await req.json();
    password = String(body.password ?? "");
  } catch {
    return Response.json({ detail: "invalid body" }, { status: 400 });
  }
  const expected = Buffer.from(config.adminPassword);
  const given = Buffer.from(password);
  const ok = expected.length === given.length && (await import("crypto")).timingSafeEqual(expected, given);
  if (!ok) return Response.json({ detail: "invalid password" }, { status: 401 });

  const token = issueSession();
  return Response.json(
    { ok: true, token },
    { headers: { "Set-Cookie": loginCookie(token) } }
  );
}
