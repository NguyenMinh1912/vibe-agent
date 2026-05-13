"use client";

import { useCallback, useEffect, useState } from "react";

import {
  ApiClientError,
  registerPushTokenRequest,
  revokePushTokenRequest,
} from "@/lib/api-client";
import {
  isFirebaseConfigured,
  onForegroundMessage,
  requestFcmToken,
} from "@/lib/firebase/client";

type PermissionState = "default" | "granted" | "denied" | "unsupported";

function readPermission(): PermissionState {
  if (typeof window === "undefined") return "default";
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

// Drives the "Enable browser push" CTA in the notification panel. The
// hook never asks for permission until `enable()` is called — Chrome's
// prompt-on-load heuristics auto-block sites that prompt unprompted.
//
// Lazy initializers are safe here: the hook only mounts inside the
// notification panel, which is rendered after the user opens the bell
// dropdown — well past hydration, so the initial value can read
// browser-only globals without causing a mismatch.
export function usePushNotifications() {
  const [supported] = useState<boolean>(() => isFirebaseConfigured());
  const [permission, setPermission] = useState<PermissionState>(() =>
    readPermission(),
  );
  const [enabling, setEnabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Foreground-message listener so we can swallow the OS toast that
  // FCM would otherwise display — the WebSocket channel already shows
  // the same notification through the bell. The handler is intentionally
  // a no-op; we register it so FCM doesn't fall back to the default.
  useEffect(() => {
    if (!supported || permission !== "granted") return;
    let unsub: (() => void) | undefined;
    void onForegroundMessage(() => {
      // Intentionally empty — see comment above.
    }).then((fn) => {
      unsub = fn;
    });
    return () => unsub?.();
  }, [supported, permission]);

  const enable = useCallback(async () => {
    if (enabling) return;
    setEnabling(true);
    setError(null);
    try {
      const token = await requestFcmToken();
      setPermission(readPermission());
      if (!token) {
        // Either the user denied permission or the browser doesn't
        // support FCM — the permission state above already reflects
        // that; no error to surface.
        return;
      }
      await registerPushTokenRequest({
        token,
        platform: "web",
        userAgent:
          typeof navigator !== "undefined"
            ? navigator.userAgent.slice(0, 512)
            : undefined,
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to enable notifications",
      );
    } finally {
      setEnabling(false);
    }
  }, [enabling]);

  const disable = useCallback(async () => {
    try {
      await revokePushTokenRequest();
    } catch {
      // Best-effort — the next sign-in will overwrite the token anyway.
    }
  }, []);

  return {
    supported,
    permission,
    enabling,
    error,
    enable,
    disable,
  };
}
