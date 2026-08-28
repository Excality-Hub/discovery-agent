# `run` command design

**Date:** 2026-08-28
**Classification:** bounded (brainstormed via `superpowers:brainstorming`)
**Status:** implemented

## Problem

`discover` and `investigate-boundary` were two separate commands a
non-technical (but terminal-comfortable) user would have to run in
sequence, remembering index paths and flags. Goal: a single command that
does the whole flow with sane defaults.

## Design

New command: `discovery-agent run <repo_path>` in `src/cli.ts`, alongside
the existing `discover` and `investigate-boundary` (kept for power
users/automation).

Flow:

1. Run the existing `buildIndex()` logic, write to the default
   `<repo>/.discovery/index.json`, print a one-line summary (files/modules
   indexed, time taken).
2. Print a notice + `[Y/n]` prompt: *"Next: running the boundary
   investigation (calls Claude, ~1-2 min). Continue?"* — skippable with a
   `--yes` flag for scripted/CI use. (`investigate-boundary` makes billed
   model calls; the free indexing step should not silently roll into a
   billed one.)
3. Call the existing `runInvestigateBoundary()`. If it fails with what
   looks like an auth error (no `ANTHROPIC_API_KEY` and no logged-in
   `claude` session), catch it and print a plain-English message instead
   of a raw SDK stack trace: *"No Claude auth found. Run `claude login` in
   your terminal, then try again. (Or set ANTHROPIC_API_KEY.)"*
4. On success, print only the output path:
   `wrote <repo>/.discovery/integration-contracts.md`.

## Files touched

Only `src/cli.ts` — a `runCommand()` function sequencing the two existing
pieces (`buildIndex`, `runInvestigateBoundary`) plus prompt/error handling,
wired into `main()`'s command dispatch. Two pure, TDD-covered helpers:
`parseRunArgs` (arg parsing) and `isAuthError` (auth-failure detection from
the Agent SDK's `error_during_execution` result / thrown error text).

## Testing

Unit tests for `parseRunArgs` and `isAuthError` in `src/cli.test.ts`
(watched RED before implementation, GREEN after). Manual verification
against a scratch git repo: confirmation-decline path exits cleanly with
no artifact written; `--yes` correctly skips the prompt and reaches the
real investigation step.
