import { describe, it, expect } from "vitest";
import { classifyFidelity } from "../fidelity-contract.js";
import { compareFidelity } from "../fidelity-comparison.js";
import type { UIBaseNode, UISchemaDocument } from "ui-schema";

describe("Phase 3 exit criteria", () => {
  describe("Every rendered state carries provenance", () => {
    it("UIBaseNode.source can carry dataConfidence", () => {
      const node: Partial<UIBaseNode> = {
        id: "n1",
        source: { dataConfidence: "inferred", inferenceReason: "name-pattern fallback" },
      };
      expect(node.source?.dataConfidence).toBe("inferred");
      expect(node.source?.inferenceReason).toBeDefined();
    });

    it("UISchemaDocument.meta carries propSchemaHash", () => {
      const doc: Partial<UISchemaDocument> = {
        version: "0.1",
        componentId: "X",
        sourceFile: "X.tsx",
        scenarioName: "Default",
        root: { type: "frame", id: "r", children: [] } as any,
        meta: { propSchemaHash: "abc", propSchemaStale: false },
      };
      expect(doc.meta?.propSchemaHash).toBe("abc");
    });
  });

  describe("Fidelity gaps are visible", () => {
    it("classifyFidelity produces clear trust levels", () => {
      const stale = classifyFidelity({ schemaSource: "runtime", fidelityScore: 90, propSchemaStale: true });
      expect(stale.trustLevel).toBe("stale");

      const verified = classifyFidelity({ schemaSource: "runtime", fidelityScore: 90, propSchemaStale: false });
      expect(verified.trustLevel).toBe("verified");
    });

    it("compareFidelity detects regressions", () => {
      const prev: UISchemaDocument = {
        version: "0.1", componentId: "B", sourceFile: "B.tsx", scenarioName: "D",
        root: { type: "frame", id: "r", children: [] } as any,
        meta: { fidelityScore: 90 },
      };
      const curr: UISchemaDocument = {
        version: "0.1", componentId: "B", sourceFile: "B.tsx", scenarioName: "D",
        root: { type: "frame", id: "r", children: [] } as any,
        meta: { fidelityScore: 50 },
      };
      expect(compareFidelity(prev, curr).direction).toBe("degraded");
    });
  });

  describe("System does not silently replace truth with fallbacks", () => {
    it("stale schema is explicitly classified, not silently trusted", () => {
      const result = classifyFidelity({ schemaSource: "runtime", fidelityScore: 95, propSchemaStale: true });
      expect(result.trustLevel).not.toBe("verified");
      expect(result.warnings.length).toBeGreaterThan(0);
    });
  });
});
