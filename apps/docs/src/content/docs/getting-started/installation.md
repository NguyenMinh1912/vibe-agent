---
title: Installation
description: Requirements and the steps to get vibe-agent running.
sidebar:
  order: 1
---

This page covers what you need before you can open vibe-agent and create your
first session.

## Requirements

- **A running vibe-agent instance.** Your team's instance is hosted at a URL
  your administrator provides. If you're self-hosting, follow the project
  README's install instructions.
- **A modern browser.** The live terminal uses standard web APIs; any current
  Chrome, Edge, Firefox, or Safari works.
- **An account.** You'll either be invited or register on the login screen,
  depending on how your instance is configured.

## Signing in

1. Open your instance URL.
2. Register a new account, or sign in if you already have one.
3. On first sign-in you'll be guided through a short onboarding to set up your
   profile and workspace.

## What gets set up for you

vibe-agent is built around a few concepts you'll see throughout the docs:

- **Project** — a top-level container pointing at a git repository.
- **Issue** — a unit of work in a project. Each issue owns its own git
  worktree and branch.
- **Session** — a Claude Code run attached to an issue, shown live in a
  browser terminal.

Once you're signed in, head to the [Quickstart](/getting-started/quickstart/)
to create your first issue and session.
