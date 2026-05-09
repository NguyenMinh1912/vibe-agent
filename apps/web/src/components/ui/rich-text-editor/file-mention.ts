import { mergeAttributes, Node } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";

// Unique key so this Suggestion plugin doesn't collide with the slash
// command's Suggestion plugin (ProseMirror rejects two plugins sharing
// the same key with "Adding different instances of a keyed plugin").
const FileMentionPluginKey = new PluginKey("fileMentionSuggestion");

export type FileMentionItem = {
  /** Path relative to the project's repo root, with forward slashes. */
  path: string;
  /** File basename — what's shown by default in the menu's title row. */
  name: string;
};

type FileMentionOptions = {
  HTMLAttributes: Record<string, unknown>;
  /**
   * When omitted, FileMention is loaded as a parse-only node (so stored
   * HTML still renders) but `@` is not turned into a suggestion trigger.
   */
  suggestion: Omit<SuggestionOptions<FileMentionItem>, "editor"> | null;
};

/**
 * Inline atomic node rendered as `#<full-path>`. The full repo-relative
 * path is stored in `data-file-path` so consumers (the agent reading the
 * issue HTML) can recover the exact file the user meant, not just a
 * display label. Triggered by `#` rather than `@` so it doesn't collide
 * with `@<handle>` user/agent mentions.
 */
export const FileMention = Node.create<FileMentionOptions>({
  name: "fileMention",

  group: "inline",
  inline: true,
  selectable: false,
  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: null,
    };
  },

  addAttributes() {
    return {
      path: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-file-path"),
        renderHTML: (attrs) =>
          attrs.path ? { "data-file-path": String(attrs.path) } : {},
      },
      name: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-file-name"),
        renderHTML: (attrs) =>
          attrs.name ? { "data-file-name": String(attrs.name) } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-file-mention]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const path = node.attrs.path as string | null;
    const display = path ?? "";
    return [
      "span",
      mergeAttributes(
        { "data-file-mention": "", class: "rte-file-mention" },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
      `#${display}`,
    ];
  },

  renderText({ node }) {
    const path = node.attrs.path as string | null;
    return path ? `#${path}` : "#";
  },

  addProseMirrorPlugins() {
    const suggestion = this.options.suggestion;
    if (!suggestion) return [];
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: FileMentionPluginKey,
        char: "#",
        allowSpaces: false,
        startOfLine: false,
        command: ({ editor, range, props }) => {
          // Replace the `#query` trigger range with an atomic mention
          // node, plus a trailing space so the cursor escapes the atom
          // and the user can keep typing.
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              {
                type: "fileMention",
                attrs: { path: props.path, name: props.name },
              },
              { type: "text", text: " " },
            ])
            .run();
        },
        ...suggestion,
      }),
    ];
  },
});
