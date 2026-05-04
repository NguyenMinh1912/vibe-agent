import type { DocPage } from "./types";

export const MOCK_DOC_PAGES: DocPage[] = [
  {
    id: "getting-started",
    title: "Getting started",
    emoji: "📘",
    content: `
      <h1>Getting started</h1>
      <p>Welcome to your project docs. This space is a Notion-style scratchpad for everything that doesn't belong in an issue: onboarding notes, runbooks, design decisions, and team rituals.</p>
      <h2>What lives here</h2>
      <ul>
        <li><strong>Setup guides</strong> — how a new teammate gets the repo running locally.</li>
        <li><strong>Decision records</strong> — why we chose what we chose.</li>
        <li><strong>Runbooks</strong> — what to do when things break.</li>
      </ul>
      <p>Click any page on the left, or use the <em>+</em> button to start a new one.</p>
    `,
    children: [
      {
        id: "quickstart",
        title: "Quickstart",
        emoji: "🚀",
        content: `
          <h1>Quickstart</h1>
          <p>Five-minute path to a running dev environment.</p>
          <ol>
            <li>Clone the repo.</li>
            <li>Run <code>pnpm install</code>.</li>
            <li>Copy <code>.env.example</code> to <code>.env</code>.</li>
            <li>Run <code>pnpm dev</code>.</li>
          </ol>
        `,
        children: [],
      },
      {
        id: "configuration",
        title: "Configuration",
        emoji: "⚙️",
        content: `
          <h1>Configuration</h1>
          <p>Environment variables, feature flags, and where to put them.</p>
          <ul>
            <li><code>DATABASE_URL</code> — Postgres connection string.</li>
            <li><code>NEXTAUTH_SECRET</code> — auth signing secret.</li>
          </ul>
        `,
        children: [],
      },
    ],
  },
  {
    id: "architecture",
    title: "Architecture",
    emoji: "🏛️",
    content: `
      <h1>Architecture</h1>
      <p>How the pieces fit together. Sessions live inside per-issue worktrees, streamed to the browser via PTY over WebSocket.</p>
      <blockquote>The shortest summary fits on a napkin. Anything longer than this page belongs in its own sub-page.</blockquote>
    `,
    children: [
      {
        id: "data-model",
        title: "Data model",
        emoji: "🗂️",
        content: `
          <h1>Data model</h1>
          <p>Project → Issues → Sessions. One worktree per issue, shared by all of that issue's sessions.</p>
        `,
        children: [],
      },
      {
        id: "session-lifecycle",
        title: "Session lifecycle",
        emoji: "🔄",
        content: `
          <h1>Session lifecycle</h1>
          <p>From <em>pending</em> to <em>done</em> and everything in between.</p>
        `,
        children: [],
      },
    ],
  },
  {
    id: "team-rituals",
    title: "Team rituals",
    emoji: "🤝",
    content: `
      <h1>Team rituals</h1>
      <p>Standups, retros, and how we run them.</p>
    `,
    children: [],
  },
  {
    id: "runbooks",
    title: "Runbooks",
    emoji: "🚨",
    content: `
      <h1>Runbooks</h1>
      <p>Step-by-step recovery guides for the things that break at 3am.</p>
    `,
    children: [
      {
        id: "db-restore",
        title: "Restoring the database",
        emoji: "💾",
        content: `
          <h1>Restoring the database</h1>
          <p>Snapshot rotation lives in S3; the most recent hourly is always within 60 minutes.</p>
        `,
        children: [],
      },
    ],
  },
];
