import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import { env } from "@/config/env";

const COOKIE_NAME = env.AUTH_SESSION_COOKIE;

type CookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  expires?: Date;
  maxAge?: number;
};

function baseOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
}

export function readSessionCookie(req: NextRequest): string | undefined {
  return req.cookies.get(COOKIE_NAME)?.value;
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date,
): void {
  res.cookies.set(COOKIE_NAME, token, { ...baseOptions(), expires: expiresAt });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(COOKIE_NAME, "", { ...baseOptions(), maxAge: 0 });
}

export { COOKIE_NAME };
