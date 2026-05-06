import { NextResponse, type NextRequest } from "next/server";

import { handler, ok } from "@/lib/api";
import { clearSessionCookie } from "@/server/auth";

export const POST = handler(async () => {
  const res = ok({ success: true });
  clearSessionCookie(res);
  return res;
});

export async function GET(req: NextRequest) {
  const next = req.nextUrl.searchParams.get("redirectTo");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//")
    ? next
    : "/login";
  const url = new URL(safeNext, req.url);
  const res = NextResponse.redirect(url);
  clearSessionCookie(res);
  return res;
}
