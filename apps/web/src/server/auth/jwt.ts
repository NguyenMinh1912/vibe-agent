import "server-only";

import { jwtVerify, SignJWT } from "jose";

import { env } from "@/config/env";

import type { UserRole } from "./session";

const ISSUER = "vibe-agent";
const AUDIENCE = "vibe-agent:web";

export type JwtPayload = {
  sub: string;
  email: string;
  role: UserRole;
};

let cachedKey: Uint8Array | null = null;

function getSecretKey(): Uint8Array {
  if (cachedKey) return cachedKey;
  const secret = env.AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "AUTH_SECRET is not set. Add a 32+ char secret to your environment.",
    );
  }
  cachedKey = new TextEncoder().encode(secret);
  return cachedKey;
}

export async function signSessionToken(
  payload: JwtPayload,
  ttlSeconds: number,
): Promise<{ token: string; expiresAt: Date }> {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;
  const token = await new SignJWT({ email: payload.email, role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(getSecretKey());
  return { token, expiresAt: new Date(exp * 1000) };
}

export async function verifySessionToken(
  token: string,
): Promise<{ payload: JwtPayload; expiresAt: Date } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (!payload.sub || typeof payload.email !== "string") return null;
    const role = payload.role === "admin" ? "admin" : "member";
    const exp = typeof payload.exp === "number" ? payload.exp : 0;
    return {
      payload: { sub: payload.sub, email: payload.email, role },
      expiresAt: new Date(exp * 1000),
    };
  } catch {
    return null;
  }
}
