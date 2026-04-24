# DESIGN.md — vibe-agent frontend

This document describes the frontend design system and UI/UX principles for
vibe-agent. It is the source of truth for visual language, component behavior,
layout, and interaction patterns. The implementation lives in
[`src/components/ui`](src/components/ui) and [`src/app/globals.css`](src/app/globals.css).

vibe-agent is a Linear-style issue tracker with live Claude Code sessions
attached to each issue. The UI must feel **dense, fast, keyboard-first, and
quiet** — the same qualities that make Linear pleasant to live in for hours.

---

## 1. Design principles

1. **Calm, not decorative.** The UI fades into the background so the content
   (issues, sessions, terminal output) is the hero. No gradients, no drop
   shadows on flat surfaces, no decorative chrome.
2. **Dense by default.** Small type (`text-sm` 14px for body, `text-xs` 12px
   for metadata), 8px vertical rhythm, compact controls (`h-8` buttons).
   Optimized for a power user with many issues/sessions on screen.
3. **Keyboard-first.** Every common action has a shortcut. Shortcuts are
   surfaced inline with [`Kbd`](src/components/ui/kbd.tsx) and in tooltips.
   `⌘K` opens a command palette (to be added).
4. **Monochrome base, color as signal.** Neutrals carry 95% of the UI. Color
   is reserved for status, priority, accents, and destructive actions — never
   for ornament.
5. **State is visible, motion is subtle.** Transitions are 120–200ms,
   easing is linear or ease-out. Never animate anything > 300ms unless it is
   a deliberate entrance (dialog, tooltip).
6. **Accessible by construction.** Built on Radix primitives for correct
   keyboard handling, focus management, ARIA, and portal behavior. Visible
   focus rings on all interactive elements.

---

## 2. Design tokens

Tokens are declared as CSS custom properties in
[`src/app/globals.css`](src/app/globals.css) and exposed to Tailwind v4
through an `@theme inline` block. Never hardcode a hex/OKLCH value in a
component — always consume a token (`bg-primary`, `text-muted-foreground`,
etc.). If a new shade is needed, add a token first.

### Color (OKLCH for perceptual consistency)

| Semantic role | Token | Use |
|---|---|---|
| `background` | page background | the canvas |
| `foreground` | default text | body copy, titles |
| `surface` | elevated panel | sidebars, lists |
| `muted` / `muted-foreground` | de-emphasized | hints, metadata, placeholders |
| `card` / `card-foreground` | card background | issue cards, panels |
| `popover` / `popover-foreground` | floating surfaces | dialogs, tooltips, menus |
| `primary` / `primary-foreground` | brand accent (indigo) | primary actions |
| `secondary` / `secondary-foreground` | neutral action | secondary buttons |
| `accent` / `accent-foreground` | subtle highlight | hover tint, selected row |
| `destructive` / `destructive-foreground` | danger | delete, unrecoverable |
| `success` / `warning` / `info` | inline status | badges, toasts |
| `border` | hairline | 1px dividers, card edges |
| `input` | form field border | inputs, textareas, selects |
| `ring` | focus ring | accessibility outline |

### Domain-specific color — status

Status colors follow Linear's convention. These map 1:1 to the `IssueStatus`
enum used in the database.

| Status | Token | Visual |
|---|---|---|
| `backlog` | `--status-backlog` | dashed empty circle, grey |
| `todo` | `--status-todo` | empty circle, grey |
| `in_progress` | `--status-in-progress` | quarter-filled pie, yellow |
| `in_review` | `--status-in-review` | three-quarter pie, blue |
| `done` | `--status-done` | filled circle + check, indigo |
| `canceled` | `--status-canceled` | filled circle + x, grey |

Use [`<StatusIcon status="..." />`](src/components/ui/status-icon.tsx) to
render — never draw by hand.

### Domain-specific color — priority

| Priority | Token | Visual |
|---|---|---|
| `none` | `--priority-none` | three dots |
| `low` / `medium` / `high` | `--priority-low/medium/high` | ascending bars |
| `urgent` | `--priority-urgent` | red filled square with `!` |

Use [`<PriorityIcon priority="..." />`](src/components/ui/priority-icon.tsx).

### Typography

- **Family:** Geist Sans (default), Geist Mono (code, terminal, `Kbd`).
- **Scale:**
  - `text-xs` (12px) — metadata, labels, tooltips
  - `text-sm` (14px) — body, buttons, inputs (default UI size)
  - `text-base` (16px) — dialog titles
  - `text-xl` (20px) — page titles
  - `text-2xl` (24px) — reserved, empty states
- **Weights:** 400 (body), 500 (medium — buttons, nav), 600 (titles). Never 700.
- **Tracking:** default; tight (`tracking-tight`) on headings.
- **Features:** `ss01`, `cv11`, `calt`, `rlig` enabled on body for Geist's
  preferred glyphs.

### Radii

| Token | Value | Use |
|---|---|---|
| `radius-sm` (4px) | tight pills | `Kbd`, inline tags |
| `radius-md` (6px) | controls | buttons, inputs, badges |
| `radius-lg` (8px) | cards | cards, dialogs, popovers |
| `radius-xl` (12px) | hero surfaces | large panels, modals |

Never use `rounded-full` except for avatars, status dots, and scrollbars.

### Spacing & density

- Base unit: 4px. All paddings/margins are multiples of 4.
- Control height: **32px** (`h-8`) default, **28px** (`h-7`) compact.
- Card padding: 16px (`p-4`).
- Dialog padding: 24px (`p-6`).
- Row gap in lists: 0 (dividers via `border-b`), 8px in cards.

### Elevation

We do **not** use layered box-shadows. Depth is conveyed with:

1. Hairline borders (`border-border`).
2. A tonal shift (card ≠ background by ~1–2% lightness).
3. A `shadow-sm` on true-floating surfaces only (popovers, tooltips, dialogs).

### Motion

| Purpose | Duration | Easing |
|---|---|---|
| hover / press | 120ms | linear |
| color/state change | 150ms | ease-out |
| tooltip enter | 150ms | ease-out |
| dialog/popover enter | 180ms | ease-out (zoom-in-95 + fade) |
| dialog/popover exit | 120ms | ease-in |

Provided by `tw-animate-css`. Never animate `width`/`height` on layout;
prefer `opacity` + `transform`.

---

## 3. Component library

All primitives live in [`src/components/ui`](src/components/ui) and are
re-exported from [`src/components/ui/index.ts`](src/components/ui/index.ts).
They follow shadcn/ui conventions — copy-owned, not a package dependency —
so we can freely modify them. `components.json` is configured for future
`shadcn add` runs that target `new-york` style with neutral base.

### Included

| Component | File | Notes |
|---|---|---|
| Button | [button.tsx](src/components/ui/button.tsx) | 6 variants (`default`, `secondary`, `outline`, `ghost`, `destructive`, `link`), 5 sizes incl. `icon`/`icon-sm`. `asChild` supported. |
| Input | [input.tsx](src/components/ui/input.tsx) | 32px text field. |
| Textarea | [textarea.tsx](src/components/ui/textarea.tsx) | Min 72px, resize-y. |
| Label | [label.tsx](src/components/ui/label.tsx) | 12px uppercase-feel metadata label. |
| Badge | [badge.tsx](src/components/ui/badge.tsx) | Tinted pills: `default` (primary), `secondary`, `outline`, `muted`, `success`, `warning`, `info`, `destructive`. |
| Kbd | [kbd.tsx](src/components/ui/kbd.tsx) | Linear-style keyboard hint. Use in tooltips and menu shortcuts. |
| Card | [card.tsx](src/components/ui/card.tsx) | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`. |
| Separator | [separator.tsx](src/components/ui/separator.tsx) | 1px divider, horizontal or vertical. |
| Avatar | [avatar.tsx](src/components/ui/avatar.tsx) | 24px round avatar with image + text fallback. |
| Tooltip | [tooltip.tsx](src/components/ui/tooltip.tsx) | 200ms delay by default. Supports inline `<TooltipShortcut>` for keybinds. |
| Dialog | [dialog.tsx](src/components/ui/dialog.tsx) | Centered modal with blurred overlay. |
| DropdownMenu | [dropdown-menu.tsx](src/components/ui/dropdown-menu.tsx) | Full Radix menu with checkbox/radio items, submenus, shortcuts. |
| StatusIcon | [status-icon.tsx](src/components/ui/status-icon.tsx) | Issue/session state glyph. |
| PriorityIcon | [priority-icon.tsx](src/components/ui/priority-icon.tsx) | Ascending-bars priority glyph. |

### Planned (not yet in repo — add with `shadcn add` or manually)

- Command palette (`cmdk`-backed) — `⌘K` global.
- Select, Combobox.
- Checkbox, Switch, RadioGroup.
- Popover, ScrollArea.
- Toast / Sonner.
- Tabs.
- Resizable panels (for the issue-detail + terminal split).
- Terminal wrapper around `xterm.js`.

---

## 4. Layout patterns

The app is structured around three recurring layouts:

### 4.1 Shell — three-pane with sidebar

```
┌─────────────────────────────────────────────────────┐
│  Header (48px, shortcut + avatar right-aligned)      │
├────────┬────────────────────┬───────────────────────┤
│        │                    │                       │
│  Side  │   List / Kanban    │   Detail (optional)   │
│  bar   │   (issues)         │   (session terminal)  │
│  240px │                    │                       │
│        │                    │                       │
└────────┴────────────────────┴───────────────────────┘
```

- Sidebar: 240px fixed, collapsible to 48px (icons only).
- Middle: flex-1, minimum 360px.
- Right detail: 40–60% of remaining width, resizable. Hidden until an issue
  is selected.

### 4.2 Issue list row

Dense, one-line rows. From left to right:
`StatusIcon · Identifier (VIB-123) · Title · PriorityIcon · Assignee avatar · Updated`.
Hover reveals right-aligned actions. Keyboard navigation with ↑/↓,
`Enter` to open.

### 4.3 Issue detail with live session

Split vertically: the top ~40% is the issue content (title, description,
metadata chips), the bottom ~60% is the session terminal (`xterm.js`) with
a tabs row if multiple sessions exist. The terminal always renders on the
client — see `src/app/showcase-client.tsx` for the `next/dynamic` pattern
used to keep Radix + interactive widgets out of SSR.

---

## 5. Interaction patterns

### Keyboard

- `⌘K` — command palette (global).
- `C` — create new issue (when list is focused).
- `G` then `I` — go to inbox. `G` then `P` — go to projects.
- `E` — edit focused issue. `Esc` — close dialog / leave edit.
- `J` / `K` — next / prev item in list.
- `⌘Enter` — submit form / send terminal line.

Shortcuts are declared once and registered centrally (planned:
`src/lib/shortcuts.ts`). Every shortcut that has a visible control must
appear as a `<Kbd>` next to that control.

### Focus

- Every interactive element has a visible focus ring (`--ring`).
- Dialogs trap focus. `Esc` closes.
- Menus restore focus to the trigger on close.

### Feedback

- Optimistic updates for mutations, with a toast on failure (rollback).
- Destructive actions show a confirm dialog (`Dialog` + `Button variant="destructive"`).

---

## 6. Dark mode

- Class-based: `.dark` on `<html>` (handled by future theme toggle; a system
  preference hook will be added).
- Both themes share the same token names, only values differ.
- The `@custom-variant dark (&:is(.dark *))` declaration in `globals.css`
  makes all Tailwind `dark:` utilities work with the class strategy.
- Linear convention: dark is the default aesthetic target; light is polished
  but secondary. Contrast tested to meet WCAG AA for body text.

---

## 7. Accessibility

- All primitives are Radix-backed — keyboard, ARIA, and screen-reader
  behavior are correct by default.
- Icons that carry meaning (`StatusIcon`, `PriorityIcon`) render a `<title>`
  element. Decorative icons use `aria-hidden`.
- Minimum hit target: 28px (`h-7`). Prefer 32px for primary actions.
- Color is never the sole signal for status — paired with icon shape and
  (in lists) a short text label.
- Respect `prefers-reduced-motion` (planned: disable enter animations).

---

## 8. File structure

```
src/
  app/
    globals.css          # tokens + @theme inline + base layer
    layout.tsx           # fonts, TooltipProvider, body shell
    page.tsx             # landing (imports ShowcaseClient)
    showcase.tsx         # component showcase (client)
    showcase-client.tsx  # next/dynamic ssr:false wrapper
  components/
    ui/                  # primitive components (this doc)
    issues/              # (planned) issue list/card/form
    sessions/            # (planned) session tabs, chips
    terminal/            # (planned) xterm.js wrapper
  lib/
    utils.ts             # cn() — clsx + tailwind-merge
components.json          # shadcn config (new-york, neutral)
```

### SSR note

Radix primitives render cleanly on the server in isolation, but combining
them with browser extensions (1Password, Grammarly, Dark Reader, etc.) can
produce hydration mismatches. For pages that are heavily interactive, wrap
the interactive tree in a `next/dynamic(() => import('...'), { ssr: false })`
client wrapper, mirroring the `showcase-client.tsx` pattern. Pages that are
mostly static content can SSR normally.

---

## 9. Adding a new component

1. **Reuse first.** Search [`src/components/ui`](src/components/ui). If a
   variant fits, add it to the existing component's `cva` config instead
   of creating a new file.
2. **Prefer shadcn's recipe.** For standard primitives (Select, Popover,
   Checkbox, etc.) run `pnpm dlx shadcn@latest add <name>`. The existing
   `components.json` will place the file correctly and reuse our tokens.
3. **Tokens, not values.** If you reach for a hex or `zinc-400`, stop and
   either use an existing semantic token or add a new one to `globals.css`.
4. **Client marker.** Any component importing Radix / using hooks gets
   `"use client"` at the top.
5. **Export.** Add to [`src/components/ui/index.ts`](src/components/ui/index.ts).
6. **Dogfood in `showcase.tsx`** so visual regressions are caught at a glance.

---

## 10. Do / Don't

| Do | Don't |
|---|---|
| Use `text-sm` as the default body size | Use `text-base` for UI chrome |
| Use `border-border` for dividers | Use a shadow to create separation |
| Use `<StatusIcon>` / `<PriorityIcon>` | Build status visuals ad hoc |
| Put shortcuts in tooltips with `<Kbd>` | Hide shortcuts in docs only |
| Use `bg-primary` / `text-foreground` | Use `bg-indigo-500` / `text-zinc-900` |
| Animate `opacity` + `transform` | Animate `width` / `height` / `top` |
| Prefer Radix primitive → shadcn recipe | Roll a custom menu/dialog from scratch |
| Keep rows dense (≤ 40px tall) | Pad everything to "breathe" |

---

## Changelog

- **2026-04-24** — Initial design system. Tokens, 14 primitives, showcase
  page, SSR pattern for interactive trees.
