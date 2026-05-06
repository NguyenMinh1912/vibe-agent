import type { SuggestionOptions } from "@tiptap/suggestion";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";

import { FileMention, type FileMentionItem } from "./file-mention";
import { SlashCommand } from "./slash-command";
import type { SlashItem } from "./slash-menu";

type Options = {
  placeholder?: string;
  slashSuggestion?: Pick<SuggestionOptions<SlashItem>, "items" | "render">;
  fileMentionSuggestion?: Pick<
    SuggestionOptions<FileMentionItem>,
    "items" | "render"
  >;
  /**
   * When true, only the focused empty block shows its placeholder hint —
   * Notion-style. Defaults to false (every empty block shows the hint),
   * which matches the inline issue-description editor.
   */
  placeholderOnlyCurrent?: boolean;
};

export function buildExtensions({
  placeholder,
  slashSuggestion,
  fileMentionSuggestion,
  placeholderOnlyCurrent = false,
}: Options) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: { HTMLAttributes: { class: "rte-code-block" } },
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { class: "rte-link", rel: "noopener noreferrer" },
      },
    }),
    Placeholder.configure({
      placeholder: ({ node }) => {
        if (node.type.name === "heading") return `Heading ${node.attrs.level}`;
        return placeholder ?? "Write something… (press / for commands)";
      },
      showOnlyCurrent: placeholderOnlyCurrent,
    }),
    TaskList.configure({ HTMLAttributes: { class: "rte-task-list" } }),
    TaskItem.configure({
      nested: true,
      HTMLAttributes: { class: "rte-task-item" },
    }),
    // FileMention is always loaded so existing `data-file-mention` spans
    // in stored HTML render correctly even when the editor is read-only
    // (no projectId, no live suggestion).
    FileMention.configure(
      fileMentionSuggestion ? { suggestion: fileMentionSuggestion } : {},
    ),
    ...(slashSuggestion ? [SlashCommand.configure({ suggestion: slashSuggestion })] : []),
  ];
}
