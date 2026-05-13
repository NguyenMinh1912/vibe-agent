import "server-only";

import { registerChannel } from "../notification.dispatcher";
import { fcmChannel } from "./fcm-channel";
import { isFcmConfigured } from "./fcm-admin";
import { websocketChannel } from "./websocket-channel";

// Built-in channel registry. Imported at module load so the dispatcher
// has every channel available before the first notification is created.
let registered = false;

export function ensureChannelsRegistered(): void {
  if (registered) return;
  registerChannel(websocketChannel);
  // FCM only joins the registry when credentials are configured —
  // otherwise the dispatcher would mark every target as failed for
  // installs that never opted into push.
  if (isFcmConfigured()) {
    registerChannel(fcmChannel);
  }
  registered = true;
}

ensureChannelsRegistered();
