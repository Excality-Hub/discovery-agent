/**
 * Loads index.json and answers the queries the MCP tools need.
 *
 * Kept separate from the MCP transport layer so it can be unit-tested and
 * reused directly by investigations that want to skip the MCP wire protocol
 * (the spec requires investigations and a human at a terminal use the *same
 * surface* — this module is that surface's implementation).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve as resolvePath, sep } from "node:path";
import type { Edge, Index, Module, Entrypoint } from "../indexer/schema.js";

export const SLICE_NAMES = [
  "modules",
  "symbols",
  "edges",
  "entrypoints",
  "egress",
  "data",
  "config",
  "dependencies",
  "tests",
  "errors",
  "excluded",
] as const;
export type SliceName = (typeof SLICE_NAMES)[number];

function matchesFilter(row: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    if (key.endsWith("_contains")) {
      const field = key.slice(0, -"_contains".length);
      const actual = row[field];
      if (typeof actual !== "string" || !actual.toLowerCase().includes(String(expected).toLowerCase())) {
        return false;
      }
      continue;
    }
    const actual = row[key];
    if (Array.isArray(actual)) {
      if (!actual.includes(expected)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

export interface TracePathStep {
  from_module: string;
  to_module: string;
  kind: string;
  sites: { file: string; line: number }[];
}

export interface TracePath {
  module_id: string;
  steps: TracePathStep[];
}

export class IndexStore {
  readonly index: Index;
  readonly repoRoot: string;
  private modulesById = new Map<string, Module>();
  private entrypointsById = new Map<string, Entrypoint>();
  private forwardAdjacency = new Map<string, Edge[]>();
  private reverseAdjacency = new Map<string, Edge[]>();

  constructor(index: Index, repoRoot: string) {
    this.index = index;
    this.repoRoot = repoRoot;
    for (const m of index.modules) this.modulesById.set(m.id, m);
    for (const e of index.entrypoints) this.entrypointsById.set(e.id, e);
    for (const edge of index.edges) {
      this.pushAdjacency(this.forwardAdjacency, edge.from_module, edge);
      this.pushAdjacency(this.reverseAdjacency, edge.to_module, edge);
    }
  }

  private pushAdjacency(map: Map<string, Edge[]>, key: string, edge: Edge): void {
    const list = map.get(key) ?? [];
    list.push(edge);
    map.set(key, list);
  }

  static load(indexPath: string): IndexStore {
    const data = JSON.parse(readFileSync(indexPath, "utf-8")) as Index;
    return new IndexStore(data, data.meta.repo_path);
  }

  queryIndex(slice: string, filter?: Record<string, unknown>): unknown[] {
    if (!(SLICE_NAMES as readonly string[]).includes(slice)) {
      throw new Error(`unknown slice '${slice}'; must be one of ${SLICE_NAMES.join(", ")}`);
    }
    const rows = this.index[slice as SliceName] as unknown as Record<string, unknown>[];
    if (filter && Object.keys(filter).length > 0) {
      return rows.filter((r) => matchesFilter(r, filter));
    }
    return rows;
  }

  findSymbol(pattern: string, regex = false): unknown[] {
    const match = regex
      ? (name: string) => new RegExp(pattern).test(name)
      : (name: string) => name.toLowerCase().includes(pattern.toLowerCase());
    return this.index.symbols.filter((s) => match(s.name));
  }

  traceFrom(entrypointId: string, depth = 5): { entrypoint: Entrypoint; paths: TracePath[] } {
    const ep = this.entrypointsById.get(entrypointId);
    if (!ep) throw new Error(`unknown entrypoint_id '${entrypointId}'`);
    const paths = this.bfsPaths(ep.module_id, this.forwardAdjacency, depth, true);
    return { entrypoint: ep, paths };
  }

  traceTo(moduleId: string, depth = 5): { module_id: string; paths: TracePath[] } {
    if (!this.modulesById.has(moduleId)) throw new Error(`unknown module_id '${moduleId}'`);
    const paths = this.bfsPaths(moduleId, this.reverseAdjacency, depth, false);
    return { module_id: moduleId, paths };
  }

  private bfsPaths(start: string, adjacency: Map<string, Edge[]>, depth: number, forward: boolean): TracePath[] {
    const paths: TracePath[] = [];
    const queue: Array<{ node: string; trail: TracePathStep[] }> = [{ node: start, trail: [] }];
    const visitedEdges = new Set<string>();

    while (queue.length) {
      const { node: current, trail } = queue.shift()!;
      if (trail.length >= depth) continue;

      for (const edge of adjacency.get(current) ?? []) {
        const other = forward ? edge.to_module : edge.from_module;
        const key = `${edge.from_module}->${edge.to_module}`;
        if (visitedEdges.has(key)) continue;
        visitedEdges.add(key);

        const step: TracePathStep = {
          from_module: edge.from_module,
          to_module: edge.to_module,
          kind: edge.kind,
          sites: edge.sites,
        };
        const newTrail = [...trail, step];
        paths.push({ module_id: other, steps: newTrail });
        queue.push({ node: other, trail: newTrail });
      }
    }

    return paths;
  }

  readSource(file: string, lineStart: number, lineEnd: number): { line: number; text: string }[] {
    const fullPath = resolvePath(this.repoRoot, file);
    const rootResolved = resolvePath(this.repoRoot);
    if (fullPath !== rootResolved && !fullPath.startsWith(rootResolved + sep)) {
      throw new Error("file escapes repo root");
    }
    let content: string;
    try {
      content = readFileSync(fullPath, "utf-8");
    } catch {
      throw new Error(`file not found: ${file}`);
    }
    const lines = content.split("\n");
    const out: { line: number; text: string }[] = [];
    for (let i = Math.max(1, lineStart); i <= Math.min(lines.length, lineEnd); i++) {
      out.push({ line: i, text: lines[i - 1] });
    }
    return out;
  }

  grep(pattern: string, glob = "*"): { file: string; line: number; text: string }[] {
    let result: { status: number | null; stdout: string; stderr: string };
    try {
      const stdout = execFileSync(
        "git",
        ["-C", this.repoRoot, "grep", "-n", "-I", "-E", pattern, "--", glob],
        { encoding: "utf-8" },
      );
      result = { status: 0, stdout, stderr: "" };
    } catch (err: any) {
      if (err.status === 1) {
        result = { status: 1, stdout: err.stdout ?? "", stderr: "" };
      } else {
        throw new Error(err.stderr ?? String(err));
      }
    }

    const matches: { file: string; line: number; text: string }[] = [];
    for (const line of result.stdout.split("\n")) {
      if (!line) continue;
      const firstColon = line.indexOf(":");
      if (firstColon === -1) continue;
      const filePart = line.slice(0, firstColon);
      const rest = line.slice(firstColon + 1);
      const secondColon = rest.indexOf(":");
      if (secondColon === -1) continue;
      const lineNoStr = rest.slice(0, secondColon);
      const text = rest.slice(secondColon + 1);
      if (!/^\d+$/.test(lineNoStr)) continue;
      matches.push({ file: filePart, line: Number(lineNoStr), text });
    }
    return matches;
  }

  gitContext(file: string, maxMessages = 5): Record<string, unknown> {
    const module = this.modulesById.get(file);
    const out: Record<string, unknown> = {
      file,
      commits_12mo: module?.commits_12mo ?? null,
      last_commit_days: module?.last_commit_days ?? null,
      authors: module?.authors ?? [],
    };

    let stdout: string;
    try {
      stdout = execFileSync(
        "git",
        ["-C", this.repoRoot, "log", `-${maxMessages}`, "--pretty=format:%h|%aI|%an|%s", "--", file],
        { encoding: "utf-8" },
      );
    } catch (err: any) {
      throw new Error(err.stderr ?? String(err));
    }

    const recent = [];
    for (const line of stdout.split("\n")) {
      if (!line) continue;
      const [sha, date, author, ...rest] = line.split("|");
      recent.push({ sha, date, author, subject: rest.join("|") });
    }
    out.recent_commits = recent;
    return out;
  }

  indexStats(): Record<string, unknown> {
    const counts: Record<string, number> = {};
    for (const slice of SLICE_NAMES) counts[slice] = (this.index[slice] as unknown[]).length;
    return {
      meta: this.index.meta,
      counts,
      errors: this.index.errors,
      excluded: this.index.excluded,
    };
  }
}
