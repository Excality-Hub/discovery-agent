/**
 * entrypoints extractor (spec §3.1): HTTP routes, queue consumers, scheduled
 * jobs, CLI mains, event handlers — all AST-derived, per spec §3.1's rule
 * that regex is never the primary source for structural facts.
 */
import type Parser from "tree-sitter";
import type { Entrypoint, EntrypointKind } from "../schema.js";
import { walk, type ParsedFile } from "../tsParser.js";

const HTTP_METHODS = new Set(["get", "post", "put", "delete", "patch", "options", "head", "all"]);
const QUEUE_METHODS = new Set(["consume", "subscribe"]);
const SCHEDULE_OBJECT_HINTS = ["cron", "scheduler", "schedule"];
const SCHEDULE_METHODS = new Set(["schedule", "scheduleJob"]);

function stringLiteralValue(node: Parser.SyntaxNode | null): string | null {
  if (node === null || node.type !== "string") return null;
  const text = node.text;
  if (text.length >= 2 && '"\'`'.includes(text[0])) return text.slice(1, -1);
  return text;
}

function memberCallee(node: Parser.SyntaxNode): { obj: Parser.SyntaxNode; prop: Parser.SyntaxNode } | null {
  const callee = node.childForFieldName("function");
  if (!callee || callee.type !== "member_expression") return null;
  const obj = callee.childForFieldName("object");
  const prop = callee.childForFieldName("property");
  if (!obj || !prop) return null;
  return { obj, prop };
}

function firstStringArg(node: Parser.SyntaxNode): string | null {
  const args = node.childForFieldName("arguments");
  if (!args || args.namedChildCount === 0) return null;
  return stringLiteralValue(args.namedChildren[0]!);
}

function hasShebangCli(pf: ParsedFile): boolean {
  const firstLine = pf.source.subarray(0, 64).toString("utf-8").split("\n")[0] ?? "";
  return firstLine.startsWith("#!") && firstLine.includes("node");
}

export function extractEntrypoints(pf: ParsedFile, moduleId: string): Entrypoint[] {
  const entrypoints: Entrypoint[] = [];
  const counter = { n: 0 };

  const make = (kind: EntrypointKind, descriptor: string, node: Parser.SyntaxNode): Entrypoint => {
    counter.n += 1;
    return {
      id: `ep:${moduleId}:${counter.n}`,
      kind,
      descriptor,
      module_id: moduleId,
      file: pf.path,
      line: pf.lineStart(node),
    };
  };

  let shebangEmitted = false;

  for (const node of walk(pf.tree.rootNode)) {
    if (node.type === "program" && !shebangEmitted && hasShebangCli(pf)) {
      shebangEmitted = true;
      entrypoints.push(make("cli", "shebang executable", node));
    }

    if (node.type !== "call_expression") continue;

    const member = memberCallee(node);
    if (!member) continue;
    const propName = member.prop.text;
    const objName = member.obj.text;

    if (HTTP_METHODS.has(propName)) {
      const path = firstStringArg(node);
      if (path !== null) entrypoints.push(make("http", `${propName.toUpperCase()} ${path}`, node));
      continue;
    }

    if (QUEUE_METHODS.has(propName)) {
      const arg = firstStringArg(node);
      const descriptor = arg ? `${objName}.${propName}(${arg})` : `${objName}.${propName}(...)`;
      entrypoints.push(make("queue", descriptor, node));
      continue;
    }

    if (SCHEDULE_METHODS.has(propName) && SCHEDULE_OBJECT_HINTS.some((h) => objName.toLowerCase().includes(h))) {
      const arg = firstStringArg(node);
      const descriptor = arg ? `${objName}.${propName}(${arg})` : `${objName}.${propName}(...)`;
      entrypoints.push(make("schedule", descriptor, node));
      continue;
    }

    if (propName === "on") {
      const arg = firstStringArg(node);
      if (arg) entrypoints.push(make("event", `${objName}.on('${arg}')`, node));
      continue;
    }
  }

  return entrypoints;
}
