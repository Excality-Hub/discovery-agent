/**
 * Shared tree-sitter setup for the TypeScript/JavaScript extractors.
 *
 * Parsing is done once per file and the resulting tree is handed to each
 * AST-based extractor (symbols, imports, entrypoints), so a single indexer
 * pass over a file only pays the parse cost once. Extractors remain
 * independent in the failure-isolation sense: each is wrapped in its own
 * try/catch by the caller.
 */
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import Parser from "tree-sitter";
import TypeScriptLangs from "tree-sitter-typescript";
import JavaScriptLang from "tree-sitter-javascript";

export type Language = "typescript" | "javascript";

export const EXT_TO_LANGUAGE: Record<string, Language> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
};

export const SUPPORTED_EXTENSIONS = new Set(Object.keys(EXT_TO_LANGUAGE));

const parserTs = new Parser();
parserTs.setLanguage(TypeScriptLangs.typescript);

const parserTsx = new Parser();
parserTsx.setLanguage(TypeScriptLangs.tsx);

const parserJs = new Parser();
parserJs.setLanguage(JavaScriptLang);

function parserFor(path: string): Parser {
  const ext = extname(path).toLowerCase();
  if (ext === ".tsx") return parserTsx;
  if (ext === ".ts") return parserTs;
  return parserJs;
}

export interface ParsedFile {
  /** Repo-root-relative POSIX path — this is what ends up in provenance records. */
  path: string;
  language: Language;
  source: Buffer;
  tree: Parser.Tree;
  lineStart(node: Parser.SyntaxNode): number;
  lineEnd(node: Parser.SyntaxNode): number;
}

/**
 * @param absPath filesystem path to read and parse
 * @param relPath repo-root-relative POSIX path to record as provenance
 */
export function parseFile(absPath: string, relPath: string): ParsedFile {
  const source = readFileSync(absPath);
  const parser = parserFor(absPath);
  const tree = parser.parse(source.toString("utf-8"));
  const language = EXT_TO_LANGUAGE[extname(absPath).toLowerCase()];

  return {
    path: relPath,
    language,
    source,
    tree,
    lineStart: (node) => node.startPosition.row + 1,
    lineEnd: (node) => node.endPosition.row + 1,
  };
}

/** Depth-first pre-order traversal over a tree-sitter node. */
export function* walk(node: Parser.SyntaxNode): Generator<Parser.SyntaxNode> {
  const stack: Parser.SyntaxNode[] = [node];
  while (stack.length) {
    const current = stack.pop()!;
    yield current;
    for (let i = current.children.length - 1; i >= 0; i--) {
      stack.push(current.children[i]);
    }
  }
}
