---
title: Creating and managing issues
description: How issues, statuses, priorities, and worktrees fit together.
sidebar:
  order: 1
---

Issues are the core unit of work in vibe-agent. Each one tracks a task and owns
the git worktree where that task's changes live.

## Anatomy of an issue

- **Title & description** — what you want done. The description is the starting
  context an agent session reads.
- **Status** — typically moves through *backlog → in progress → in review →
  done*. Some transitions happen automatically (for example, a session that
  finishes its work can move an issue to *in review*).
- **Priority** — orders work within a project.
- **Worktree & branch** — created on first use and reused by every session on
  the issue.

## One worktree per issue

When work first starts on an issue, vibe-agent runs a git worktree add under
the project's repository, on a fresh branch named for the issue. Every session
you open on that issue shares the same checkout, so concurrent sessions all see
each other's filesystem changes.

The worktree is removed when you **delete the issue** — not when an individual
session stops. This keeps sibling sessions alive while you clean up.

## Working an issue with sessions

Open an issue and start a [session](/guides/running-sessions/) to hand the work
to Claude Code. You can run more than one session on the same issue when you
want parallel exploration.

## Sub-issues

Large pieces of work can be split into sub-issues, each with its own worktree
and sessions. Use this to keep a single issue from ballooning.
