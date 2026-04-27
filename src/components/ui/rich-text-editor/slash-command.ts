import { Extension, type Range } from "@tiptap/core";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";

import type { SlashItem } from "./slash-menu";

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
        ...this.options.suggestion,
      }),
    ];
  },
});
