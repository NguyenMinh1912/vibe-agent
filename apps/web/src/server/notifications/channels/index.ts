import "server-only";

import { registerChannel } from "../notification.dispatcher";
import { websocketChannel } from "./websocket-channel";

// Built-in channel registry. Imported at module load so the dispatcher
// has every channel available before the first notification is created.
let registered = false;

export function ensureChannelsRegistered(): void {
  if (registered) return;
  registerChannel(websocketChannel);
  registered = true;
}

ensureChannelsRegistered();
