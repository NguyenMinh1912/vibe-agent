import "server-only";

// `@xterm/headless` and `@xterm/addon-serialize` are CommonJS that set
// `__esModule` with *named* exports and no `default`. Import as a namespace
// and fall back from `.default` to the namespace itself so the interop works
// under both the web bundler (which may synthesize a `default`) and the
// host's/web server's esbuild/tsx runtime (where `.default` is undefined).
import * as xtermAddonSerializeNs from "@xterm/addon-serialize";
import * as xtermHeadlessNs from "@xterm/headless";

import type { OutputSubscription } from "./types";

const xtermHeadless =
  (xtermHeadlessNs as { default?: typeof xtermHeadlessNs }).default ??
  xtermHeadlessNs;
const xtermAddonSerialize =
  (xtermAddonSerializeNs as { default?: typeof xtermAddonSerializeNs })
    .default ?? xtermAddonSerializeNs;

const { Terminal } = xtermHeadless;
const { SerializeAddon } = xtermAddonSerialize;

/**
 * A headless xterm that mirrors a PTY's current screen. Every PTY chunk
 * is fed here (in addition to the log sink) so a client that subscribes
 * — or reconnects — can be handed a serialized snapshot of the current
 * frame plus the live tail, instead of replaying the entire byte history
 * (which corrupts an interactive TUI, since its cursor-addressed redraws
 * no longer match a freshly-rebuilt screen).
 *
 * Scrollback is capped so memory stays bounded regardless of session
 * length — unlike the ever-growing log file the old `tail -c +1` path
 * replayed on every connect.
 */
export interface ScreenMirror {
  /** Feed one PTY output chunk: parse into the mirror and fan out live. */
  write(data: string): void;
  /** Track PTY size so the snapshot serializes at the rendered size. */
  resize(cols: number, rows: number): void;
  /** Attach a live listener; see `OutputSubscription` for the contract. */
  subscribe(listener: (chunk: string) => void): OutputSubscription;
  /** Free the headless terminal and drop all subscribers. */
  dispose(): void;
}

const SCROLLBACK_LINES = 1000;

export function createScreenMirror(cols: number, rows: number): ScreenMirror {
  const term = new Terminal({
    cols,
    rows,
    scrollback: SCROLLBACK_LINES,
    allowProposedApi: true,
  });
  const serializer = new SerializeAddon();
  term.loadAddon(serializer);

  const subscribers = new Set<(chunk: string) => void>();
  let disposed = false;

  return {
    write(data) {
      if (disposed) return;
      term.write(data);
      for (const fn of subscribers) fn(data);
    },
    resize(c, r) {
      if (disposed) return;
      try {
        term.resize(c, r);
      } catch {
        // xterm rejects non-positive dims; ignore.
      }
    },
    subscribe(listener) {
      // Buffer chunks that arrive after registration until the snapshot
      // has been flushed and sent, so the listener observes the exact
      // order snapshot → live with no overlap (the snapshot already
      // contains everything written before it).
      let ready = false;
      const buffered: string[] = [];
      const wrapped = (chunk: string) => {
        if (ready) listener(chunk);
        else buffered.push(chunk);
      };
      subscribers.add(wrapped);

      return {
        snapshot: () =>
          new Promise<string>((resolve) => {
            if (disposed) return resolve("");
            // The empty write's callback fires once the parser has
            // consumed everything queued before it — i.e. every chunk
            // written prior to this call, but none of the post-register
            // chunks queued after. Serializing there gives an exact cut.
            term.write("", () => resolve(serializer.serialize()));
          }),
        goLive() {
          ready = true;
          const pending = buffered.splice(0);
          for (const chunk of pending) listener(chunk);
        },
        unsubscribe() {
          subscribers.delete(wrapped);
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      subscribers.clear();
      try {
        term.dispose();
      } catch {
        // ignore
      }
    },
  };
}
