import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  // `q` runs ensureSchema (DDL + seed) first, so `db: ok` also proves the
  // schema is applied and seeded. Errors are collapsed to a status only —
  // this endpoint is public and must not leak SQL details.
  let db = "ok";
  try {
    await q("SELECT 1 AS ok");
  } catch {
    db = "error";
  }
  return Response.json({
    ok: true,
    admin_password_default: !process.env.ADMIN_PASSWORD,
    db,
  });
}
