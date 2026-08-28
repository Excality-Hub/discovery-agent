#!/usr/bin/env node
/**
 * discovery-agent CLI.
 *
 * `discover` (step 1, spec §10): a TypeScript/JavaScript indexer producing a
 * valid index.json. No model calls.
 *
 * `investigate-boundary` (step 3, spec §10): runs the boundary investigation
 * against an existing index, validates its findings, and writes
 * integration-contracts.md. Makes model calls.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve as resolvePath } from "node:path";

import { walkRepoFiles } from "./indexer/exclusions.js";
import { extractEntrypoints } from "./indexer/extractors/entrypoints.js";
import { extractImportEdges } from "./indexer/extractors/imports.js";
import { extractDependencies, findBinEntries, resolveScriptPath } from "./indexer/extractors/manifests.js";
import { extractSymbols } from "./indexer/extractors/symbols.js";
import { assignLiveness } from "./indexer/graph.js";
import { collectHistory, getCommitSha } from "./indexer/gitUtils.js";
import type { Entrypoint, ErrorRecord, Index, Module } from "./indexer/schema.js";
import { EXT_TO_LANGUAGE, SUPPORTED_EXTENSIONS, parseFile, type ParsedFile } from "./indexer/tsParser.js";

const LANGUAGE_LABEL: Record<string, string> = { typescript: "TypeScript", javascript: "JavaScript" };

function toPosix(p: string): string {
  return p.split("/").join("/").replace(/\\/g, "/");
}

/** Matches Python's str.splitlines() count: a trailing newline doesn't add a line. */
function countLines(content: string): number {
  if (content === "") return 0;
  const parts = content.split("\n");
  return content.endsWith("\n") ? parts.length - 1 : parts.length;
}

function moduleIdFor(absPath: string, root: string): string {
  return toPosix(relative(root, absPath));
}

export function buildIndex(repoPath: string): Index {
  const start = Date.now();
  const root = resolvePath(repoPath);

  let commitSha: string;
  try {
    commitSha = getCommitSha(root);
  } catch (err) {
    console.error(`error: ${root} is not a git repository (${err})`);
    process.exit(1);
  }

  const errors: ErrorRecord[] = [];
  const { sourceFiles, manifestFiles, excluded } = walkRepoFiles(
    root,
    SUPPORTED_EXTENSIONS,
    new Set(["package.json"]),
  );

  const modules: Module[] = [];
  const locByLanguage: Record<string, number> = {};
  const knownModuleIds = new Set(sourceFiles.map((p) => moduleIdFor(p, root)));
  const parsedByModule = new Map<string, ParsedFile>();

  for (const absPath of sourceFiles) {
    const moduleId = moduleIdFor(absPath, root);
    const language = EXT_TO_LANGUAGE[absPath.slice(absPath.lastIndexOf("."))]!;
    let loc: number;
    try {
      loc = countLines(readFileSync(absPath, "utf-8"));
    } catch (err) {
      errors.push({ extractor: "symbols", file: moduleId, message: String(err) });
      continue;
    }
    locByLanguage[LANGUAGE_LABEL[language]] = (locByLanguage[LANGUAGE_LABEL[language]] ?? 0) + loc;
    modules.push({
      id: moduleId,
      path: moduleId,
      language,
      loc,
      liveness: "unknown",
      last_commit_days: null,
      commits_12mo: 0,
      authors: [],
    });

    try {
      parsedByModule.set(moduleId, parseFile(absPath, moduleId));
    } catch (err) {
      errors.push({ extractor: "parser", file: moduleId, message: String(err) });
    }
  }

  const symbols = [];
  for (const [moduleId, pf] of parsedByModule) {
    try {
      symbols.push(...extractSymbols(pf, moduleId));
    } catch (err) {
      errors.push({ extractor: "symbols", file: moduleId, message: String(err) });
    }
  }

  const edges = [];
  for (const [moduleId, pf] of parsedByModule) {
    try {
      edges.push(...extractImportEdges(pf, moduleId, knownModuleIds));
    } catch (err) {
      errors.push({ extractor: "imports", file: moduleId, message: String(err) });
    }
  }

  const entrypoints: Entrypoint[] = [];
  for (const [moduleId, pf] of parsedByModule) {
    try {
      entrypoints.push(...extractEntrypoints(pf, moduleId));
    } catch (err) {
      errors.push({ extractor: "entrypoints", file: moduleId, message: String(err) });
    }
  }

  const dependencies = [];
  for (const absManifestPath of manifestFiles) {
    const relManifestPath = moduleIdFor(absManifestPath, root);
    try {
      dependencies.push(...extractDependencies(absManifestPath, relManifestPath));
    } catch (err) {
      errors.push({ extractor: "manifests", file: relManifestPath, message: String(err) });
    }

    try {
      for (const { name, scriptPath, line } of findBinEntries(absManifestPath)) {
        const absScriptPath = resolveScriptPath(absManifestPath, scriptPath);
        const targetModuleId = moduleIdFor(absScriptPath, root);
        if (!knownModuleIds.has(targetModuleId)) continue;
        entrypoints.push({
          id: `ep:cli:${name}`,
          kind: "cli",
          descriptor: `bin: ${name}`,
          module_id: targetModuleId,
          file: relManifestPath,
          line,
        });
      }
    } catch (err) {
      errors.push({ extractor: "entrypoints", file: relManifestPath, message: String(err) });
    }
  }

  try {
    const history = collectHistory(root);
    for (const module of modules) {
      const fh = history.get(module.path);
      if (fh) {
        module.last_commit_days = fh.lastCommitDays;
        module.commits_12mo = fh.commits12mo;
        module.authors = [...fh.authors].sort();
      }
    }
  } catch (err) {
    errors.push({ extractor: "history", file: ".", message: String(err) });
  }

  assignLiveness(modules, edges, entrypoints, true);

  const durationMs = Date.now() - start;

  return {
    meta: {
      repo_path: root,
      commit_sha: commitSha,
      indexed_at: new Date().toISOString(),
      loc_by_language: locByLanguage,
      duration_ms: durationMs,
    },
    errors,
    excluded,
    modules,
    symbols,
    edges,
    entrypoints,
    egress: [],
    data: [],
    config: [],
    dependencies,
    tests: [],
  };
}

const AUTH_ERROR_SIGNALS = [
  "authentication_failed",
  "anthropic_api_key",
  "not logged in",
  "invalid api key",
  "unauthorized",
];

export function isAuthError(err: unknown): boolean {
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return AUTH_ERROR_SIGNALS.some((signal) => message.includes(signal));
}

const KNOWN_COMMANDS = ["discover", "investigate-boundary", "run"] as const;
type KnownCommand = (typeof KNOWN_COMMANDS)[number];

export function resolveDispatch(argv: string[]): { command: KnownCommand | null; rest: string[] } {
  const [first, ...rest] = argv;
  if (first === undefined) {
    return { command: null, rest: [] };
  }
  if ((KNOWN_COMMANDS as readonly string[]).includes(first)) {
    return { command: first as KnownCommand, rest };
  }
  return { command: "run", rest: argv };
}

export function parseRunArgs(rest: string[]): { repoPath: string; yes: boolean } {
  const repoPath = rest[0];
  if (!repoPath || repoPath.startsWith("--")) {
    throw new Error("usage: discovery-agent run <repo_path> [--yes]");
  }
  return { repoPath, yes: rest.includes("--yes") };
}

async function runInvestigateBoundary(indexPath: string, outputDir: string | undefined): Promise<void> {
  const { NAME: BOUNDARY_NAME, runBoundaryInvestigation } = await import("./agent/investigations/boundary.js");
  const { renderIntegrationContracts } = await import("./agent/synthesis/integrationContracts.js");
  const { validateFindings } = await import("./agent/validator/validator.js");

  const resolvedOutputDir = outputDir ?? dirname(indexPath);
  mkdirSync(resolvedOutputDir, { recursive: true });

  const indexData = JSON.parse(readFileSync(indexPath, "utf-8"));
  const repoPath: string = indexData.meta.repo_path;
  const commitSha: string = indexData.meta.commit_sha;

  console.log("running boundary investigation...");
  const boundaryResult = await runBoundaryInvestigation(indexPath);

  console.log("validating findings...");
  const validated = await validateFindings(
    repoPath,
    commitSha,
    { [BOUNDARY_NAME]: boundaryResult },
    resolvePath(resolvedOutputDir, "validation-report.json"),
  );

  const keptBoundary = validated.kept[BOUNDARY_NAME]!;
  const { report } = validated;
  console.log(
    `validator: kept ${keptBoundary.findings.length}/${report.total_claims} claims ` +
      `(dropped ${report.dropped_count}, ${(report.drop_rate * 100).toFixed(1)}%)`,
  );

  const artifactPath = resolvePath(resolvedOutputDir, "integration-contracts.md");
  writeFileSync(artifactPath, renderIntegrationContracts(keptBoundary));
  console.log(`wrote ${artifactPath}`);
}

async function confirm(message: string): Promise<boolean> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`${message} [Y/n] `);
    return !answer.trim().toLowerCase().startsWith("n");
  } finally {
    rl.close();
  }
}

async function runCommand(repoPath: string, yes: boolean): Promise<void> {
  const indexPath = resolvePath(repoPath, ".discovery", "index.json");

  const index = buildIndex(repoPath);
  mkdirSync(dirname(indexPath), { recursive: true });
  writeFileSync(indexPath, JSON.stringify(index, null, 2));
  console.log(`indexed ${index.modules.length} modules in ${index.meta.duration_ms}ms`);

  if (!yes) {
    const proceed = await confirm("\nNext: running the boundary investigation (calls Claude, ~1-2 min). Continue?");
    if (!proceed) {
      console.log("stopped before the boundary investigation.");
      return;
    }
  }

  try {
    await runInvestigateBoundary(indexPath, undefined);
  } catch (err) {
    if (isAuthError(err)) {
      console.error(
        "\nNo Claude auth found. Run `claude login` in your terminal, then try again.\n" +
          "(Or set ANTHROPIC_API_KEY if you have one.)",
      );
      process.exit(1);
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const { command, rest } = resolveDispatch(process.argv.slice(2));

  if (command === "discover") {
    const repoPath = rest[0];
    if (!repoPath) {
      console.error("usage: discovery-agent discover <repo_path> [-o output.json]");
      process.exit(1);
    }
    const outIdx = rest.indexOf("-o") !== -1 ? rest.indexOf("-o") : rest.indexOf("--output");
    const outputPath = outIdx !== -1 ? rest[outIdx + 1] : resolvePath(repoPath, ".discovery", "index.json");

    const index = buildIndex(repoPath);
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, JSON.stringify(index, null, 2));
    console.log(`wrote ${outputPath}`);
    console.log(
      `modules=${index.modules.length} symbols=${index.symbols.length} ` +
        `edges=${index.edges.length} entrypoints=${index.entrypoints.length} ` +
        `dependencies=${index.dependencies.length} errors=${index.errors.length} ` +
        `duration_ms=${index.meta.duration_ms}`,
    );
    return;
  }

  if (command === "investigate-boundary") {
    const indexPath = rest[0];
    if (!indexPath) {
      console.error("usage: discovery-agent investigate-boundary <index.json> [-o output_dir]");
      process.exit(1);
    }
    const outIdx = rest.indexOf("-o") !== -1 ? rest.indexOf("-o") : rest.indexOf("--output-dir");
    const outputDir = outIdx !== -1 ? rest[outIdx + 1] : undefined;
    await runInvestigateBoundary(indexPath, outputDir);
    return;
  }

  if (command === "run") {
    let args: { repoPath: string; yes: boolean };
    try {
      args = parseRunArgs(rest);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
    await runCommand(args.repoPath, args.yes);
    return;
  }

  console.error("usage: discovery-agent <repo_path> [--yes]  (or: discover|investigate-boundary|run ...)");
  process.exit(1);
}

const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
