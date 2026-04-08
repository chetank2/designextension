import { describe, it, expect } from "vitest";
import { getArtifactOwner, getArtifactFlowRules } from "../artifact-ownership.js";
import { classifyWritebackSafety } from "../writeback-safety.js";
import { FIGMA_ROLE, getFigmaCapabilities } from "../figma-role.js";
import type { PatchIntentEntry } from "../types.js";

describe("Phase 4 exit criteria", () => {
  describe("One clearly defined authoring loop", () => {
    it("source code → registry → sidecar → render-schema flow is defined", () => {
      const sourceRules = getArtifactFlowRules("source-code");
      expect(sourceRules.canPropagateTo).toContain("registry-entry");

      const registryRules = getArtifactFlowRules("registry-entry");
      expect(registryRules.canPropagateTo).toContain("sidecar");

      const sidecarRules = getArtifactFlowRules("sidecar");
      expect(sidecarRules.canPropagateTo).toContain("render-schema");
    });
  });

  describe("Design-side edits map back with confidence", () => {
    it("safe writeback is distinguishable from review-required", () => {
      const safePatch: PatchIntentEntry = {
        nodeId: "n1", changeKind: "text", field: "text",
        before: "A", after: "B", confidence: "high",
        suggestedTarget: "sidecar-scenario",
        suggestedStrategy: "deterministic", reason: "text edit",
      };
      const unsafePatch: PatchIntentEntry = {
        nodeId: "n2", changeKind: "style", field: "color",
        before: "#000", after: "#fff", confidence: "low",
        suggestedTarget: "component-props",
        suggestedStrategy: "llm-recommended", reason: "color change",
      };

      expect(classifyWritebackSafety(safePatch).safe).toBe(true);
      expect(classifyWritebackSafety(unsafePatch).requiresReview).toBe(true);
    });
  });

  describe("Figma has a deliberate role", () => {
    it("Figma is explicitly secondary, VS Code is primary", () => {
      expect(FIGMA_ROLE.position).toBe("secondary-consumer");
      expect(FIGMA_ROLE.primaryBridge).toBe("vscode");
      expect(getFigmaCapabilities().canCreate).toBe(false);
    });
  });
});

describe("Phase 5 exit criteria", () => {
  describe("Onboarding surfaces blockers early", () => {
    it("artifact ownership is queryable for any artifact kind", () => {
      const kinds = [
        "source-code", "registry-entry", "sidecar",
        "render-schema", "runtime-capture", "render-edit",
        "implementation-brief", "patch-intent",
      ] as const;

      for (const kind of kinds) {
        expect(getArtifactOwner(kind)).toBeDefined();
        expect(getArtifactFlowRules(kind)).toBeDefined();
      }
    });
  });
});
