# API Architecture

This is the single source of truth for how **Next.js App Router API routes**
are written in vibe-agent. Every new route must follow these rules. When in
doubt, re-read this file before creating a handler.

Companion docs:

- [`FOLDER_STRUCTURE.md`](./FOLDER_STRUCTURE.md) — where files live
- [`../CLAUDE.md`](../CLAUDE.md) — project overview

---

## 1. Principles

1. **Thin routes, fat services.** `route.ts` files orchestrate — they
   authenticate, validate, call a service, and shape a response. All
   business logic lives in `src/server/<domain>/` or `src/lib/<domain>/`.
2. **Parse, don't validate.** Every input (body, query, params, env) flows
   through a Zod schema at the boundary. Downstream code receives typed
   values — no `as any`, no manual `typeof` checks.
3. **One response envelope.** Success and failure shapes are fixed. The
   client never has to guess what a response looks like.
4. **Errors are data.** Throw `ApiError`; the wrapper serializes it. Never
   call `NextResponse.json(...)` with an error shape by hand.
5. **Server-only stays server-only.** Anything that touches the DB, fs,
   or secrets imports `"server-only"` and lives under `src/server/`.
6. **Versioned from day one.** Every route lives under `/api/v1/…`.

---

## 2. Folder layout

```
src/
├── app/api/
│   └── v1/                       # version prefix — bump on breaking changes
│       ├── health/route.ts       # example, no auth
│       ├── projects/
│       │   ├── route.ts          # GET /list, POST /create
│       │   └── [id]/
│       │       ├── route.ts      # GET/PATCH/DELETE one
│       │       └── issues/route.ts
│       ├── issues/[id]/route.ts
│       └── sessions/
│           ├── route.ts
│           └── [id]/
│               ├── route.ts
│               └── stream/route.ts   # SSE / WebSocket
│
├── lib/
│   ├── api/                      # route-handler toolkit (this doc)
│   │   ├── errors.ts             # ApiError, ErrorCode
│   │   ├── handler.ts            # handler() wrapper
│   │   ├── response.ts           # ok(), created(), fail(), noContent()
│   │   ├── validate.ts           # parseJson/Query/Params
│   │   ├── auth.ts               # requireSession, requireRole
│   │   └── index.ts              # barrel
│   └── validations/              # Zod schemas (shared between client+server)
│       ├── common.ts             # IdSchema, PaginationSchema, SortOrderSchema
│       ├── issue-schema.ts
│       └── project-schema.ts
│
├── server/                       # server-only modules
│   ├── auth/session.ts           # getSession() — plug in provider here
│   ├── issues/                   # DB access, domain logic
│   ├── projects/
│   └── sessions/
│
├── config/
│   └── env.ts                    # Zod-parsed process.env (server-only)
│
└── types/
    └── api.types.ts              # ApiResponse<T>, Paginated<T>, ApiMeta
```

Rules:

- **Route files are thin.** No SQL, no `fetch`, no `fs`. Call a service.
- **Services live in `src/server/<domain>/`.** They own DB access, external
  calls, and domain rules. They know nothing about `NextRequest`.
- **Zod schemas live in `src/lib/validations/`.** A client form and a
  server handler must import the same schema.
- **Types in `src/types/` are runtime-agnostic** — no `NextRequest` there.

---

## 3. Response envelope

All JSON responses use one of two shapes, defined in
[`src/types/api.types.ts`](../src/types/api.types.ts):

```ts
// Success
{ ok: true, data: T, meta?: { page, pageSize, total, ... } }

// Failure
{ ok: false, error: { code: string, message: string, details?: unknown } }
```

**Use the helpers** in `@/lib/api` — never build a response by hand:

| Helper         | Status | When                                  |
| -------------- | ------ | ------------------------------------- |
| `ok(data)`     | 200    | Default success                       |
| `created(x)`   | 201    | Resource creation (POST)              |
| `noContent()`  | 204    | Successful DELETE / no body           |
| `fail(err)`    | 4xx/5xx| Wraps an `ApiError` or unknown error  |

Pagination goes in `meta`:

```ts
return ok(items, { meta: { page, pageSize, total } });
```

---

## 4. Error handling

### Throw `ApiError`, never return one

```ts
import { ApiError, handler, ok } from "@/lib/api";

export const GET = handler(async (_req, { params }) => {
  const { id } = await params;
  const project = await findProject(id);
  if (!project) throw ApiError.notFound("Project not found");
  return ok(project);
});
```

### Error codes (stable contract — don't rename without a version bump)

| Code           | HTTP | When                                       |
| -------------- | ---- | ------------------------------------------ |
| `BAD_REQUEST`  | 400  | Malformed input the server can't parse     |
| `UNAUTHORIZED` | 401  | No / invalid session                       |
| `FORBIDDEN`    | 403  | Authed but not allowed                     |
| `NOT_FOUND`    | 404  | Resource missing                           |
| `CONFLICT`     | 409  | Unique constraint, version mismatch        |
| `UNPROCESSABLE`| 422  | Input parsed but failed semantic checks    |
| `RATE_LIMITED` | 429  | Too many requests                          |
| `INTERNAL`     | 500  | Anything else — details hidden from client |

### The wrapper

`handler()` catches everything, routes `ApiError` to `fail()`, and maps
unknown errors to a generic 500 (logging the real one in dev). **Wrap every
handler.** Never let an error escape a route.

---

## 5. Validation with Zod

All inputs are parsed at the route boundary.

```ts
// src/lib/validations/issue-schema.ts
import { z } from "zod";

export const CreateIssueSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
  priority: z.enum(["none", "low", "medium", "high", "urgent"]).default("none"),
});
export type CreateIssueInput = z.infer<typeof CreateIssueSchema>;
```

```ts
// src/app/api/v1/issues/route.ts
import { created, handler, parseJson } from "@/lib/api";
import { CreateIssueSchema } from "@/lib/validations/issue-schema";
import { createIssue } from "@/server/issues/service";

export const POST = handler(async (req) => {
  const input = await parseJson(req, CreateIssueSchema);
  const issue = await createIssue(input);
  return created(issue);
});
```

Parsers and the errors they throw:

| Parser                         | On failure                 |
| ------------------------------ | -------------------------- |
| `parseJson(req, schema)`       | `UNPROCESSABLE` (422)      |
| `parseQuery(req, schema)`      | `BAD_REQUEST` (400)        |
| `parseParams(params, schema)`  | `BAD_REQUEST` (400)        |

Conventions:

- **One schema per shape.** `CreateXSchema`, `UpdateXSchema`, `XQuerySchema`.
- **Coerce query/param primitives** with `z.coerce.number()` etc. —
  everything arrives as a string.
- **Reuse `common.ts`** (`IdSchema`, `PaginationSchema`, `SortOrderSchema`).
- **Derive types with `z.infer`** — never duplicate a TS type alongside a schema.
- **Same schema on client and server.** Import from `@/lib/validations/…`
  in forms to get free client-side validation.

---

## 6. Auth

Auth lives in two places:

- **Provider integration:** `src/server/auth/session.ts` — the `getSession()`
  stub. Plug in NextAuth / Clerk / Lucia / custom JWT here.
- **Route-level guards:** `@/lib/api/auth` — `requireSession`, `requireRole`.

```ts
import { handler, ok, requireSession } from "@/lib/api";

export const GET = handler(async (req) => {
  const session = await requireSession(req); // throws UNAUTHORIZED if missing
  return ok({ me: session.user });
});
```

```ts
import { handler, noContent, requireRole } from "@/lib/api";

export const DELETE = handler(async (req, { params }) => {
  await requireRole(req, ["admin"]); // throws FORBIDDEN otherwise
  const { id } = await params;
  await deleteProject(id);
  return noContent();
});
```

Rules:

- **Every mutating route is authenticated** unless it is explicitly public
  (webhooks, health). Add a comment saying so.
- **Authorization is per-resource.** After `requireSession`, verify the
  user can act on *this* row (owner, workspace member, etc.). Do it inside
  the service, not in the route.
- **Never trust `session.user.id` passed in the request body.** Take it
  from the session.

---

## 7. Writing a route — checklist

For every new `route.ts`:

1. It lives under `src/app/api/v1/<resource>/…`.
2. Export `GET` / `POST` / `PATCH` / `DELETE` wrapped in `handler()`.
3. Auth: call `requireSession` / `requireRole` unless the route is public.
4. Validate: `parseJson` / `parseQuery` / `parseParams` with a schema from
   `@/lib/validations/`.
5. Delegate: call a function in `src/server/<domain>/`. No DB / external
   calls inline.
6. Respond with `ok` / `created` / `noContent` — never `NextResponse.json`
   directly.
7. Errors: throw `ApiError.*`. Don't return a failure shape.

---

## 8. HTTP method conventions

| Method   | Purpose                                      | Success |
| -------- | -------------------------------------------- | ------- |
| `GET`    | Read. No side effects. Cacheable.            | 200     |
| `POST`   | Create, or "action" RPC (e.g. start session) | 201 / 200 |
| `PATCH`  | Partial update                               | 200     |
| `PUT`    | Full replacement (rare — prefer PATCH)       | 200     |
| `DELETE` | Remove                                       | 204     |

- Route segments are **resources** (nouns): `/api/v1/issues/[id]`.
- Actions that aren't CRUD go under a nested verb: `/sessions/[id]/stop`.
- Collection + item naming: `/projects` (list), `/projects/[id]` (one).

---

## 9. Environment variables

All env vars flow through [`src/config/env.ts`](../src/config/env.ts), which
is Zod-parsed at import time. A missing / malformed var throws at boot.

```ts
import { env } from "@/config/env";
// env.DATABASE_URL is typed as string | undefined
```

Rules:

- **Read env only through `env`.** Never `process.env.X` in app code.
- **Add new vars to the schema first**, then use them.
- **`server-only`** — `env.ts` starts with `import "server-only"` so it
  can't leak to the client.
- **Public vars** (need to reach the browser) use the `NEXT_PUBLIC_`
  prefix and live in a separate `publicEnv` object if/when added.

---

## 10. Streaming endpoints (SSE / WebSocket)

Session terminals stream via SSE or WebSocket. Those routes do **not** use
the JSON envelope — they return a `ReadableStream` or upgrade the connection.

Still required:

- Authenticate the request before opening the stream.
- Validate query/params with Zod.
- Wrap setup logic in `handler()` is not possible (response shape differs),
  so `try / catch` explicitly and return `fail(err)` on pre-stream errors.

Document each streaming endpoint in
[`src/app/api/v1/sessions/[id]/stream/route.ts`](../src/app/api/v1/sessions)
with an inline comment describing the wire format.

---

## 11. Anti-patterns (don't do this)

- ❌ `return NextResponse.json({ error: "..." }, { status: 400 })` — use `fail()`.
- ❌ `const body = await req.json() as MyType` — use `parseJson`.
- ❌ Business logic inside `route.ts` — move to `src/server/<domain>/`.
- ❌ Importing `src/server/…` from a client component.
- ❌ Reading `process.env.X` outside `config/env.ts`.
- ❌ `try { ... } catch (e) { console.error(e); return ... }` in every route
  — use `handler()` instead.
- ❌ Duplicating types that Zod can infer.
- ❌ Returning different shapes from the same endpoint (success paths must
  all produce the same `data` type).

---

## 12. Example: a complete resource

```ts
// src/lib/validations/project-schema.ts
import { z } from "zod";
export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  repoPath: z.string().min(1),
});
export const ListProjectsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
```

```ts
// src/server/projects/service.ts
import "server-only";
import type { CreateProjectInput } from "@/lib/validations/project-schema";

export async function listProjects(_q: { page: number; pageSize: number }) {
  // …drizzle query
}
export async function createProject(_input: CreateProjectInput) {
  // …drizzle insert
}
```

```ts
// src/app/api/v1/projects/route.ts
import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateProjectSchema,
  ListProjectsQuerySchema,
} from "@/lib/validations/project-schema";
import { createProject, listProjects } from "@/server/projects/service";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListProjectsQuerySchema);
  const { items, total } = await listProjects(q);
  return ok(items, { meta: { page: q.page, pageSize: q.pageSize, total } });
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateProjectSchema);
  const project = await createProject(input);
  return created(project);
});
```

That's the whole pattern. Read it, copy it, follow it.
