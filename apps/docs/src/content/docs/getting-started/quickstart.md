---
title: Quickstart
description: Create a project, open an issue, and run your first Claude Code session.
sidebar:
  order: 2
---

This walkthrough takes you from an empty workspace to a running Claude Code
session in a few minutes.

## 1. Create a project

A project points vibe-agent at a git repository.

1. From the home view, open the project switcher and choose **New project**.
2. Give it a name and select the repository path.
3. Save. The project now appears in your sidebar.

## 2. Create an issue

Issues are where the work happens.

1. Open your project and choose **New issue**.
2. Add a title and a description of what you want done.
3. Set a status and priority if you like, then create it.

Behind the scenes, the first time work starts on an issue, vibe-agent creates a
dedicated git **worktree** and branch for it, so changes stay isolated from
other issues.

## 3. Start a session

1. Open the issue and choose **New session**.
2. A browser terminal opens and a Claude Code session starts inside the
   issue's worktree.
3. Type your prompt and watch it work. You can interrupt, steer, or add
   follow-up instructions at any time — it's a live terminal.

## 4. Review the result

- When the agent finishes a turn, its summary is posted back to the issue.
- Changes are committed on the issue's branch in its worktree.
- You can open a pull request when the work is ready (see
  [Running sessions](/guides/running-sessions/)).

That's the full loop. Next, learn the details of
[creating issues](/guides/creating-issues/) and
[running sessions](/guides/running-sessions/).
