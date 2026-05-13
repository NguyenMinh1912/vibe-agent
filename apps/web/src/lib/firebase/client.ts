"use client";

import type { FirebaseApp } from "firebase/app";
import type { Messaging } from "firebase/messaging";

import { parseFirebaseClientConfig } from "./config";

// `NEXT_PUBLIC_*` reads are inlined by Next at build, so destructuring it
// once at module load is fine even though `env.ts` is server-only.
const rawConfig = process.env.NEXT_PUBLIC_FIREBASE_CONFIG;
const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;

export function isFirebaseConfigured(): boolean {
  return Boolean(parseFirebaseClientConfig(rawConfig) && vapidKey);
}

// The service worker that Firebase uses for background messages. The
// path matches our dynamic route at `/firebase-messaging-sw.js` (which
// serves a templated SW with the same config inlined).
const SW_URL = "/firebase-messaging-sw.js";

let appPromise: Promise<FirebaseApp | null> | null = null;
let messagingPromise: Promise<Messaging | null> | null = null;

async function getApp(): Promise<FirebaseApp | null> {
  if (!appPromise) appPromise = initApp();
  return appPromise;
}

async function initApp(): Promise<FirebaseApp | null> {
  const config = parseFirebaseClientConfig(rawConfig);
  if (!config) return null;
  const mod = await import("firebase/app");
  // Reuse the singleton if the module is hot-reloaded.
  const existing = mod.getApps()[0];
  return existing ?? mod.initializeApp(config);
}

export async function getFirebaseMessaging(): Promise<Messaging | null> {
  if (typeof window === "undefined") return null;
  if (!messagingPromise) messagingPromise = initMessaging();
  return messagingPromise;
}

async function initMessaging(): Promise<Messaging | null> {
  const app = await getApp();
  if (!app) return null;
  const mod = await import("firebase/messaging");
  const supported = await mod.isSupported().catch(() => false);
  if (!supported) return null;
  return mod.getMessaging(app);
}

// Requests notification permission (if not yet granted/denied) and
// returns an FCM registration token for this browser. Resolves to null
// when the user denies permission, the browser doesn't support FCM, or
// configuration is missing — callers should treat null as "no push".
export async function requestFcmToken(): Promise<string | null> {
  if (!isFirebaseConfigured()) return null;
  if (typeof window === "undefined") return null;
  if (!("Notification" in window)) return null;
  if (!("serviceWorker" in navigator)) return null;
  if (!vapidKey) return null;

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") return null;

  const messaging = await getFirebaseMessaging();
  if (!messaging) return null;

  // Reuse the existing registration if the SW is already installed
  // (otherwise `getToken` registers `/firebase-messaging-sw.js` at the
  // root scope itself).
  const swReg = await navigator.serviceWorker.register(SW_URL, {
    scope: "/",
  });
  await navigator.serviceWorker.ready;

  const mod = await import("firebase/messaging");
  return mod.getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: swReg,
  });
}

// Foreground push listener. We deliberately do not call
// `registration.showNotification(...)` here — the WebSocket channel
// already drives the in-app bell/toast, so doubling up would surface
// the same notification twice.
export async function onForegroundMessage(
  handler: (payload: unknown) => void,
): Promise<() => void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return () => undefined;
  const mod = await import("firebase/messaging");
  return mod.onMessage(messaging, handler);
}
