# Folder Structure

This document is the single source of truth for where things go in this
repository. Keep it in sync with `CLAUDE.md`. When in doubt, re-read this file
before creating a new file or directory.

## Goals

- Keep `app/` focused on routing — no stray components or helpers.
- Separate **presentation** (`components/`) from **logic/infra** (`lib/`, `server/`).
- Group feature-specific UI under `components/features/<feature>/` so a
  feature can be understood by reading one directory.
- Prefer the `@/…` absolute import alias for anything outside the current
  directory.

## Top-level layout

```
vibe-agent/
├── docs/                    # Human-facing project docs (including this file)
├── drizzle/                 # Generated Drizzle migration files
├── public/                  # Static assets served as-is
└── src/
    ├── app/                 # Next.js App Router — routes, layouts, API handlers
    ├── components/          # Reusable React components
    ├── config/              # App-wide constants, env parsing, feature flags
    ├── hooks/               # Cross-feature custom React hooks
    ├── lib/                 # Cross-cutting utilities safe for any runtime
    ├── server/              # Server-only modules (never imported by client code)
    └── types/               # Shared TypeScript types
```

## `src/app/` — routing only

Only these files belong directly inside a route segment:

- `page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`
- `route.ts` (for API handlers)
- `template.tsx`, `default.tsx`, `opengraph-image.*`, `icon.*`, `favicon.ico`
- `globals.css` (root only)

Anything else — including page-specific components, hooks, or helpers —
lives outside `app/`, under `components/` or `lib/`. Route files should
stay thin and mostly compose components.

### Route groups

Use `(groupName)` parentheses to organize routes without affecting URLs:

```
src/app/
├── (dashboard)/             # Authenticated application shell
│   ├── layout.tsx
│   ├── page.tsx             # Kanban / list view
│   ├── projects/[id]/page.tsx
│   └── issues/[id]/page.tsx
├── (marketing)/             # Public / unauthenticated pages
├── api/                     # Route handlers, grouped by resource
│   ├── projects/route.ts
│   ├── issues/route.ts
│   └── sessions/
│       ├── route.ts
│       └── [id]/stream/route.ts
├── layout.tsx               # Root layout
├── page.tsx                 # Root landing
├── globals.css
└── favicon.ico
```

## `src/components/`

```
src/components/
├── ui/                      # shadcn/ui primitives — do not edit casually
├── layout/                  # App chrome: header, sidebar, shell layouts
└── features/                # Feature-scoped components
    ├── issues/              # Issue card, issue form, kanban column…
    ├── projects/
    ├── sessions/            # Session list, session card, session panel
    └── terminal/            # xterm.js wrapper + helpers
```

Rules:

- `ui/` is owned by shadcn. Add a new primitive via `pnpm dlx shadcn add <name>`
  rather than hand-writing one.
- `layout/` holds components used across many routes (header, sidebar,
  theme toggle, etc.).
- `features/<name>/` holds UI tied to one domain concept. If a component
  is used by two features, lift it to `components/` (or `ui/` if truly
  generic).
- One component per file. Name the file in `kebab-case.tsx`; export the
  component as `PascalCase`.
- Co-locate feature-specific hooks/utilities/types inside the feature
  folder only when they are *purely* used by that feature's components.
  Cross-feature logic goes to `src/lib/` or `src/hooks/`.

## `src/lib/` — runtime-agnostic utilities

Modules here must be safe to import from **either** server or client code
(no `fs`, no `node-pty`, no `process.env` reads outside a guarded helper).
If a module is server-only, put it in `src/server/` instead.

```
src/lib/
├── api/                     # Route-handler toolkit — see docs/API_ARCHITECTURE.md
├── db/                      # Drizzle schema + client (schema.ts, index.ts)
├── sessions/                # Pure session helpers shared across runtimes
├── validations/             # Zod schemas (request/response shapes)
└── utils.ts                 # cn(), formatters, etc.
```

> API route conventions (response envelope, error codes, validation, auth)
> live in [`API_ARCHITECTURE.md`](./API_ARCHITECTURE.md).

## `src/server/` — server-only code

Anything that spawns processes, touches the filesystem, or holds
in-memory state the client must not see.

```
src/server/
├── sessions/
│   ├── pty.ts               # node-pty spawn/attach helpers
│   ├── worktree.ts          # git worktree create/remove
│   └── manager.ts           # in-memory session registry
└── …
```

Add `import "server-only";` at the top of each file as a safety rail — it
will make the build fail loudly if a client component imports it.

## `src/hooks/`

Shared, feature-agnostic custom hooks (e.g. `use-media-query`,
`use-debounced-value`). Feature-specific hooks live inside
`components/features/<feature>/` next to the components that use them.

## `src/types/`

Shared TypeScript types used by multiple features (e.g. API envelopes,
discriminated unions for entity status). Feature-local types live with
the feature.

## `src/config/`

App-wide constants, env variable parsing (e.g. via `zod`), and feature
flags. Nothing in here should import from `components/` or `app/`.

## Naming conventions

| Thing              | Convention         | Example                       |
| ------------------ | ------------------ | ----------------------------- |
| Directory          | `kebab-case`       | `components/features/issues/` |
| React component    | `PascalCase.tsx`   | `IssueCard` in `issue-card.tsx` |
| Non-component file | `kebab-case.ts`    | `use-session-stream.ts`       |
| Hook               | `use-…`            | `useSessionStream`            |
| Zod schema         | `<name>-schema.ts` | `issue-schema.ts`             |
| Type-only file     | `<name>.types.ts`  | `session.types.ts`            |

## Imports

- Use the `@/…` alias for anything **outside** the current directory.
- Use relative imports (`./`, `../`) only for siblings inside the same
  feature folder.
- Never import from `src/server/` in a client component.

## When adding something new, ask:

1. Is it a **route**? → `src/app/…`
2. Is it a **UI piece tied to a feature**? →
   `src/components/features/<feature>/`
3. Is it **reusable UI** or **app chrome**? → `src/components/ui/` or
   `src/components/layout/`
4. Is it **logic** that runs on the client or both? → `src/lib/…`
5. Is it **server-only** (fs, pty, process)? → `src/server/…`
6. Is it a **hook**, a **type**, or a **constant** used across features?
   → `src/hooks/`, `src/types/`, `src/config/`
