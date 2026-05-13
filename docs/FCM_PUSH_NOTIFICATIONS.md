# FCM Push Notifications

Browser push delivery uses **Firebase Cloud Messaging (FCM)** as a second
notification channel alongside the existing in-app WebSocket. When a user
has at least one registered device, notifications also reach them when
the app tab is closed.

The integration is **off by default** — without FCM credentials the
channel skips registration and the system falls back to WebSocket-only.

## How it fits together

```
Browser                           apps/web                       Firebase
─────────                         ────────                       ─────────
firebase-messaging-sw.js (1) ◀─── /firebase-messaging-sw.js
firebase getToken()           ──▶ POST /api/v1/push-tokens ───▶  user_devices
                                                                    table
issue/comment/session event
  └─ notification.service     ──▶ fcm-channel.deliver()        ──▶ Admin SDK
                                    loads active tokens             sendEachForMulticast
                                    revokes dead ones               (HTTP/2)
                                                                    │
                                                                    ▼
                                                              device receives push
                                                              click → focus / open URL
```

1. The service worker is served by a Next.js route at
   [`/firebase-messaging-sw.js`](../apps/web/src/app/firebase-messaging-sw.js/route.ts),
   not a static file — so each environment's Firebase config is injected
   at request time rather than baked into the build.

## Set up Firebase (per environment)

Use a **separate Firebase project for each environment** (dev, staging,
prod) so pushes never cross environments.

1. Create the Firebase project — https://console.firebase.google.com/.
2. **Web config:** Project settings → General → "Your apps" → add a Web
   app → copy the config object.
3. **VAPID key:** Project settings → Cloud Messaging → Web Push
   certificates → "Generate key pair" → copy the public key.
4. **Service account:** Project settings → Service accounts → "Generate
   new private key" → save the JSON file (server-only secret).

Then fill the three env vars (see
[`apps/web/.env.example`](../apps/web/.env.example) for the exact keys):

```bash
NEXT_PUBLIC_FIREBASE_CONFIG='{"apiKey":"…","authDomain":"…","projectId":"…","storageBucket":"…","messagingSenderId":"…","appId":"…"}'
NEXT_PUBLIC_FIREBASE_VAPID_KEY=B…
FCM_SERVICE_ACCOUNT_JSON_B64=$(base64 -w0 service-account.json)
```

Restart the app. On boot the FCM channel auto-registers if all three
values parse; otherwise it logs a warning and stays disabled.

## How users opt in

The notification bell panel shows an "Enable" CTA when:

- FCM is configured in the environment, **and**
- The browser supports notifications, **and**
- The user hasn't yet granted or denied permission for this origin.

Clicking it triggers the browser permission prompt and, on success,
POSTs the resulting token to `/api/v1/push-tokens`. The token is stored
in the `user_devices` table and stays valid until:

- The user signs out (the auth provider calls `DELETE
  /api/v1/push-tokens` to revoke every active token for the user).
- Firebase reports the token as expired or unregistered during a send
  (the FCM channel automatically marks it `revokedAt` so future
  dispatches skip it).

We **never auto-prompt** on cold page load — Chrome auto-blocks origins
that do this, so the CTA is gated behind an explicit click.

## Foreground vs. background

- **Background (tab closed / minimized):** the service worker shows the
  OS toast and routes clicks to the right page using the same
  `notificationHref()` helper that drives the in-app bell.
- **Foreground (tab open):** the client SDK's `onMessage` listener is
  registered as a no-op so the FCM toast is suppressed — the WebSocket
  channel has already shown the same notification in the bell, and we
  don't want users to see it twice.

## Adding a new notification type

The FCM channel is type-agnostic — it pulls title/body/link from the
existing `NotificationDTO`, so a new entry in `notificationTypeEnum`
(see `apps/web/src/lib/db/schema/notifications.ts`) automatically gets
push delivery once registered through the dispatcher. If the new type
needs a different title or body, extend `buildTitle` / `buildBody` in
[`fcm-channel.ts`](../apps/web/src/server/notifications/channels/fcm-channel.ts).

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| FCM channel never registers, no errors | One of the three env vars is missing or malformed. Check server logs for `[fcm] Failed to parse FCM_SERVICE_ACCOUNT_JSON_B64`. |
| `getToken()` returns null but permission is granted | Browser doesn't support FCM (Safari < 16.4, all in-app browsers), VAPID key missing, or the SW failed to register. |
| Notifications arrive twice (toast + in-app) | The foreground `onMessage` listener didn't attach. Confirm `usePushNotifications` is mounted (it lives in the notification panel). |
| `notification.unread_count` stops updating | Unrelated to FCM — the FCM channel only handles delivery; the bell badge is driven by the WebSocket channel. |
