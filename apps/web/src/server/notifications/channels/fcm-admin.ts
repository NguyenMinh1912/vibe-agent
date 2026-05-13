import "server-only";

import { env } from "@/config/env";

import type { App } from "firebase-admin/app";
import type { Messaging } from "firebase-admin/messaging";

type AdminBundle = { app: App; messaging: Messaging };

// Lazy singleton: we don't initialize firebase-admin at module load
// because the channel registration also needs to gracefully skip when
// FCM credentials aren't configured. Using a Promise so concurrent first
// callers share one init.
let cached: Promise<AdminBundle | null> | null = null;

export function isFcmConfigured(): boolean {
  return Boolean(env.FCM_SERVICE_ACCOUNT_JSON_B64);
}

export async function getFcmMessaging(): Promise<Messaging | null> {
  if (!isFcmConfigured()) return null;
  if (!cached) cached = initAdmin();
  const bundle = await cached;
  return bundle?.messaging ?? null;
}

async function initAdmin(): Promise<AdminBundle | null> {
  const raw = env.FCM_SERVICE_ACCOUNT_JSON_B64;
  if (!raw) return null;

  const credential = parseServiceAccount(raw);
  if (!credential) return null;

  const adminApp = await import("firebase-admin/app");
  const adminMessaging = await import("firebase-admin/messaging");

  // Reuse the singleton app across HMR cycles in dev; firebase-admin's
  // initializeApp throws if the default app already exists.
  const existing = adminApp.getApps()[0];
  const app =
    existing ??
    adminApp.initializeApp({
      credential: adminApp.cert(credential),
    });

  return { app, messaging: adminMessaging.getMessaging(app) };
}

type ServiceAccountFields = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

function parseServiceAccount(b64: string): ServiceAccountFields | null {
  try {
    const json = Buffer.from(b64, "base64").toString("utf8");
    const obj = JSON.parse(json) as Record<string, unknown>;
    const projectId = obj.project_id;
    const clientEmail = obj.client_email;
    const privateKey = obj.private_key;
    if (
      typeof projectId !== "string" ||
      typeof clientEmail !== "string" ||
      typeof privateKey !== "string"
    ) {
      console.warn(
        "[fcm] FCM_SERVICE_ACCOUNT_JSON_B64 is missing required fields (project_id, client_email, private_key)",
      );
      return null;
    }
    return { projectId, clientEmail, privateKey };
  } catch (err) {
    console.warn("[fcm] Failed to parse FCM_SERVICE_ACCOUNT_JSON_B64:", err);
    return null;
  }
}
