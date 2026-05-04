import { Extension, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";

import type { SlashItem } from "./slash-menu";

// Distinct key so this Suggestion plugin coexists with other Suggestion
// instances (e.g. the file-mention `@` picker) — ProseMirror rejects two
// plugins sharing the same key with "Adding different instances of a
// keyed plugin".
const SlashCommandPluginKey = new PluginKey("slashCommandSuggestion");

type SlashCommandOptions = {
  suggestion: Omit<SuggestionOptions<SlashItem>, "editor">;
};

export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: "slashCommand",

  addOptions() {
    return {
      suggestion: {
        char: "/",
        startOfLine: false,
        allowSpaces: false,
        command: ({
          editor,
          range,
          props,
        }: {
          editor: import("@tiptap/core").Editor;
          range: Range;
          props: SlashItem;
        }) => {
          props.command({ editor, range });
        },
      } as Omit<SuggestionOptions<SlashItem>, "editor">,
    };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: SlashCommandPluginKey,
        ...this.options.suggestion,
      }),
    ];
  },
});
