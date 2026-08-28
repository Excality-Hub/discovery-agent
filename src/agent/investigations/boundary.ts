#!/usr/bin/env node
/**
 * Boundary investigation (spec §5): what enters and leaves the system.
 *
 * Consumes entrypoints and egress. Output: each interface, its shape, its
 * counterpart, and its auth mechanism.
 */
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { runInvestigation } from "./runner.js";
import type { InvestigationResult } from "./schema.js";

export const NAME = "boundary";

export const QUESTION = `\
Investigation: boundary — what enters and leaves this system.

Find every interface where this system talks to something outside itself,
in both directions:
- Inbound: HTTP routes, queue consumers, scheduled jobs, CLI entrypoints,
  event handlers (the \`entrypoints\` index slice).
- Outbound: HTTP clients, SDK calls, message producers, hardcoded URLs
  (the \`egress\` index slice, if populated).

Start with \`index_stats\` to see what's available, then \`query_index\` on
"entrypoints" and "egress". For each interface, produce one finding stating:
- its direction (inbound/outbound),
- its protocol/shape (e.g. "HTTP GET", "cron schedule", "queue consumer"),
  including the concrete path/topic/schedule string where the index has it,
- its counterpart if determinable from the surrounding code (what calls it,
  or what it calls),
- any auth mechanism visible in the surrounding source (middleware, header
  checks, tokens) — or note its absence as a finding if there is none.

Confirm each one with read_source before citing it.
`;

export function discoveryAgentRoot(): string {
  // this file lives at <root>/src/agent/investigations/boundary.ts
  return resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
}

export async function runBoundaryInvestigation(indexPath: string): Promise<InvestigationResult> {
  return runInvestigation(NAME, QUESTION, discoveryAgentRoot(), indexPath, false);
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const indexPath = process.argv[2];
  if (!indexPath) {
    console.error("usage: boundary.ts <index.json>");
    process.exit(1);
  }
  runBoundaryInvestigation(indexPath)
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
