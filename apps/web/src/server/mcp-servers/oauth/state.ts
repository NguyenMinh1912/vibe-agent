import "server-only";

import { randomBytes } from "node:crypto";

import type { NextRequest, NextResponse } from "next/server";

import { env } from "@/config/env";
import { signPayload, verifySignature } from "@/server/security/crypto";

// Short-lived cookie that ties an in-flight OAuth authorize call to its
// callback. We keep the PKCE verifier here (not in the DB) because the
// state is per-attempt, never reused, and tied to a single browser.
const COOKIE_NAME = "mcp_oauth_state";
const MAX_AGE_SECONDS = 10 * 60;

export type McpOAuthStatePayload = {
  serverId: string;
  userId: string;
  codeVerifier: string;
  csrf: string;
  returnTo: string;
  expiresAt: number;
};

function encode(payload: McpOAuthStatePayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signPayload(body);
  return `${body}.${sig}`;
}

function decode(value: string): McpOAuthStatePayload | null {
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  if (!verifySignature(body, sig)) return null;
  try {
    const json = Buffer.from(body, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as McpOAuthStatePayload;
    if (
      typeof parsed.serverId !== "string" ||
      typeof parsed.userId !== "string" ||
      typeof parsed.codeVerifier !== "string" ||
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

export function buildMcpOAuthStatePayload(args: {
  serverId: string;
  userId: string;
  codeVerifier: string;
  returnTo: string;
}): { payload: McpOAuthStatePayload; csrf: string } {
  const csrf = randomBytes(16).toString("base64url");
  return {
    csrf,
    payload: {
      serverId: args.serverId,
      userId: args.userId,
      codeVerifier: args.codeVerifier,
      csrf,
      returnTo: args.returnTo,
      expiresAt: Date.now() + MAX_AGE_SECONDS * 1000,
    },
  };
}

export function setMcpOAuthStateCookie(
  res: NextResponse,
  payload: McpOAuthStatePayload,
): void {
  res.cookies.set(COOKIE_NAME, encode(payload), {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export function readMcpOAuthStateCookie(
  req: NextRequest,
): McpOAuthStatePayload | null {
  const raw = req.cookies.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  return decode(raw);
}

export function clearMcpOAuthStateCookie(res: NextResponse): void {
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

// Helper for the start endpoint: the route hands back JSON (it doesn't
// own the redirect), so it returns the encoded cookie value and lets
// `NextResponse.json` set the cookie via headers.
export function encodeMcpOAuthStateCookieValue(
  payload: McpOAuthStatePayload,
): string {
  return encode(payload);
}

export const MCP_OAUTH_STATE_COOKIE_NAME = COOKIE_NAME;
export const MCP_OAUTH_STATE_MAX_AGE_SECONDS = MAX_AGE_SECONDS;
