/**
 * The command name to print in user-facing hints.
 *
 * install.sh sets `VIBE_CLI_NAME` on the generated launcher to the command it
 * wired onto PATH (e.g. `vibe`, or `node <path>/cli.js` when not linked) so the
 * guidance matches how this machine was actually set up. Inside the dev
 * workspace it's unset and we fall back to `pnpm vibe`.
 */
export function cliName(): string {
  return process.env.VIBE_CLI_NAME?.trim() || "pnpm vibe";
}
