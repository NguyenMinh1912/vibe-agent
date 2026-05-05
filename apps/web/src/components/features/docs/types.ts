export type DocPage = {
  id: string;
  title: string;
  emoji: string;
  /** Raw markdown source for the page body. */
  content: string;
  /** Repo-relative path to the markdown file (null for index-less folders). */
  mdPath: string | null;
  children: DocPage[];
};

/**
 * Set when the docs workspace is rendering an issue's worktree contents
 * for editing. `null` means read-only view of the project's main repo.
 */
export type EditContext = {
  issueId: string;
  issueKey: string;
  issueTitle: string;
};
