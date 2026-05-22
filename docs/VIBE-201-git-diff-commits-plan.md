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

### 2.1 Desktop Layout

```
┌────────────────────────────────────────────────────────────────────────┐
│  Git Diff — my-feature-branch           [2 commits selected] [✕ Clear] │
├──────────────────────────┬─────────────────────────────────────────────┤
│  LEFT PANEL (resizable)  │  RIGHT PANEL — Diff Viewer                  │
│  ┌────────────────────┐  │                                             │
│  │ COMMITS  (3)       │  │  ┌─────────────────────────────────────┐   │
│  │ ──────────────────  │  │  │ src/components/Foo.tsx     +12 -3   │   │
│  │ ☑ abc1234  2h ago  │  │  │ @@ -1,5 +1,14 @@                   │   │
│  │   Fix login bug    │  │  │  …                                  │   │
│  │ ☑ def5678  5h ago  │  │  │                                     │   │
│  │   Add auth guard   │  │  └─────────────────────────────────────┘   │
│  │ ☐ ghi9012  1d ago  │  │                                             │
│  │   Initial scaffold │  │  ┌─────────────────────────────────────┐   │
│  └────────────────────┘  │  │ src/lib/auth.ts             +5  -1   │   │
│  ┌────────────────────┐  │  │ @@ …                                │   │
│  │ FILES  (4)         │  │  └─────────────────────────────────────┘   │
│  │ ── src/            │  │                                             │
│  │    components/     │  │                                             │
│  │    ├ Foo.tsx ●     │  │                                             │
│  │    lib/            │  │                                             │
│  │    ├ auth.ts       │  │                                             │
│  └────────────────────┘  │                                             │
└──────────────────────────┴─────────────────────────────────────────────┘
```

**Left panel split:**
- Top section — **Commit List** (fixed height ~220 px, scrollable if overflow)
- Resize handle between commit list and file tree
- Bottom section — **File Tree** (existing component, unchanged)

**Commit list item anatomy:**
```
[☑] [●] abc1234  Fix login bug                             2h ago
         John D.
```
- Checkbox (multi-select)
- Colored dot = commit status (green = has diff, grey = empty)
- Short SHA (7 chars, monospace)
- Commit message (truncated to one line, full message on hover tooltip)
- Author initial/avatar (future; initial for now)
- Relative time

**Header badge:** When ≥1 commit is selected, a small badge `N commits selected` appears in the dialog header next to the branch name. A `Clear` button resets to "all changes" mode.

---

### 2.2 Mobile Layout

The existing mobile layout uses a **Sheet** for the file tree and a top nav for file switching. We extend this with a **two-tab sheet**:

```
Sheet header:
  [Commits (2 ☑)]   [Files (4)]

Commits tab:
  ┌───────────────────────────────┐
  │ ☑  abc1234  Fix login bug     │
  │         John D. · 2h ago      │
  ├───────────────────────────────┤
  │ ☑  def5678  Add auth guard    │
  │         John D. · 5h ago      │
  ├───────────────────────────────┤
  │ ☐  ghi9012  Initial scaffold  │
  │         Jane S. · 1d ago      │
  └───────────────────────────────┘
  [Done]

Files tab:
  (existing file list, unchanged)
```

Tab labels show the selection count for Commits and file count for Files.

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
  ├── CommitList (NEW)
  │     ├── CommitListItem (NEW)
  │     └── "All changes" empty-selection pill
  ├── FileTree (existing, unchanged)
  └── DiffFileBlock (existing, unchanged)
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
   - Render `CommitList` in the left panel (above file tree)
   - Pass `selectedCommits` into diff fetch
   - Show selection badge in header
   - Pause/resume polling based on selection state
6. Update mobile layout to add Commits tab in the file-picker Sheet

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
