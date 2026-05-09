import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import { env } from "@/config/env";
import { signPayload, verifySignature } from "@/server/security/crypto";

const COOKIE_NAME = "gh_oauth_state";
const MAX_AGE_SECONDS = 10 * 60;

export type StateCookiePayload = {
  projectId: string;
  csrf: string;
  returnTo: string;
  expiresAt: number;
};

function encode(payload: StateCookiePayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signPayload(body);
  return `${body}.${sig}`;
}

function decode(value: string): StateCookiePayload | null {
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  if (!verifySignature(body, sig)) return null;
  try {
    const json = Buffer.from(body, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as StateCookiePayload;
    if (
      typeof parsed.projectId !== "string" ||
      typeof parsed.csrf !== "string" ||
      typeof parsed.returnTo !== "string" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }
    if (parsed.expiresAt < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStateCookie(
  res: NextResponse,
  payload: StateCookiePayload,
): void {
  res.cookies.set(COOKIE_NAME, encode(payload), {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export function readStateCookie(req: NextRequest): StateCookiePayload | null {
  const raw = req.cookies.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  return decode(raw);
}

export function clearStateCookie(res: NextResponse): void {
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
