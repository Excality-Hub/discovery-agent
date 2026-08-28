/** imports extractor (spec §3.1): import/call edges between internal modules. */
import type Parser from "tree-sitter";
import { resolveRelativeImport } from "../resolve.js";
import type { CallSite, Edge } from "../schema.js";
import { walk, type ParsedFile } from "../tsParser.js";

function stringLiteralValue(node: Parser.SyntaxNode): string | null {
  if (node.type !== "string") return null;
  const text = node.text;
  if (text.length >= 2 && '"\'`'.includes(text[0])) {
    return text.slice(1, -1);
  }
  return text;
}

export function extractImportSpecifiers(pf: ParsedFile): Array<[string, number]> {
  const sites: Array<[string, number]> = [];

  for (const node of walk(pf.tree.rootNode)) {
    if (node.type === "import_statement" || node.type === "export_statement") {
      const source = node.childForFieldName("source");
      if (source) {
        const value = stringLiteralValue(source);
        if (value) sites.push([value, pf.lineStart(node)]);
      }
      continue;
    }

    if (node.type === "call_expression") {
      const callee = node.childForFieldName("function");
      if (!callee) continue;
      const isRequire = callee.type === "identifier" && callee.text === "require";
      const isDynamicImport = callee.type === "import";
      if (!isRequire && !isDynamicImport) continue;

      const args = node.childForFieldName("arguments");
      if (!args || args.namedChildCount === 0) continue;
      const value = stringLiteralValue(args.namedChildren[0]!);
      if (value) sites.push([value, pf.lineStart(node)]);
    }
  }

  return sites;
}

export function extractImportEdges(pf: ParsedFile, moduleId: string, knownModuleIds: Set<string>): Edge[] {
  const edgesByTarget = new Map<string, Edge>();

  for (const [specifier, line] of extractImportSpecifiers(pf)) {
    const target = resolveRelativeImport(moduleId, specifier, knownModuleIds);
    if (target === null || target === moduleId) continue;

    let edge = edgesByTarget.get(target);
    if (!edge) {
      edge = { from_module: moduleId, to_module: target, kind: "import", sites: [] };
      edgesByTarget.set(target, edge);
    }
    const site: CallSite = { file: pf.path, line };
    edge.sites.push(site);
  }

  return [...edgesByTarget.values()];
}
