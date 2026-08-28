/**
 * manifests extractor (spec §3.1): declared dependencies with versions.
 *
 * v1 covers package.json (npm/yarn/pnpm). JSON has no native line info, so
 * line numbers are recovered by tracking brace depth while re-scanning the
 * raw text — the dependency object itself is never reconstructed from that
 * scan, only the line each key appears on.
 */
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { Dependency } from "../schema.js";

const DEPENDENCY_SECTIONS: Record<string, string> = {
  dependencies: "runtime",
  devDependencies: "dev",
  peerDependencies: "peer",
  optionalDependencies: "optional",
};

const SECTION_HEADER_RE = new RegExp(`^\\s*"(${Object.keys(DEPENDENCY_SECTIONS).join("|")})"\\s*:\\s*\\{`);
const KEY_LINE_RE = /^\s*"((?:[^"\\]|\\.)+)"\s*:/;

function unescapeJsonKey(raw: string): string {
  return JSON.parse(`"${raw}"`);
}

function lineNumbersForSection(text: string, section: string): Map<string, number> {
  const lines = text.split("\n");
  let depth = 0;
  let sectionDepth: number | null = null;
  const result = new Map<string, number>();

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (sectionDepth === null) {
      const header = SECTION_HEADER_RE.exec(line);
      if (header && header[1] === section) {
        sectionDepth = depth + 1;
        depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
        return;
      }
    } else if (depth === sectionDepth) {
      const keyMatch = KEY_LINE_RE.exec(line);
      if (keyMatch) {
        result.set(unescapeJsonKey(keyMatch[1]), lineNo);
      }
    }

    depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
    if (sectionDepth !== null && depth < sectionDepth) {
      sectionDepth = null;
    }
  });

  return result;
}

/**
 * @param absPath filesystem path to read
 * @param relPath repo-root-relative POSIX path to record as provenance
 */
export function extractDependencies(absPath: string, relPath: string): Dependency[] {
  const text = readFileSync(absPath, "utf-8");
  const data = JSON.parse(text);

  const deps: Dependency[] = [];
  for (const [section, scope] of Object.entries(DEPENDENCY_SECTIONS)) {
    const sectionData = data[section];
    if (!sectionData || typeof sectionData !== "object") continue;

    const lineByName = lineNumbersForSection(text, section);
    for (const [name, version] of Object.entries(sectionData)) {
      if (typeof version !== "string") continue;
      const line = lineByName.get(name);
      if (line === undefined) continue; // no provenance, no fact (spec §3.4)
      deps.push({ name, version, manifest_file: relPath, scope });
    }
  }
  return deps;
}

export interface BinEntry {
  name: string;
  scriptPath: string;
  line: number;
}

/** Returns (bin_name, relative_script_path, line) for package.json "bin". */
export function findBinEntries(packageJsonPath: string): BinEntry[] {
  const text = readFileSync(packageJsonPath, "utf-8");
  const data = JSON.parse(text);
  let binField = data.bin;
  if (binField === undefined) return [];

  if (typeof binField === "string") {
    binField = { [data.name ?? "cli"]: binField };
  }
  if (typeof binField !== "object") return [];

  const lines = text.split("\n");
  let depth = 0;
  let sectionDepth: number | null = null;
  const out: BinEntry[] = [];

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (sectionDepth === null) {
      if (/^\s*"bin"\s*:\s*\{/.test(line)) {
        sectionDepth = depth + 1;
      }
    } else if (depth === sectionDepth) {
      const keyMatch = KEY_LINE_RE.exec(line);
      if (keyMatch) {
        const name = unescapeJsonKey(keyMatch[1]);
        if (name in binField) {
          out.push({ name, scriptPath: binField[name], line: lineNo });
        }
      }
    }
    depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
    if (sectionDepth !== null && depth < sectionDepth) {
      sectionDepth = null;
    }
  });

  if (typeof data.bin === "string") {
    for (let idx = 0; idx < lines.length; idx++) {
      if (/^\s*"bin"\s*:\s*"/.test(lines[idx])) {
        out.push({ name: data.name ?? "cli", scriptPath: data.bin, line: idx + 1 });
        break;
      }
    }
  }

  return out;
}

export function resolveScriptPath(packageJsonPath: string, scriptPath: string): string {
  return isAbsolute(scriptPath) ? scriptPath : join(dirname(packageJsonPath), scriptPath);
}
