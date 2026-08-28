/** symbols extractor (spec §3.1): modules, classes, functions with file/line ranges. */
import type Parser from "tree-sitter";
import type { Symbol as IndexSymbol } from "../schema.js";
import { walk, type ParsedFile } from "../tsParser.js";

const KIND_BY_NODE_TYPE: Record<string, string> = {
  class_declaration: "class",
  interface_declaration: "interface",
  type_alias_declaration: "type",
  function_declaration: "function",
  method_definition: "method",
  enum_declaration: "enum",
};

function nameOf(node: Parser.SyntaxNode): string | null {
  const nameNode = node.childForFieldName("name");
  return nameNode ? nameNode.text : null;
}

function arrowFunctionSymbols(pf: ParsedFile, moduleId: string, counter: { n: number }): IndexSymbol[] {
  const out: IndexSymbol[] = [];
  for (const node of walk(pf.tree.rootNode)) {
    if (node.type !== "variable_declarator") continue;
    const nameNode = node.childForFieldName("name");
    const valueNode = node.childForFieldName("value");
    if (!nameNode || !valueNode) continue;
    if (valueNode.type !== "arrow_function" && valueNode.type !== "function_expression") continue;

    counter.n += 1;
    out.push({
      id: `sym:${moduleId}:${counter.n}`,
      module_id: moduleId,
      kind: "function",
      name: nameNode.text,
      file: pf.path,
      line_start: pf.lineStart(node),
      line_end: pf.lineEnd(valueNode),
    });
  }
  return out;
}

export function extractSymbols(pf: ParsedFile, moduleId: string): IndexSymbol[] {
  const symbols: IndexSymbol[] = [];
  const counter = { n: 0 };

  for (const node of walk(pf.tree.rootNode)) {
    const kind = KIND_BY_NODE_TYPE[node.type];
    if (!kind) continue;
    const name = nameOf(node);
    if (!name) continue;

    counter.n += 1;
    symbols.push({
      id: `sym:${moduleId}:${counter.n}`,
      module_id: moduleId,
      kind,
      name,
      file: pf.path,
      line_start: pf.lineStart(node),
      line_end: pf.lineEnd(node),
    });
  }

  symbols.push(...arrowFunctionSymbols(pf, moduleId, counter));
  return symbols;
}
