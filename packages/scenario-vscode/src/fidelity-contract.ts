export type TrustLevel = "verified" | "partial" | "inferred" | "degraded" | "stale";

export interface FidelityClassification {
  trustLevel: TrustLevel;
  label: string;
  fidelityScore?: number;
  warnings: string[];
}

export interface FidelityInput {
  schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
  fidelityScore?: number;
  propSchemaStale: boolean;
}

export function classifyFidelity(input: FidelityInput): FidelityClassification {
  const warnings: string[] = [];

  if (input.propSchemaStale) {
    warnings.push("propSchema has changed since this schema was generated");
    return {
      trustLevel: "stale",
      label: "Stale — schema has changed",
      fidelityScore: input.fidelityScore,
      warnings,
    };
  }

  switch (input.schemaSource) {
    case "runtime":
      return { trustLevel: "verified", label: "Runtime verified", fidelityScore: input.fidelityScore, warnings };
    case "hybrid":
      return { trustLevel: "partial", label: "Hybrid (runtime + extracted)", fidelityScore: input.fidelityScore, warnings };
    case "extracted":
      return { trustLevel: "inferred", label: "Extracted from source", fidelityScore: input.fidelityScore, warnings };
    case "source-fallback":
      return { trustLevel: "degraded", label: "Source fallback", fidelityScore: input.fidelityScore, warnings };
    default:
      return { trustLevel: "degraded", label: "Unknown source", fidelityScore: input.fidelityScore, warnings };
  }
}
