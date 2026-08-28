/**
 * Synthesis: integration-contracts.md (spec §6).
 *
 * One row per boundary interface: claim, confidence, evidence. Synthesis may
 * reorganize and deduplicate findings but may not introduce a claim that
 * isn't in the findings set, and must carry provenance through untouched.
 */
import type { InvestigationResult } from "../investigations/schema.js";

export function renderIntegrationContracts(boundaryResult: InvestigationResult): string {
  const lines: string[] = [
    "# Integration Contracts",
    "",
    "One row per boundary interface found by the `boundary` investigation. " +
      "Evidence cites the indexed commit directly — check it.",
    "",
    "| # | Claim | Confidence | Evidence |",
    "|---|-------|------------|----------|",
  ];

  boundaryResult.findings.forEach((finding, i) => {
    const evidence = finding.provenance
      .map((p) => `\`${p.file}:${p.line_start}-${p.line_end}\``)
      .join("; ");
    const claim = finding.claim.replace(/\|/g, "\\|");
    lines.push(`| ${i + 1} | ${claim} | ${finding.confidence} | ${evidence} |`);
  });

  lines.push(
    "",
    "## Unknowns",
    "",
    "Everything this investigation could not determine — see also `unknowns.md`:",
    "",
  );
  for (const u of boundaryResult.unknowns) {
    lines.push(`- **${u.question}**`);
    lines.push(`  - why: ${u.why}`);
    lines.push(`  - how to resolve: ${u.how_to_resolve}`);
  }

  return lines.join("\n") + "\n";
}
