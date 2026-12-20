import { isAuthorized } from "@/lib/auth";

export async function GET(req: Request) {
  return Response.json({ authorized: isAuthorized(req) });
}
