import {
  BrowseFolderRequestSchema,
  PROTOCOL_VERSION,
} from "@vibe/host-protocol";

import { browseFolder } from "./filesystem/browse";

/**
 * Each handler validates its own `params` shape (the transport hands
 * over the raw decoded JSON) and returns a JSON-serialisable result.
 * Thrown errors are wrapped into structured `rpc-result` failure
 * frames by the caller.
 *
 * Method names use dot notation (`<module>.<action>`) and mirror the
 * existing HTTP routes one-to-one so M2 can port each one with a
 * minimal diff on both sides of the wire.
 */
export type MethodHandler = (params: unknown) => Promise<unknown> | unknown;

export const methods: Record<string, MethodHandler> = {
  health: () => ({
    ok: true as const,
    version: PROTOCOL_VERSION,
    name: "vibe-agent",
  }),

  "filesystem.browse": async (params) => {
    const input = BrowseFolderRequestSchema.parse(params);
    return browseFolder(input);
  },
};
