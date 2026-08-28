# README Install Rollout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Document the one-time global-install flow as the primary usage path in `README.md`, then land and push all outstanding work from this session (bare-path CLI routing, `prepare` script, `CLAUDE.md`, specs).

**Architecture:** Documentation-only change (`README.md`) plus a single commit landing already-implemented, already-tested code (`resolveDispatch` bare-path routing in `src/cli.ts`, the `prepare` build script in `package.json`) that has not yet been committed.

**Tech Stack:** Markdown (README); no code changes in this plan.

**Spec:** `docs/superpowers/specs/2026-08-28-bare-path-invocation-and-install-design.md` (also depends on `docs/superpowers/specs/2026-08-28-run-command-design.md` for the underlying `run` behavior being documented).

## Global Constraints

- Install path is global install from the public GitHub repo — `npm install -g git+https://github.com/Excality-Hub/discovery-agent.git` — not npm registry publish (per spec: "Rejected: publishing to the npm registry").
- Primary documented command for end users is the bare form: `discovery-agent <repo_path>` (no `run` word required).
- `discover` / `investigate-boundary` / explicit `run` stay documented as a secondary "development / power-user" section, using the existing `npx tsx src/cli.ts ...` invocation.
- No renaming of `run`/`discover`/`investigate-boundary`, no `--help` flag (out of scope per spec YAGNI).
- Do not claim anything works without running it first (`superpowers:verification-before-completion`).

---

### Task 1: Rewrite README usage section to lead with global install

**Files:**
- Modify: `README.md` (the `## Usage` section, currently lines 38–54)

**Interfaces:**
- Consumes: existing CLI behavior already implemented and tested in `src/cli.ts` — `resolveDispatch(argv)` (bare path → `run`), `parseRunArgs(rest)`, and the `run` command's `[Y/n]` prompt / `--yes` flag (all covered by `src/cli.test.ts`, already GREEN).
- Produces: nothing consumed by later tasks — this is the last content task.

- [ ] **Step 1: Replace the Usage section**

Replace the current `## Usage` section content (everything from the ```` ```bash ```` fence through `` `npm run build` compiles to `dist/`. `npm test` runs the test suite. ``) with:

```markdown
## Usage

Install once:

```bash
npm install -g git+https://github.com/Excality-Hub/discovery-agent.git
```

Then run it against any local git repo:

```bash
discovery-agent /path/to/repo
```

This indexes the repo, then (after a `[Y/n]` confirmation, since this step
calls Claude) runs the boundary investigation and writes
`/path/to/repo/.discovery/integration-contracts.md`. Pass `--yes` to skip
the confirmation prompt for scripted use:

```bash
discovery-agent /path/to/repo --yes
```

### Development / power-user usage

Working from a clone, or want the indexer and investigation steps
separately:

```bash
git clone git@github.com:Excality-Hub/discovery-agent.git
cd discovery-agent
npm install

# Same as `discovery-agent <repo_path>` above, run from source:
npx tsx src/cli.ts run /path/to/repo

# Layer 1 only: index a repo (no model calls)
npx tsx src/cli.ts discover /path/to/repo -o /path/to/repo/.discovery/index.json

# Layer 2 only: run the boundary investigation + validator against an existing index
npx tsx src/cli.ts investigate-boundary /path/to/repo/.discovery/index.json

# Run the MCP server standalone (e.g. to query the index from a terminal via an MCP client)
npx tsx src/mcp_server/server.ts /path/to/repo/.discovery/index.json
```

`npm run build` compiles to `dist/`. `npm test` runs the test suite.
```

- [ ] **Step 2: Verify the documented commands match actual CLI behavior**

Re-read `src/cli.ts`'s `resolveDispatch`, `parseRunArgs`, and `main()` command
dispatch (all already implemented) and confirm every command shown in the
new README section — bare path, `--yes`, `discover -o`,
`investigate-boundary -o`, `mcp_server/server.ts` standalone — matches an
actual code path. Fix the README wording, not the code, if anything is
inconsistent (the code is already implemented and tested; this task is
documentation-only).

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: lead README usage with the global-install, bare-path flow"
```

---

### Task 2: Land the outstanding bare-path routing and packaging work

**Files:**
- Already modified (from prior session work, untouched by this task):
  `package.json`, `src/cli.ts`, `src/cli.test.ts`
- Already created (from prior session work, untouched by this task):
  `CLAUDE.md`, `docs/superpowers/specs/2026-08-28-run-command-design.md`,
  `docs/superpowers/specs/2026-08-28-bare-path-invocation-and-install-design.md`,
  `docs/superpowers/plans/2026-08-28-readme-install-rollout.md` (this file)

**Interfaces:**
- Consumes: Task 1's committed `README.md`.
- Produces: nothing — final task.

- [ ] **Step 1: Run the full verification suite fresh**

```bash
npx tsc -p tsconfig.json --noEmit
npm test
```

Expected: both exit 0; `npm test` reports 14/14 passing (6 `resolveDispatch`
tests, 4 `parseRunArgs` tests, 4 `isAuthError` tests).

- [ ] **Step 2: Review what will be committed**

```bash
git status --short
git diff -- package.json src/cli.ts src/cli.test.ts
```

Confirm the diff is exactly the bare-path routing (`resolveDispatch`) and
`prepare` script work described in
`docs/superpowers/specs/2026-08-28-bare-path-invocation-and-install-design.md`
— nothing unexpected (e.g. no accidental file deletions, matching the
`spec.md` deletion incident earlier this session that was caught and
reverted).

- [ ] **Step 3: Commit**

```bash
git add package.json src/cli.ts src/cli.test.ts CLAUDE.md docs
git commit -m "$(cat <<'EOF'
Add bare-path CLI routing, prepare script, and mandatory Superpowers workflow docs

discovery-agent <repo_path> now runs the full index+investigate flow
without needing the `run` subcommand word. package.json gets a
`prepare` script so a global git install actually builds dist/cli.js.
CLAUDE.md now requires the Superpowers skill workflow for all work in
this repo, with specs/plans persisted under docs/superpowers/.
EOF
)"
```

- [ ] **Step 4: Push**

```bash
git push
```

- [ ] **Step 5: Verify the push landed**

```bash
git log --oneline -5
git status --short
```

Expected: `git status --short` prints nothing (clean tree); `git log`
shows the two new commits on top of the existing initial commit.
