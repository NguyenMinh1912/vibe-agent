// Agent mentions in a comment body.
//
// New mentions are stored as an ID-bearing wire token so resolution is
// unambiguous even when two agents share a display name (or names that would
// slugify the same, e.g. "a a" vs "a-a"):
//
//   [@Display Name](agent:<uuid>)
//
// The token renders as a `@Display Name` chip and resolves by the embedded
// agent id, never by name. For backward-compatibility we still recognise the
// older bare `@handle` form (a slug of the agent name) and resolve it by slug
// — see `agentMentionHandle` and `findAgentsByNames`.

// `[@Name](agent:<uuid>)`. The display name is everything up to the closing
// `]` (so it may contain spaces); the id is a standard UUID.
const AGENT_MENTION_TOKEN_RE =
  /\[@([^\]]+)\]\(agent:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)/g;

// Legacy bare `@<handle>`: the run of identifier-ish characters after `@`.
// Only counts at start-of-string or after whitespace so we don't pick up
// email addresses.
const LEGACY_HANDLE_RE = /(^|\s)@([A-Za-z0-9_.-]+)/g;

export type AgentMention = {
  // Agent UUID, lower-cased.
  id: string;
  // Display name carried in the token (for not-found notices / display).
  name: string;
};

export type ParsedMentions = {
  // Token mentions resolved by id — authoritative. Unique by id, first-seen
  // order.
  mentions: AgentMention[];
  // Legacy bare `@handle` slugs (lower-cased, unique, first-seen order) that
  // weren't part of a token. Resolved by slug for backward-compatibility.
  handles: string[];
  // Original content with all mentions (tokens + bare handles) stripped and
  // whitespace collapsed. Used as the message forwarded to an agent session.
  contentWithoutMentions: string;
};

// Build the wire token stored in a comment for an agent mention. The display
// name is sanitised so it can't break the `[...]` link-text syntax; only the
// id is used for resolution.
export function encodeAgentMention(name: string, id: string): string {
  const safe = name.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim() || "agent";
  return `[@${safe}](agent:${id})`;
}

// Slugify an agent name into its legacy mention handle: lower-cased with each
// run of whitespace collapsed to a dash. Kept as the single source of truth
// for resolving the older bare `@Software-Engineer` form. Keep it in sync
// with the SQL equivalent in `findAgentsByNames`.
export function agentMentionHandle(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

export type MentionSegment =
  | { type: "text"; text: string }
  | { type: "mention"; id: string; name: string };

// Split a string into plain-text and agent-mention-token segments, in order.
// Used to hydrate the comment editor (token → chip) and to render mention
// chips. Text between/around tokens is returned verbatim.
export function splitAgentMentions(text: string): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  AGENT_MENTION_TOKEN_RE.lastIndex = 0;
  while ((m = AGENT_MENTION_TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      segments.push({ type: "text", text: text.slice(last, m.index) });
    }
    segments.push({ type: "mention", id: m[2]!.toLowerCase(), name: m[1]!.trim() });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    segments.push({ type: "text", text: text.slice(last) });
  }
  return segments;
}

// Replace mention tokens with their readable `@Name` form, leaving the rest
// of the text untouched. Used when forwarding a comment verbatim to an agent
// session so the prompt stays human-readable instead of carrying raw tokens.
export function renderMentionTokensAsText(content: string): string {
  return splitAgentMentions(content)
    .map((seg) => (seg.type === "mention" ? `@${seg.name}` : seg.text))
    .join("");
}

export function parseMentions(content: string): ParsedMentions {
  const mentions: AgentMention[] = [];
  const seenIds = new Set<string>();
  let m: RegExpExecArray | null;
  AGENT_MENTION_TOKEN_RE.lastIndex = 0;
  while ((m = AGENT_MENTION_TOKEN_RE.exec(content)) !== null) {
    const name = m[1]!.trim();
    const id = m[2]!.toLowerCase();
    if (!seenIds.has(id)) {
      seenIds.add(id);
      mentions.push({ id, name });
    }
  }

  // Strip tokens before scanning for legacy handles so the `@Name` inside a
  // token isn't mistaken for a separate bare handle.
  const withoutTokens = content.replace(AGENT_MENTION_TOKEN_RE, " ");

  const handles: string[] = [];
  const seenHandles = new Set<string>();
  LEGACY_HANDLE_RE.lastIndex = 0;
  while ((m = LEGACY_HANDLE_RE.exec(withoutTokens)) !== null) {
    const handle = m[2]!.toLowerCase();
    if (!seenHandles.has(handle)) {
      seenHandles.add(handle);
      handles.push(handle);
    }
  }

  const contentWithoutMentions = withoutTokens
    .replace(LEGACY_HANDLE_RE, (_match, lead: string) => lead)
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return { mentions, handles, contentWithoutMentions };
}
