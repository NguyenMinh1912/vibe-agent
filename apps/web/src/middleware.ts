import { NextResponse, type NextRequest } from "next/server";

import { env } from "@/config/env";
import { verifySessionToken } from "@/server/auth/jwt";

const PROTECTED_PREFIXES = ["/home", "/projects", "/issues"];
const AUTH_ONLY_PATHS = ["/login", "/register"];
const DEFAULT_AUTHED_REDIRECT = "/home";
const DEFAULT_UNAUTHED_REDIRECT = "/login";

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

function isAuthOnly(pathname: string): boolean {
  return AUTH_ONLY_PATHS.includes(pathname);
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const token = req.cookies.get(env.AUTH_SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (pathname === "/") {
    // Authenticated users go straight to the app; logged-out visitors see the
    // public marketing/welcome page rendered at "/". The welcome page also
    // lives at the isolated "/welcome" route (deliberately omitted from the
    // matcher below) so authenticated users can still view it without being
    // redirected to the dashboard.
    if (session) {
      const url = req.nextUrl.clone();
      url.pathname = DEFAULT_AUTHED_REDIRECT;
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (isProtected(pathname) && !session) {
    const url = req.nextUrl.clone();
    url.pathname = DEFAULT_UNAUTHED_REDIRECT;
    url.searchParams.set("redirectTo", pathname + search);
    return NextResponse.redirect(url);
  }

  if (isAuthOnly(pathname) && session) {
    const url = req.nextUrl.clone();
    url.pathname = DEFAULT_AUTHED_REDIRECT;
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/home/:path*",
    "/projects/:path*",
    "/issues/:path*",
    "/login",
    "/register",
  ],
};
