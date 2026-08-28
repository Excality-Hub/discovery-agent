/**
 * Findings schema shared by every investigation (spec §5.1).
 *
 * `unknowns` is mandatory and, per spec, must not be empty on a real repo —
 * an investigation returning no unknowns means the model filled gaps instead
 * of reporting them.
 */

export interface Provenance {
  file: string;
  line_start: number;
  line_end: number;
}

export interface Finding {
  id: string;
  claim: string;
  provenance: Provenance[];
  confidence: "high" | "medium" | "low";
  severity?: "info" | "low" | "medium" | "high";
  notes?: string;
}

export interface Unknown {
  question: string;
  why: string;
  how_to_resolve: string;
}

export interface InvestigationResult {
  investigation: string;
  findings: Finding[];
  unknowns: Unknown[];
}

export function findingsJsonSchema(investigationName: string, includeSeverity = false): Record<string, unknown> {
  const findingProperties: Record<string, unknown> = {
    id: { type: "string" },
    claim: { type: "string", description: "A single declarative sentence." },
    provenance: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          file: { type: "string" },
          line_start: { type: "integer" },
          line_end: { type: "integer" },
        },
        required: ["file", "line_start", "line_end"],
        additionalProperties: false,
      },
    },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    notes: { type: "string" },
  };
  const required = ["id", "claim", "provenance", "confidence"];
  if (includeSeverity) {
    findingProperties.severity = { type: "string", enum: ["info", "low", "medium", "high"] };
    required.push("severity");
  }

  return {
    type: "object",
    properties: {
      investigation: { const: investigationName },
      findings: {
        type: "array",
        items: {
          type: "object",
          properties: findingProperties,
          required,
          additionalProperties: false,
        },
      },
      unknowns: {
        type: "array",
        items: {
          type: "object",
          properties: {
            question: { type: "string" },
            why: { type: "string" },
            how_to_resolve: { type: "string" },
          },
          required: ["question", "why", "how_to_resolve"],
          additionalProperties: false,
        },
      },
    },
    required: ["investigation", "findings", "unknowns"],
    additionalProperties: false,
  };
}
