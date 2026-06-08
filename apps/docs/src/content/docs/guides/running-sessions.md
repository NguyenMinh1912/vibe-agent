---
title: Running sessions
description: Start, drive, and finish Claude Code sessions from the browser terminal.
sidebar:
  order: 2
---

A **session** is a Claude Code run attached to an issue. It runs inside the
issue's worktree and streams to a live terminal in your browser.

## Starting a session

1. Open an issue and choose **New session**.
2. A terminal opens and the agent starts in the issue's worktree.
3. Enter your prompt. The issue's description is available as context.

## Driving a live session

The terminal is fully interactive:

- **Type instructions** as the agent works — guide it, answer its questions, or
  redirect it.
- **Interrupt** a turn if it's heading the wrong way and give a new instruction.
- **Resize** the terminal; the session adapts.
- **Disconnect safely** — closing the tab does not stop the session. Reopen the
  issue to reconnect and replay recent output.

## Multiple sessions per issue

You can run several sessions on the same issue at once. They share the one
worktree, so edits from one session are visible to the others on disk. This is
useful for parallel approaches to the same task.

## Finishing up

When a session completes a turn:

- A summary comment is posted back to the issue.
- Work is committed on the issue's branch.
- The issue can advance (for example to *in review*).

When the change is ready, open a **pull request** from the issue. Pushing and PR
creation use your instance's configured git provider (for example GitHub via the
server's credentials).

## Stopping and cleaning up

- **Stop a session** to end that single run; the worktree stays for sibling
  sessions.
- **Delete the issue** to tear down its worktree entirely.
