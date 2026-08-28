/**
 * Resolve a relative import specifier to a module id within the index.
 *
 * Module ids are POSIX-style paths relative to the repo root. Only relative
 * specifiers (`./x`, `../x`) are resolved to internal edges; bare specifiers
 * (`express`, `@scope/pkg`) are external packages, already captured by the
 * manifests extractor, and are not part of the import/call graph.
 */
import { SUPPORTED_EXTENSIONS } from "./tsParser.js";

const CANDIDATE_SUFFIXES = ["", ...SUPPORTED_EXTENSIONS, ...[...SUPPORTED_EXTENSIONS].map((ext) => `/index${ext}`)];

function normalizeParts(baseParts: string[], specifier: string): string[] {
  const parts = [...baseParts];
  for (const part of specifier.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts;
}

export function resolveRelativeImport(
  fromModuleId: string,
  specifier: string,
  knownModuleIds: Set<string>,
): string | null {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) return null;

  const baseParts = fromModuleId.split("/").slice(0, -1);
  const targetParts = normalizeParts(baseParts, specifier);
  const target = targetParts.join("/");

  for (const suffix of CANDIDATE_SUFFIXES) {
    const candidate = target + suffix;
    if (knownModuleIds.has(candidate)) return candidate;
  }
  return null;
}
