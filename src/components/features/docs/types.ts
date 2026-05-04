export type DocPage = {
  id: string;
  title: string;
  emoji: string;
  /** Tiptap-style HTML for the page body. */
  content: string;
  children: DocPage[];
};
