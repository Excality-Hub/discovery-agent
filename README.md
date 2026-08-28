# discovery-agent

Given an unfamiliar codebase, produces a verifiable system map, the
integration contracts at its boundary, and a ranked risk list. Every claim
in the output cites a file and line. See `spec.md` for the full design.

## Status

Implements steps 1–3 of the build order in `spec.md` §10, for TypeScript/JavaScript repos:

- **Indexer** (`src/indexer/`) — deterministic static analysis, no model calls.
  Extractors: `manifests`, `entrypoints`, `symbols`, `imports`, `history`.
  Computes reachability and liveness (`live` / `dormant` / `probably_dead` / `unknown`).
- **MCP server** (`src/mcp_server/`) — serves the index over MCP
  (`query_index`, `find_symbol`, `trace_from`, `trace_to`, `read_source`,
  `grep`, `git_context`, `index_stats`).
- **`boundary` investigation** (`src/agent/investigations/`) — a sandboxed
  Claude Agent SDK run with access to only the MCP index tools (no shell or
  filesystem access), producing findings with provenance and mandatory
  `unknowns`.
- **Validator** (`src/agent/validator/`) — checks every provenance record
  against the exact indexed git commit, plus a batched plausibility check;
  drops claims that fail either check.
- **`integration-contracts.md`** (`src/agent/synthesis/`) — synthesized from
  validated boundary findings.

Not yet built: the other five investigations (data, control flow, auth &
secrets, operational, risk), Java/Kotlin and Python indexers, the eval
harness/corpus, and `system-map.md` / `risks.md` / `unknowns.md`.

## Requirements

- Node.js 20+
- `git`
- Either an `ANTHROPIC_API_KEY`, or a `claude` CLI session logged in with a
  Claude subscription (the Agent SDK will use whichever is available)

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
