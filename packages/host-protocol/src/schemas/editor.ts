import { z } from "zod";

export const OpenEditorRequestSchema = z.object({
  /** Absolute path on the host the editor should open. */
  path: z.string().min(1),
  /**
   * If set, the host returns a `vscode-remote://` URL pointing at this SSH
   * host instead of spawning `code` locally. The user's local VS Code
   * resolves the URL via the Remote-SSH extension.
   */
  sshHost: z.string().nullish(),
});
export type OpenEditorRequest = z.infer<typeof OpenEditorRequestSchema>;

export const OpenEditorResponseSchema = z.object({
  /**
   * `vscode-remote://...` URL for the client to navigate to, or `null`
   * when `code` was spawned directly on the host.
   */
  url: z.string().nullable(),
});
export type OpenEditorResponse = z.infer<typeof OpenEditorResponseSchema>;
