import type { SuggestionOptions } from "@tiptap/suggestion";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";

import { SlashCommand } from "./slash-command";
import type { SlashItem } from "./slash-menu";

type Options = {
  placeholder?: string;
  suggestion?: Pick<
    SuggestionOptions<SlashItem>,
    "items" | "render"
  >;
};

export function buildExtensions({ placeholder, suggestion }: Options) {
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
      showOnlyCurrent: false,
    }),
    TaskList.configure({ HTMLAttributes: { class: "rte-task-list" } }),
    TaskItem.configure({
      nested: true,
      HTMLAttributes: { class: "rte-task-item" },
    }),
    ...(suggestion ? [SlashCommand.configure({ suggestion })] : []),
  ];
}
