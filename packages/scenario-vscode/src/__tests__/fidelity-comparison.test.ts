import { describe, it, expect } from "vitest";
import { compareFidelity } from "../fidelity-comparison.js";
import type { UISchemaDocument } from "ui-schema";

function makeDoc(overrides: Partial<NonNullable<UISchemaDocument["meta"]>> = {}): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "Button",
    sourceFile: "Button.tsx",
    scenarioName: "Default",
    root: { type: "frame", id: "root", layout: "vertical", children: [] } as any,
    meta: { schemaSource: "extracted", ...overrides },
  };
}

describe("compareFidelity", () => {
  it("detects fidelity score improvement", () => {
    const previous = makeDoc({ fidelityScore: 60, schemaSource: "extracted" });
    const current = makeDoc({ fidelityScore: 85, schemaSource: "runtime" });
    const diff = compareFidelity(previous, current);
    expect(diff.direction).toBe("improved");
    expect(diff.scoreDelta).toBe(25);
  });

  it("detects fidelity score regression", () => {
    const previous = makeDoc({ fidelityScore: 90, schemaSource: "runtime" });
    const current = makeDoc({ fidelityScore: 55, schemaSource: "hybrid" });
    const diff = compareFidelity(previous, current);
    expect(diff.direction).toBe("degraded");
    expect(diff.scoreDelta).toBe(-35);
  });

  it("detects schema source upgrade", () => {
    const previous = makeDoc({ schemaSource: "extracted" });
    const current = makeDoc({ schemaSource: "runtime" });
    const diff = compareFidelity(previous, current);
    expect(diff.sourceChanged).toBe(true);
    expect(diff.previousSource).toBe("extracted");
    expect(diff.currentSource).toBe("runtime");
  });

  it("reports unchanged when nothing changed", () => {
    const previous = makeDoc({ fidelityScore: 80, schemaSource: "runtime" });
    const current = makeDoc({ fidelityScore: 80, schemaSource: "runtime" });
    const diff = compareFidelity(previous, current);
    expect(diff.direction).toBe("unchanged");
    expect(diff.scoreDelta).toBe(0);
  });

  it("handles missing scores gracefully", () => {
    const previous = makeDoc({ schemaSource: "extracted" });
    const current = makeDoc({ schemaSource: "runtime", fidelityScore: 75 });
    const diff = compareFidelity(previous, current);
    expect(diff.scoreDelta).toBeUndefined();
    expect(diff.sourceChanged).toBe(true);
  });
});
