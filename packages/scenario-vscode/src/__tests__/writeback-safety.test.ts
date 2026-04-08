import { describe, it, expect } from "vitest";
import { classifyWritebackSafety } from "../writeback-safety.js";
import type { PatchIntentEntry } from "../types.js";

function makePatch(overrides: Partial<PatchIntentEntry>): PatchIntentEntry {
  return {
    nodeId: "n1", changeKind: "text", field: "text", before: "Old", after: "New",
    confidence: "high", suggestedTarget: "sidecar-scenario",
    suggestedStrategy: "deterministic", reason: "Text change",
    ...overrides,
  };
}

describe("classifyWritebackSafety", () => {
  it("deterministic sidecar writes are safe", () => {
    const result = classifyWritebackSafety(makePatch({ suggestedStrategy: "deterministic", suggestedTarget: "sidecar-scenario", confidence: "high" }));
    expect(result.safe).toBe(true);
    expect(result.requiresReview).toBe(false);
  });
  it("component-props writes always require review", () => {
    const result = classifyWritebackSafety(makePatch({ suggestedTarget: "component-props", suggestedStrategy: "deterministic", confidence: "high" }));
    expect(result.requiresReview).toBe(true);
  });
  it("llm-recommended strategy requires review", () => {
    const result = classifyWritebackSafety(makePatch({ suggestedStrategy: "llm-recommended", confidence: "medium" }));
    expect(result.requiresReview).toBe(true);
    expect(result.label).toContain("review");
  });
  it("low confidence is never safe", () => {
    const result = classifyWritebackSafety(makePatch({ confidence: "low", suggestedStrategy: "deterministic", suggestedTarget: "sidecar-scenario" }));
    expect(result.safe).toBe(false);
  });
  it("manual-review strategy is advisory only", () => {
    const result = classifyWritebackSafety(makePatch({ suggestedStrategy: "manual-review" }));
    expect(result.advisory).toBe(true);
    expect(result.safe).toBe(false);
  });
});
