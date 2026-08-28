#!/usr/bin/env node
/**
 * MCP server exposing the index (spec §4).
 *
 * Investigations and a human at a terminal use this same surface — the tool
 * handlers here are thin wrappers over IndexStore, which does the actual
 * work and is unit-testable without an MCP client in the loop.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { IndexStore, SLICE_NAMES } from "./store.js";

function textResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

function errorResult(err: unknown) {
  return {
    content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
    isError: true,
  };
}

export function createServer(store: IndexStore): McpServer {
  const server = new McpServer({ name: "discovery-agent-index", version: "0.1.0" });

  server.registerTool(
    "query_index",
    {
      description:
        "Return rows from one index slice (modules, symbols, edges, entrypoints, egress, data, " +
        'config, dependencies, tests, errors, excluded), optionally filtered by exact-match fields. ' +
        'A "<field>_contains" key does a substring match instead.',
      inputSchema: {
        slice: z.enum(SLICE_NAMES),
        filter: z.record(z.string(), z.unknown()).optional(),
      },
    },
    async ({ slice, filter }) => {
      try {
        return textResult(store.queryIndex(slice, filter));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "find_symbol",
    {
      description: "Find symbols by substring (default) or regex match on name, with provenance.",
      inputSchema: {
        pattern: z.string(),
        regex: z.boolean().optional().default(false),
      },
    },
    async ({ pattern, regex }) => {
      try {
        return textResult(store.findSymbol(pattern, regex));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "trace_from",
    {
      description: "Trace call/import paths downstream from an entrypoint, up to `depth` hops.",
      inputSchema: {
        entrypoint_id: z.string(),
        depth: z.number().int().optional().default(5),
      },
    },
    async ({ entrypoint_id, depth }) => {
      try {
        return textResult(store.traceFrom(entrypoint_id, depth));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "trace_to",
    {
      description: "Trace what reaches this module, upstream through the import/call graph.",
      inputSchema: {
        module_id: z.string(),
        depth: z.number().int().optional().default(5),
      },
    },
    async ({ module_id, depth }) => {
      try {
        return textResult(store.traceTo(module_id, depth));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "read_source",
    {
      description:
        "Return source lines with line numbers. Copy provenance from this output rather than " +
        "reconstructing it — that is the main source of bad citations (spec §4).",
      inputSchema: {
        file: z.string(),
        line_start: z.number().int(),
        line_end: z.number().int(),
      },
    },
    async ({ file, line_start, line_end }) => {
      try {
        return textResult(store.readSource(file, line_start, line_end));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "grep",
    {
      description: "Regex search (via `git grep`) over tracked files, returning matches with file and line.",
      inputSchema: {
        pattern: z.string(),
        glob: z.string().optional().default("*"),
      },
    },
    async ({ pattern, glob }) => {
      try {
        return textResult(store.grep(pattern, glob));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "git_context",
    {
      description: "Churn, last commit, authors, and recent commit messages for a file.",
      inputSchema: { file: z.string() },
    },
    async ({ file }) => {
      try {
        return textResult(store.gitContext(file));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "index_stats",
    {
      description: "Coverage, errors, and exclusions for the loaded index.",
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(store.indexStats());
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

async function main(): Promise<void> {
  const indexPath = process.argv[2];
  if (!indexPath) {
    console.error("usage: mcp-server <index.json>");
    process.exit(1);
  }
  const store = IndexStore.load(indexPath);
  const server = createServer(store);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
