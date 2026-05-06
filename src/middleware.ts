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

function clearAuthCookie(res: NextResponse): NextResponse {
  res.cookies.set(env.AUTH_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const token = req.cookies.get(env.AUTH_SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;
  const tokenInvalid = Boolean(token) && !session;

  if (pathname === "/") {
    const url = req.nextUrl.clone();
    url.pathname = session ? DEFAULT_AUTHED_REDIRECT : DEFAULT_UNAUTHED_REDIRECT;
    url.search = "";
    const res = NextResponse.redirect(url);
    return tokenInvalid ? clearAuthCookie(res) : res;
  }

  if (isProtected(pathname) && !session) {
    const url = req.nextUrl.clone();
    url.pathname = DEFAULT_UNAUTHED_REDIRECT;
    url.searchParams.set("redirectTo", pathname + search);
    const res = NextResponse.redirect(url);
    return tokenInvalid ? clearAuthCookie(res) : res;
  }

  if (isAuthOnly(pathname) && session) {
    const url = req.nextUrl.clone();
    url.pathname = DEFAULT_AUTHED_REDIRECT;
    url.search = "";
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  return tokenInvalid ? clearAuthCookie(res) : res;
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
