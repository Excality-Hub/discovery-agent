# Bare-path invocation and install design

**Date:** 2026-08-28
**Classification:** bounded (brainstormed via `superpowers:brainstorming`)
**Status:** implemented (code); global-install/README rollout pending

## Problem

Even with the `run` command, a non-technical user still had to type
`discovery-agent run <path>` via `npx tsx src/cli.ts run <path>` from a
cloned checkout. Goal: `discovery-agent <path>` after a one-time install,
no subcommand word required for the common case.

## Design

1. **CLI routing** (`src/cli.ts`): a bare first argument that isn't a
   known subcommand (`discover`, `investigate-boundary`, `run`) is treated
   as `run <path>`:
   - `discovery-agent ~/code/some-repo` → `run ~/code/some-repo`
   - `discovery-agent ~/code/some-repo --yes` → `run ~/code/some-repo --yes`
   - `discovery-agent discover ~/code/some-repo` → unchanged
   Implemented as a pure, TDD-covered `resolveDispatch(argv)` function.
2. **Packaging** (`package.json`): add `"prepare": "npm run build"` so
   `dist/cli.js` (what `bin` points to) is built automatically on install,
   since `dist/` isn't committed to git.
3. **Install path chosen:** one-time global install from the public GitHub
   repo — `npm install -g git+https://github.com/Excality-Hub/discovery-agent.git`
   — then `discovery-agent <path>` works with no further prefix. (Rejected:
   publishing to the npm registry — no publish rights/decision needed for
   this; git install achieves the same end command.)
4. **README**: lead with the global-install flow as the primary path; keep
   the clone + `npx tsx` / `discover` / `investigate-boundary` flow as the
   development/power-user section. *(Not yet applied — pending.)*

**Out of scope (YAGNI):** no npm registry publish, no rename of
`run`/`discover`/`investigate-boundary`, no `--help` flag.

## Testing

Unit tests for `resolveDispatch` in `src/cli.test.ts` (known subcommand,
bare path, bare path with flags, no args — RED before implementation,
GREEN after). Manual verification against a rebuilt `dist/cli.js`: no-args
usage message, `discover` with a missing path, and a bare scratch-repo path
all routed correctly.
