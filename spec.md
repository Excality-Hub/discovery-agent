Discovery Agent — Implementation Spec

Build an agent that, given an unfamiliar codebase, produces a verifiable system map, the integration contracts at its boundary, and a ranked risk list. Every claim in the output must cite a file and line.

This spec is written to be implemented by Claude Code. Read it end to end before writing code.

1. Scope

In scope (v1): local git repositories. Java/Kotlin, TypeScript/JavaScript, Python. Single repo or monorepo. Read-only analysis.

Out of scope (v1): live system introspection, running the target code, cross-repo linking, C#/Go/Ruby, IDE integration, any write operation on the target repo.

Done means: discover ./path/to/repo produces three markdown artifacts plus a JSON index, in under 15 minutes and under $10 on a 200k-LOC repo, with ≥90% of cited claims verifiable against the source.

2. Architecture

Two layers. Do not blur them.

Layer 1 — Index. Deterministic static analysis. No model calls. Produces a JSON index of facts, each with provenance (file, line_start, line_end). This is the ground truth.

Layer 2 — Investigations. A small set of narrowly scoped agent runs. Each queries the index through tools, reads source, and returns findings. A synthesis pass assembles findings into artifacts.

The contract between layers: an investigation may only assert something it can attach a provenance record to. Claims without provenance are dropped by the validator (§7), not softened.

repo ──▶ [indexer] ──▶ index.json ──▶ [MCP server] ──▶ [investigations] ──▶ [validator] ──▶ artifacts
3. Layer 1: Indexer
3.1 Extractors

Each extractor is independent, runs in parallel, and writes into its own slice of the index. Failure of one extractor must not fail the run; record the failure in index.errors and continue.

Extractor	Source	Emits
manifests	pom.xml, build.gradle, package.json, pyproject.toml, requirements.txt, go.mod	declared dependencies with versions
build_ci	Dockerfile, .github/workflows, .gitlab-ci.yml, Jenkinsfile, k8s manifests, helm charts	build steps, deployable units, images, env injection
entrypoints	AST	HTTP routes, queue consumers, scheduled jobs, CLI mains, event handlers
symbols	tree-sitter AST	modules, classes, functions, their file/line ranges
imports	AST	import/call edges between modules
data	migration files, ORM models, SQL literals	tables, columns, relations, raw queries
egress	AST + regex	outbound HTTP clients, SDK calls, message producers, hardcoded URLs
config	.env samples, config files, process.env/os.getenv/@Value reads	config keys and where they are consumed
history	git log	per-file commit count, last-modified date, distinct author count, churn over last 12 months
tests	test file detection + coverage reports if present	test files, what they import (proxy for coverage)

Use tree-sitter for AST work. Do not write per-language regex parsers for anything structural; regex is acceptable only in egress and config as a supplement to AST, never as the primary source.

3.2 Exclusions

Exclude by default and record what was excluded: node_modules, vendor, target, dist, build, .venv, generated code (files matching *_pb2.py, *.generated.*, files whose first 5 lines contain a "do not edit" marker), lockfiles, minified bundles, binary assets.

Generated and vendored code polluting the import graph is the single most common failure mode. Get this right first.

3.3 Liveness

Compute for every module:

reachable_from_entrypoint: boolean, via BFS over the import/call graph from all entrypoints
last_commit_days: from history
commits_12mo: from history
liveness: live (reachable AND commits_12mo > 0) | dormant (reachable, no recent commits) | probably_dead (unreachable) | unknown (graph incomplete for this file)

A map that does not distinguish live code from a 2019 module nobody deleted is not worth showing a client. Never present a probably_dead module as part of the current architecture without labelling it.

3.4 Index schema
jsonc
{
  "meta": { "repo_path", "commit_sha", "indexed_at", "loc_by_language", "duration_ms" },
  "errors": [ { "extractor", "file", "message" } ],
  "excluded": [ { "pattern", "file_count" } ],
  "modules":     [ { "id", "path", "language", "loc", "liveness", "last_commit_days", "commits_12mo", "authors" } ],
  "symbols":     [ { "id", "module_id", "kind", "name", "file", "line_start", "line_end" } ],
  "edges":       [ { "from_module", "to_module", "kind": "import|call", "sites": [ { "file", "line" } ] } ],
  "entrypoints": [ { "id", "kind": "http|queue|schedule|cli|event", "descriptor", "module_id", "file", "line" } ],
  "egress":      [ { "id", "kind": "http|db|queue|sdk", "target", "module_id", "file", "line", "confidence" } ],
  "data":        [ { "table", "columns": [...], "source": "migration|orm|sql_literal", "file", "line" } ],
  "config":      [ { "key", "default", "read_at": [ { "file", "line" } ], "set_at": [ { "file", "line" } ] } ],
  "dependencies":[ { "name", "version", "manifest_file", "scope" } ],
  "tests":       [ { "file", "targets_modules": [...] } ]
}

Every array element carries provenance. No exceptions. If an extractor cannot attach a file and line to a fact, it does not emit the fact.

4. Layer 2: MCP server

Expose the index over MCP so investigations and a human at a terminal use the same surface.

query_index(slice, filter)          → rows from one index slice
find_symbol(name | pattern)         → symbols with provenance
trace_from(entrypoint_id, depth)    → call/import paths downstream
trace_to(module_id, depth)          → what reaches this module
read_source(file, line_start, line_end) → source with line numbers
grep(pattern, glob)                 → matches with file and line
git_context(file)                   → churn, last commit, authors, recent messages
index_stats()                       → coverage, errors, exclusions

read_source returns line numbers in the payload. Investigations copy provenance from what they read rather than reconstructing it; reconstructed line numbers are the main source of bad citations.

5. Layer 2: Investigations

Six independent runs. Each gets a fresh context, the MCP tools, a specific question, and a findings schema. Run them in parallel. Never issue a single "describe this system" prompt.

Boundary — what enters and leaves the system. Consumes entrypoints and egress. Output: each interface, its shape, its counterpart, auth mechanism.
Data — what data exists, where it is persisted, what crosses a boundary. Flag anything that looks like PII or credentials.
Control flow — for the top N entrypoints by churn, the path from entry to persistence. Output: sequence of modules with call sites.
Auth and secrets — authn/authz mechanisms, where secrets are read from, anything hardcoded.
Operational — deployable units, how they are built and deployed, environments, config that differs across them.
Risk — high-churn modules with no tests, dependencies with known age or abandonment signals, single-author modules, probably_dead code still reachable from a route, config with unsafe defaults.
5.1 Findings schema
jsonc
{
  "investigation": "boundary",
  "findings": [
    {
      "id": "F-001",
      "claim": "single declarative sentence",
      "provenance": [ { "file", "line_start", "line_end" } ],
      "confidence": "high|medium|low",
      "severity": "info|low|medium|high",   // risk investigation only
      "notes": "optional"
    }
  ],
  "unknowns": [
    { "question": "what could not be determined", "why": "reason", "how_to_resolve": "who to ask or what to look at" }
  ]
}

unknowns is mandatory and must not be empty on a real repo. An investigation returning no unknowns is a bug: it means the model filled gaps instead of reporting them.

6. Synthesis and artifacts

A final pass merges findings into three artifacts. It may reorganize and deduplicate. It may not introduce a claim that is not in the findings set, and it must carry provenance through.

system-map.md — deployable units, their responsibilities, how they communicate, the data stores. Mermaid diagram plus prose. Live and dormant code visually distinguished. Every component annotated with the evidence that it exists.

integration-contracts.md — one row per boundary interface: direction, protocol, shape, counterpart, auth, evidence. This is the artifact clients care about most and the one they can most easily check.

risks.md — ranked findings, each with severity, evidence, and what it would take to confirm. No remediation plans in v1; a discovery agent that proposes fixes it cannot justify undermines the rest of the output.

unknowns.md — everything the run could not determine, with how to resolve each item. Ship this as prominently as the map. It is the agenda for the first client call and it is what makes the other three artifacts believable.

7. Validator

Runs between synthesis and output. Non-negotiable.

Every claim has ≥1 provenance record.
Every provenance record resolves: file exists at the indexed commit, line range is within the file.
Line ranges are re-read and checked for plausibility against the claim (cheap model call, batched).
Claims failing any check are removed and logged to validation-report.json. Do not hedge them into the output.
If >15% of claims are dropped, exit non-zero. That signals the run is not trustworthy.
8. Evals

The eval suite is the product demo. Build it alongside, not after.

Corpus — five open-source repos of different shapes. Pin a commit SHA for each. Suggested: a Spring Boot service, a TypeScript monorepo, a Django application, a repo with heavy Kubernetes/Terraform config, and one deliberately messy legacy Java codebase.

Answer keys — hand-written per repo: the boundary interfaces that exist, the data stores, the deployable units, and 10–15 known risks. Keys live in evals/keys/<repo>.yaml.

Metrics, reported separately:

precision — fraction of emitted claims that are true when checked against source
recall — fraction of answer key items found
citation_accuracy — fraction of provenance records that point at code actually supporting the claim
cost_usd, wall_clock_s, tokens

Report all five per repo, in a table, in the repo README. Publishing 92% precision / 70% recall / $4 / 11 min is more persuasive than any demo video, and it is the reason a technical buyer will believe the rest of the pitch.

Regression gate: precision and citation accuracy must not drop more than 3 points against the last committed baseline.

9. Repo layout
discovery-agent/
  indexer/          # layer 1, no model calls, pure functions
    extractors/
    graph.py        # reachability, liveness
    schema.py
  mcp/              # index served over MCP
  agent/
    investigations/ # one prompt + schema per investigation
    synthesis/
    validator/
  evals/
    corpus.yaml     # repos + pinned SHAs
    keys/
    run.py
    baselines/
  cli.py
  README.md         # includes the eval table

Base the agent layer on the Claude Agent SDK.

10. Build order

Do not build breadth first. Each step must run end to end before the next begins.

Indexer for one language (TypeScript), extractors manifests, entrypoints, symbols, imports, history. Emit valid index.json.
MCP server over that index.
One investigation (boundary) + validator + integration-contracts.md. This is the first thing that has a shape you can show someone.
Eval harness with one repo and a hand-written key. Get precision and citation accuracy on the board before adding anything.
Remaining investigations, one at a time, each with its eval key entries added first.
Second language (Java/Kotlin), then Python.
Remaining artifacts and the synthesis pass.
11. Known failure modes to design against
Monorepo context blowout. Investigations must query the index, not load the repo. If any investigation's context exceeds budget, it is querying wrong.
Vendored/generated code in the graph. Verify exclusions on step 1 of build order, not later.
Confident description of dead code. Liveness must reach the output artifacts, not just the index.
Reconstructed line numbers. Provenance is copied from tool output, never inferred.
Empty unknowns. Treat as a failed run.
Eval overfitting. Corpus repos are for measurement. Never tune prompts against a specific corpus repo's key without adding a held-out repo.