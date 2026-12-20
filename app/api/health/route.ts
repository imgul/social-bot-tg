export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ok: true, admin_password_default: !process.env.ADMIN_PASSWORD });
}
