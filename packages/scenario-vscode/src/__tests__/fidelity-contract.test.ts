import { describe, it, expect } from "vitest";
import { classifyFidelity } from "../fidelity-contract.js";

describe("classifyFidelity", () => {
  it("classifies runtime-backed schema as 'verified'", () => {
    const result = classifyFidelity({ schemaSource: "runtime", fidelityScore: 85, propSchemaStale: false });
    expect(result.trustLevel).toBe("verified");
    expect(result.label).toBe("Runtime verified");
  });

  it("classifies hybrid schema as 'partial'", () => {
    const result = classifyFidelity({ schemaSource: "hybrid", fidelityScore: 55, propSchemaStale: false });
    expect(result.trustLevel).toBe("partial");
  });

  it("classifies extracted-only schema as 'inferred'", () => {
    const result = classifyFidelity({ schemaSource: "extracted", fidelityScore: undefined, propSchemaStale: false });
    expect(result.trustLevel).toBe("inferred");
    expect(result.label).toBe("Extracted from source");
  });

  it("classifies source-fallback as 'degraded'", () => {
    const result = classifyFidelity({ schemaSource: "source-fallback", fidelityScore: undefined, propSchemaStale: false });
    expect(result.trustLevel).toBe("degraded");
  });

  it("downgrades trust level when propSchema is stale", () => {
    const result = classifyFidelity({ schemaSource: "runtime", fidelityScore: 90, propSchemaStale: true });
    expect(result.trustLevel).toBe("stale");
    expect(result.warnings).toContain("propSchema has changed since this schema was generated");
  });

  it("includes fidelity score when available", () => {
    const result = classifyFidelity({ schemaSource: "runtime", fidelityScore: 78, propSchemaStale: false });
    expect(result.fidelityScore).toBe(78);
  });

  it("handles missing schema source gracefully", () => {
    const result = classifyFidelity({ schemaSource: undefined, fidelityScore: undefined, propSchemaStale: false });
    expect(result.trustLevel).toBe("degraded");
    expect(result.label).toBe("Unknown source");
  });
});
