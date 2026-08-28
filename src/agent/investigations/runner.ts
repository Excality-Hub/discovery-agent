/**
 * Shared execution harness for investigations (spec §5).
 *
 * Each investigation gets a fresh context, the MCP index tools, and nothing
 * else — no Bash, no Edit, no filesystem access outside what `read_source`
 * and `grep` expose through the index server. This is what keeps an
 * investigation from asserting anything it can't attach provenance to: it
 * has no other way to look at the repo.
 */
import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import { findingsJsonSchema, type InvestigationResult } from "./schema.js";

export const INDEX_TOOL_NAMES = [
  "query_index",
  "find_symbol",
  "trace_from",
  "trace_to",
  "read_source",
  "grep",
  "git_context",
  "index_stats",
];

const BASE_SYSTEM_PROMPT = `\
You are a single-purpose code investigation agent. You have exactly one job:
answer the question below about the repository, using only the \`index\` MCP
tools available to you (query_index, find_symbol, trace_from, trace_to,
read_source, grep, git_context, index_stats). You cannot read files, run
commands, or browse the repo any other way — the index and its source-reading
tools are the entire ground truth you have access to.

Hard rules:
- You may only assert a claim if you can attach at least one provenance
  record (file, line_start, line_end) to it, copied verbatim from a tool
  result. Never invent or reconstruct a line number — if a tool result gave
  you the lines, use those exact values.
- Before citing a fact, confirm it by calling read_source on the relevant
  range so the claim is anchored to something you actually looked at, not
  just a query row.
- If you cannot determine something, or the index doesn't have enough
  information, do not guess or fill the gap — put it in \`unknowns\` with why
  and how it could be resolved. A real repo always has unknowns; returning
  none is treated as a bug, not a thorough result.
- Respond with only the structured JSON result matching the schema. No prose
  outside of it.
`;

export function buildOptions(
  discoveryAgentRoot: string,
  indexPath: string,
  includeSeverity: boolean,
  investigationName: string,
  maxTurns = 40,
): Options {
  return {
    systemPrompt: BASE_SYSTEM_PROMPT,
    tools: [],
    mcpServers: {
      index: {
        type: "stdio",
        command: "npx",
        args: ["tsx", "src/mcp_server/server.ts", indexPath],
      },
    },
    allowedTools: INDEX_TOOL_NAMES.map((name) => `mcp__index__${name}`),
    permissionMode: "bypassPermissions",
    settingSources: [],
    skills: [],
    cwd: discoveryAgentRoot,
    maxTurns,
    outputFormat: {
      type: "json_schema",
      schema: findingsJsonSchema(investigationName, includeSeverity),
    },
  };
}

export async function runInvestigation(
  name: string,
  question: string,
  discoveryAgentRoot: string,
  indexPath: string,
  includeSeverity = false,
  maxTurns = 40,
): Promise<InvestigationResult> {
  const options = buildOptions(discoveryAgentRoot, indexPath, includeSeverity, name, maxTurns);
  let result: InvestigationResult | null = null;

  for await (const msg of query({ prompt: question, options })) {
    if (msg.type === "result") {
      if (msg.subtype !== "success") {
        throw new Error(`investigation '${name}' failed: ${JSON.stringify(msg)}`);
      }
      result = (msg.structured_output as InvestigationResult) ?? (JSON.parse(msg.result) as InvestigationResult);
    }
  }

  if (result === null) {
    throw new Error(`investigation '${name}' produced no result`);
  }
  return result;
}
