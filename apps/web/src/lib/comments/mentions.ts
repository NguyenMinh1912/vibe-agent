// Parse `@<agent-name>` mentions out of a comment body. The handle is the
// run of characters after `@` that look like an identifier — letters,
// digits, underscore, dot, dash. Mentions only count when preceded by
// whitespace or start-of-string so we don't pick up email addresses.

const MENTION_RE = /(^|\s)@([A-Za-z0-9_.-]+)/g;

export type ParsedMentions = {
  // Lower-cased unique handles in first-seen order.
  handles: string[];
  // Original content with all mentions stripped (one space collapse). Used
  // as the message forwarded to an existing agent session.
  contentWithoutMentions: string;
};

export function parseMentions(content: string): ParsedMentions {
  const seen = new Set<string>();
  const handles: string[] = [];
  let m: RegExpExecArray | null;
  MENTION_RE.lastIndex = 0;
  while ((m = MENTION_RE.exec(content)) !== null) {
    const handle = m[2]!.toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      handles.push(handle);
    }
  }

  const stripped = content
    .replace(MENTION_RE, (_match, lead: string) => lead)
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return { handles, contentWithoutMentions: stripped };
}
