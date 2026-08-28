/**
 * Validator (spec §7): runs between investigations and synthesis.
 *
 * The findings JSON schema already refuses to emit a finding with zero
 * provenance records (minItems: 1) — this is where those records are checked
 * against the indexed commit, not just checked for presence. Claims that fail
 * are dropped and logged, never hedged into the output.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { Finding, InvestigationResult, Provenance } from "../investigations/schema.js";

export const DROP_RATE_THRESHOLD = 0.15;

export interface DropRecord {
  investigation: string;
  finding_id: string;
  claim: string;
  reason: string;
}

function gitShow(repoPath: string, commitSha: string, file: string): string | null {
  try {
    return execFileSync("git", ["-C", repoPath, "show", `${commitSha}:${file}`], { encoding: "utf-8" });
  } catch {
    return null;
  }
}

function structuralCheck(
  repoPath: string,
  commitSha: string,
  provenance: Provenance[],
  fileCache: Map<string, string[] | null>,
): string | null {
  if (!provenance || provenance.length === 0) return "no provenance record";

  for (const rec of provenance) {
    if (!fileCache.has(rec.file)) {
      const content = gitShow(repoPath, commitSha, rec.file);
      fileCache.set(rec.file, content !== null ? content.split("\n") : null);
    }
    const lines = fileCache.get(rec.file) ?? null;
    if (lines === null) {
      return `file '${rec.file}' does not exist at ${commitSha.slice(0, 12)}`;
    }
    const { line_start: lineStart, line_end: lineEnd } = rec;
    if (lineStart < 1 || lineEnd < lineStart || lineEnd > lines.length) {
      return `line range ${lineStart}-${lineEnd} out of bounds for '${rec.file}' (${lines.length} lines)`;
    }
  }
  return null;
}

const PLAUSIBILITY_SYSTEM_PROMPT = `\
You are checking whether cited source code plausibly supports a claim. You
will get a numbered list of (claim, source) items. For each, judge whether
the source snippet is relevant evidence for the claim and doesn't contradict
it — not whether the claim is exhaustively proven, just whether a careful
reader would accept the snippet as support for what's claimed.

Respond with only JSON matching the schema: for every item index given, one
result with that index, a plausible boolean, and a short reason only when
plausible is false.
`;

interface PlausibilityItem {
  index: number;
  claim: string;
  source: string;
}

async function plausibilityCheckBatch(items: PlausibilityItem[]): Promise<Map<number, { plausible: boolean; reason: string }>> {
  const out = new Map<number, { plausible: boolean; reason: string }>();
  if (items.length === 0) return out;

  const body = items
    .map((it) => `### Item ${it.index}\nClaim: ${it.claim}\nSource:\n${it.source}`)
    .join("\n\n");

  const schema = {
    type: "object",
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            index: { type: "integer" },
            plausible: { type: "boolean" },
            reason: { type: "string" },
          },
          required: ["index", "plausible"],
          additionalProperties: false,
        },
      },
    },
    required: ["results"],
    additionalProperties: false,
  };

  const options: Options = {
    systemPrompt: PLAUSIBILITY_SYSTEM_PROMPT,
    tools: [],
    model: "claude-haiku-4-5-20251001",
    maxTurns: 1,
    settingSources: [],
    skills: [],
    outputFormat: { type: "json_schema", schema },
  };

  let result: { results?: Array<{ index: number; plausible: boolean; reason?: string }> } | null = null;
  for await (const msg of query({ prompt: body, options })) {
    if (msg.type === "result") {
      if (msg.subtype !== "success") throw new Error(`plausibility check failed: ${JSON.stringify(msg)}`);
      result = (msg.structured_output as typeof result) ?? JSON.parse(msg.result);
    }
  }

  for (const r of result?.results ?? []) {
    out.set(r.index, { plausible: r.plausible, reason: r.reason ?? "" });
  }
  return out;
}

export interface ValidationReport {
  total_claims: number;
  dropped_count: number;
  drop_rate: number;
  dropped: DropRecord[];
}

export interface ValidateFindingsResult {
  kept: Record<string, InvestigationResult>;
  report: ValidationReport;
}

/**
 * investigationResults: {investigationName: findings result} as produced by
 * runInvestigation. Returns {kept, report}. Throws if the drop rate exceeds
 * the 15% threshold (spec §7).
 */
export async function validateFindings(
  repoPath: string,
  commitSha: string,
  investigationResults: Record<string, InvestigationResult>,
  reportPath: string,
): Promise<ValidateFindingsResult> {
  const fileCache = new Map<string, string[] | null>();
  const drops: DropRecord[] = [];
  const kept: Record<string, InvestigationResult> = {};
  const plausibilityBatch: PlausibilityItem[] = [];
  const batchLookup: Array<{ invName: string; finding: Finding }> = [];

  let total = 0;
  for (const [invName, result] of Object.entries(investigationResults)) {
    const survivors: Finding[] = [];
    for (const finding of result.findings) {
      total += 1;
      const reason = structuralCheck(repoPath, commitSha, finding.provenance, fileCache);
      if (reason) {
        drops.push({ investigation: invName, finding_id: finding.id, claim: finding.claim, reason });
        continue;
      }

      const prov = finding.provenance[0];
      const lines = fileCache.get(prov.file) ?? [];
      const snippet = lines.slice(prov.line_start - 1, prov.line_end).join("\n");
      const idx = plausibilityBatch.length;
      plausibilityBatch.push({ index: idx, claim: finding.claim, source: snippet });
      batchLookup.push({ invName, finding });
      survivors.push(finding);
    }
    kept[invName] = { ...result, findings: survivors };
  }

  const plausibility = await plausibilityCheckBatch(plausibilityBatch);

  batchLookup.forEach(({ invName, finding }, idx) => {
    const verdict = plausibility.get(idx);
    if (verdict && !verdict.plausible) {
      drops.push({
        investigation: invName,
        finding_id: finding.id,
        claim: finding.claim,
        reason: `implausible: ${verdict.reason}`,
      });
      kept[invName].findings = kept[invName].findings.filter((f) => f.id !== finding.id);
    }
  });

  const dropRate = total ? drops.length / total : 0;
  const report: ValidationReport = {
    total_claims: total,
    dropped_count: drops.length,
    drop_rate: dropRate,
    dropped: drops,
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  if (dropRate > DROP_RATE_THRESHOLD) {
    throw new Error(
      `validator: ${(dropRate * 100).toFixed(1)}% of claims dropped (> ${DROP_RATE_THRESHOLD * 100}% ` +
        "threshold) — run is not trustworthy",
    );
  }

  return { kept, report };
}
