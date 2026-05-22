# VIBE-201: Improve Issue Git Diff — Commit Selection Feature

## Overview

Allow users to browse branch commits and select one or more commits to scope the diff view. When nothing is selected the diff falls back to the existing "all branch changes vs fork-point" behaviour.

---

## 1. User Stories

| # | Story |
|---|-------|
| 1 | As a user I can see a list of commits made on this issue's branch |
| 2 | As a user I can click a commit to see only the diff introduced by that commit |
| 3 | As a user I can select multiple commits and see the combined diff |
| 4 | As a user I can clear my selection to see the full branch diff (default) |
| 5 | As a user on mobile I can pick commits via a dedicated sheet/tab |

---

## 2. UI/UX Design

### 2.1 Desktop Layout — 3-Column

The dialog uses three independently resizable columns.

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│  Git Diff — my-feature-branch                        [2 commits selected] [Clear] │
├────────────────────┬──────────────────────┬───────────────────────────────────────┤
│  COL 1 – COMMITS   │  COL 2 – FILES       │  COL 3 – DIFF VIEWER                  │
│  (resizable ~22%)  │  (resizable ~22%)    │  (resizable ~56%)                     │
│                    │                      │                                       │
│  Commits (3)       │  Files (4)  +17 −4   │  src/components/Foo.tsx    +12 −3     │
│  ─────────────────  │  ─────────────────   │  ───────────────────────────────────  │
│                    │  src/                │  @@ -1,5 +1,14 @@                     │
│  ☑ abc1234         │  ├ components/      │   import React from 'react'            │
│    Fix login bug   │  │  └ Foo.tsx  ●    │  +import { auth } from '@/lib/auth'    │
│    John D. · 2h    │  └ lib/            │  +                                    │
│                    │     └ auth.ts       │  +export function Foo() {              │
│  ☑ def5678         │                    │  …                                    │
│    Add auth guard  │                    │                                       │
│    John D. · 5h    │                    │  src/lib/auth.ts            +5  −1     │
│                    │                    │  ───────────────────────────────────  │
│  ☐ ghi9012         │                    │  @@ -3,7 +3,11 @@                     │
│    Initial scaffold│                    │  …                                    │
│    Jane S. · 1d    │                    │                                       │
└────────────────────┴──────────────────────┴───────────────────────────────────────┘
```

**Column 1 — Commits** (~22% default, min 180 px):
- Section header: `Commits (N)` + `Select all` / `Clear` action links (right-aligned, shown contextually)
- Scrollable list of commits, newest-first
- Each item: checkbox + short SHA + message + author + relative time (see anatomy below)

**Column 2 — Files** (~22% default, min 160 px):
- Section header: `Files (N)` + total `+additions −deletions`
- Existing `FileTree` component, unchanged
- File list updates whenever commit selection changes

**Column 3 — Diff Viewer** (~56% default, min 350 px):
- Existing scrollable diff panel with all `DiffFileBlock` components
- Unchanged behaviour; content updates when commit selection changes

**Resizable handles:** uses the existing `ResizablePanelGroup` / `ResizablePanel` / `ResizableHandle` primitives already in the codebase. Auto-save layout ID so column widths persist per-user across sessions.

---

**Commit list item anatomy:**
```
┌─────────────────────────────────────────────┐
│ ☑  abc1234  Fix login bug             2h ago │
│             John Doe                         │
└─────────────────────────────────────────────┘
```
- **Checkbox** — multi-select; clicking the row (outside checkbox) also toggles
- **Short SHA** — 7 chars, `font-mono text-xs text-muted-foreground`
- **Commit message** — truncated to one line; full message shown in tooltip on hover
- **Author name** — `text-xs text-muted-foreground`
- **Relative time** — right-aligned, `text-xs text-muted-foreground`
- **Selected row** — `bg-accent` background; left border accent stripe `border-l-2 border-primary`

**Header badge:** When ≥1 commit is selected, a small pill `2 commits selected` appears in the dialog header next to the branch name. A `✕ Clear` button beside it resets to all-changes mode.

---

### 2.2 Mobile Layout

Three columns collapse to a **single-pane view** with a bottom navigation bar. Users tap through three screens sequentially: Commits → Files → Diff.

```
┌──────────────────────────┐
│  Git Diff  [✕]           │
│  my-feature-branch       │
│  2 commits selected      │
├──────────────────────────┤
│                          │
│  ☑  abc1234              │
│     Fix login bug        │
│     John D. · 2h ago     │
│                          │
│  ☑  def5678              │
│     Add auth guard       │
│     John D. · 5h ago     │
│                          │
│  ☐  ghi9012              │
│     Initial scaffold     │
│     Jane S. · 1d ago     │
│                          │
├──────────────────────────┤
│ [Commits ☑2] [Files 4] [Diff] │
└──────────────────────────┘
```

- **Bottom tab bar** with three tabs: `Commits`, `Files`, `Diff`
- Badge on `Commits` tab shows selected count when > 0
- `Files` and `Diff` tabs animate in from the right (slide transition)
- Existing sheet-based UX is replaced by this tab bar for the 3-column context

---

### 2.3 Interaction States

| State | What the user sees |
|---|---|
| **Default (no commits selected)** | All branch changes vs fork-point (current behaviour). Header: `All changes`. Commit list: all items unchecked. |
| **Single commit selected** | Diff = `git show <sha>` for that commit. Header: `1 commit selected`. |
| **Multiple commits selected** | Diff = combined diff across selected SHAs (sorted oldest→newest). Header: `N commits selected`. |
| **All commits selected** | Same as single selection of entire branch, visually same as default. Header shows `N commits selected`. |
| **Loading new selection** | Skeleton shimmer replaces file tree and diff panels; commit list remains interactive. |
| **No changes in selection** | "No file changes in selected commits" empty state in diff panel. |
| **Commit list loading** | Skeleton rows (3 items) while fetching commit list. |
| **Error fetching commits** | Inline error below the commit list header with a retry button; file diff continues to show. |

---

### 2.4 Visual Cues

- **Selected commits** — row background `bg-accent`, checkbox filled
- **Commit SHA** — monospace font, muted color
- **Commit message** — normal weight, truncated with `…`
- **Author + timestamp** — `text-muted-foreground text-xs`
- **"All changes" pill** (default mode) — replaces the commit list header text with `Showing all branch changes` in a subtle `bg-muted` pill
- **Transition** — diff panel fades (opacity transition ~150 ms) when switching commit selection to signal new data loading

---

### 2.5 Keyboard / Accessibility

| Key | Action |
|---|---|
| `↑` / `↓` in commit list | Move focus between commits |
| `Space` | Toggle checkbox of focused commit |
| `Escape` | Clear selection (if any) |
| `Shift+Click` | Range-select commits between last clicked and current |

---

## 3. Backend / API Design

### 3.1 New endpoint — Commit List

```
GET /api/v1/issues/:id/commits
```

**Response:**
```jsonc
{
  "commits": [
    {
      "sha": "abc1234f…",        // full SHA
      "shortSha": "abc1234",     // 7 chars
      "message": "Fix login bug",
      "author": "John Doe",
      "authorEmail": "john@example.com",
      "timestamp": "2026-05-22T10:00:00Z"
    }
  ]
}
```

Ordered **newest first** (same as `git log`).  
Limit: 50 commits (pageable in a future iteration).  
Scope: commits reachable from `HEAD` but not from the fork-point (same base ref used by the diff endpoint).

**Host-side implementation sketch:**
```
git log --pretty=format:"%H|%s|%an|%ae|%aI" <forkPoint>..HEAD
```

### 3.2 Extend Diff endpoint

```
GET /api/v1/issues/:id/diff?commits=sha1,sha2
```

- **No `commits` param** → existing behaviour (diff entire branch vs fork-point)
- **One SHA** → `git show <sha> --name-status --numstat --unified=3`
- **Multiple SHAs** → `git diff <oldest>^ <newest>` (covering the range, inclusive; if non-contiguous, merge results client-side or server-side)

> **Contiguous vs non-contiguous selection:**  
> For contiguous ranges (consecutive commits), use `git diff A^ B`.  
> For non-contiguous selections, compute diff per-commit and merge the file lists, de-duplicating by path and summing additions/deletions. The patch is computed per-commit and concatenated.

---

## 4. Component Architecture

```
GitDiffContent (existing, extended)
  ├── ResizablePanelGroup (3-column, desktop)
  │     ├── ResizablePanel col-1 — CommitList (NEW)
  │     │     ├── CommitListItem (NEW)
  │     │     └── "All changes" empty-selection pill
  │     ├── ResizableHandle
  │     ├── ResizablePanel col-2 — FileTree (existing, unchanged)
  │     ├── ResizableHandle
  │     └── ResizablePanel col-3 — DiffViewer (existing scrollable list of DiffFileBlock)
  └── MobileTabView (mobile, replaces Sheet)
        ├── Tab: CommitList
        ├── Tab: FileTree
        └── Tab: DiffViewer
```

### New state in `GitDiffContent`

```typescript
selectedCommits: string[]   // list of SHAs in selection order
commits: CommitDTO[] | null // fetched commit list
commitsLoading: boolean
commitsError: string | null
```

### `CommitList` props

```typescript
interface CommitListProps {
  commits: CommitDTO[];
  selectedShas: string[];
  loading: boolean;
  error: string | null;
  onToggle: (sha: string) => void;
  onClearAll: () => void;
}
```

---

## 5. Data Flow

```
[Mount]
  → fetchCommits() → GET /issues/:id/commits
  → fetchDiff()    → GET /issues/:id/diff          (no param → all changes)

[User selects commit(s)]
  → setSelectedCommits([sha1, sha2, …])
  → fetchDiff()    → GET /issues/:id/diff?commits=sha1,sha2
  → update file tree + diff panels

[User clears selection]
  → setSelectedCommits([])
  → fetchDiff()    → GET /issues/:id/diff          (revert to all changes)
```

**Polling:** The existing 2-second diff poll is suspended while a specific commit selection is active (those diffs are static). It resumes when the user clears the selection. Commit list is fetched once on open and re-fetched when the dialog is re-opened (no polling needed).

---

## 6. Implementation Steps

### Phase 1 — Backend (Host)
1. Add `git.commits` RPC in `apps/host/src/agent-rpc.ts`
2. Implement `getCommits(worktreePath, forkPoint)` in `apps/host/src/diff.ts`
3. Extend `GetDiffRequest` schema to accept optional `commits: string[]`
4. Implement filtered diff logic for single/multi commit in `apps/host/src/diff.ts`

### Phase 2 — Web Service Layer
1. Add `getIssueCommits(issueId)` to `HostClient` protocol
2. Implement in `ws-rpc.ts` and `in-process.ts`
3. Add `GET /api/v1/issues/[id]/commits` route
4. Extend `GET /api/v1/issues/[id]/diff` route to accept `?commits=` query param

### Phase 3 — Frontend
1. Add `CommitDTO` type to `lib/validations/issue-schema.ts`
2. Add `getIssueCommitsRequest(issueId)` to `lib/api-client/issues.ts`
3. Extend `getIssueDiffRequest` to accept optional `commits` param
4. Create `CommitList` and `CommitListItem` components under `features/issues/git-diff/`
5. Update `GitDiffContent` to:
   - Add commit state + fetch
   - Migrate from 2-column to **3-column `ResizablePanelGroup`**
   - Render `CommitList` in Column 1
   - Render `FileTree` in Column 2 (unchanged component)
   - Render `DiffViewer` (existing scroll container) in Column 3
   - Pass `selectedCommits` into diff fetch
   - Show selection badge + Clear button in dialog header
   - Pause/resume polling based on selection state
6. Update mobile layout to replace Sheet-based nav with **3-tab bottom nav**

### Phase 4 — Polish
1. Loading skeletons for commit list
2. Keyboard navigation (↑/↓/Space)
3. Shift+click range selection
4. Tooltips for truncated commit messages
5. Empty states for zero-commit branches

---

## 7. Open Questions / Future Considerations

| Question | Decision |
|---|---|
| Should we paginate commits beyond 50? | Not in V1; add "Load more" later |
| Non-contiguous commit diff — server-side merge vs client-side? | Server-side merge (less data over the wire) |
| Should commit list show CI/build status badges? | Out of scope for V1 |
| Diff for merge commits? | Show only changes introduced (use `git show --first-parent`) |
| Persist commit selection across dialog open/close? | No — always reset to "all changes" on open |

---

*Plan authored for VIBE-201 · 2026-05-22*
