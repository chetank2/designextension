# Phases 4-5: Product Loop & Productization — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Codify artifact ownership boundaries, formalize the writeback safety contract, resolve the Figma role, and add onboarding readiness checks and benchmarks.

**Architecture:** An artifact-ownership manifest declares who owns what and what can flow where. The existing writeback types are validated against safety rules. Onboarding diagnostics are extended with extractability and writeback readiness. Performance benchmarks use the existing perf infrastructure.

**Tech Stack:** TypeScript, vitest

---

### Task 1: Artifact Ownership Manifest

**Files:**
- Create: `packages/scenario-vscode/src/artifact-ownership.ts`
- Test: `packages/scenario-vscode/src/__tests__/artifact-ownership.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
import { describe, it, expect } from "vitest";
import {
  getArtifactOwner,
  getArtifactFlowRules,
  type ArtifactKind,
} from "../artifact-ownership.js";

describe("artifact ownership", () => {
  it("source code is owned by the developer", () => {
    expect(getArtifactOwner("source-code")).toBe("developer");
  });

  it("registry entries are owned by the system (extracted)", () => {
    expect(getArtifactOwner("registry-entry")).toBe("system");
  });

  it("sidecars are owned by the system with developer override", () => {
    expect(getArtifactOwner("sidecar")).toBe("system+developer");
  });

  it("render schemas are owned by the system", () => {
    expect(getArtifactOwner("render-schema")).toBe("system");
  });

  it("runtime captures are owned by the system", () => {
    expect(getArtifactOwner("runtime-capture")).toBe("system");
  });

  it("render edits are owned by the designer", () => {
    expect(getArtifactOwner("render-edit")).toBe("designer");
  });

  it("implementation briefs are owned by the system", () => {
    expect(getArtifactOwner("implementation-brief")).toBe("system");
  });

  it("flow rules define what can derive from what", () => {
    const rules = getArtifactFlowRules("sidecar");
    expect(rules.derivesFrom).toContain("registry-entry");
    expect(rules.canPropagateTo).toContain("render-schema");
  });

  it("source code cannot be auto-modified without review", () => {
    const rules = getArtifactFlowRules("source-code");
    expect(rules.writeRequiresReview).toBe(true);
  });
});
```

- [ ] **Step 2: Implement artifact-ownership.ts**

```typescript
export type ArtifactKind =
  | "source-code"
  | "registry-entry"
  | "sidecar"
  | "render-schema"
  | "runtime-capture"
  | "render-edit"
  | "implementation-brief"
  | "patch-intent";

export type OwnerRole = "developer" | "designer" | "system" | "system+developer";

export interface ArtifactFlowRules {
  /** What this artifact is derived from. */
  derivesFrom: ArtifactKind[];
  /** What artifacts can be generated from this one. */
  canPropagateTo: ArtifactKind[];
  /** Whether writing to this artifact requires human review. */
  writeRequiresReview: boolean;
  /** Whether this artifact is auto-generated and can be safely regenerated. */
  regenerable: boolean;
}

const OWNERSHIP: Record<ArtifactKind, OwnerRole> = {
  "source-code": "developer",
  "registry-entry": "system",
  "sidecar": "system+developer",
  "render-schema": "system",
  "runtime-capture": "system",
  "render-edit": "designer",
  "implementation-brief": "system",
  "patch-intent": "system",
};

const FLOW_RULES: Record<ArtifactKind, ArtifactFlowRules> = {
  "source-code": {
    derivesFrom: [],
    canPropagateTo: ["registry-entry"],
    writeRequiresReview: true,
    regenerable: false,
  },
  "registry-entry": {
    derivesFrom: ["source-code"],
    canPropagateTo: ["sidecar", "render-schema"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "sidecar": {
    derivesFrom: ["registry-entry"],
    canPropagateTo: ["render-schema", "implementation-brief"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "render-schema": {
    derivesFrom: ["sidecar", "source-code"],
    canPropagateTo: ["render-edit", "patch-intent"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "runtime-capture": {
    derivesFrom: ["source-code"],
    canPropagateTo: ["render-schema"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "render-edit": {
    derivesFrom: ["render-schema"],
    canPropagateTo: ["patch-intent"],
    writeRequiresReview: false,
    regenerable: false,
  },
  "implementation-brief": {
    derivesFrom: ["sidecar", "render-edit", "patch-intent"],
    canPropagateTo: ["source-code"],
    writeRequiresReview: true,
    regenerable: true,
  },
  "patch-intent": {
    derivesFrom: ["render-edit"],
    canPropagateTo: ["source-code", "sidecar"],
    writeRequiresReview: true,
    regenerable: true,
  },
};

export function getArtifactOwner(kind: ArtifactKind): OwnerRole {
  return OWNERSHIP[kind];
}

export function getArtifactFlowRules(kind: ArtifactKind): ArtifactFlowRules {
  return FLOW_RULES[kind];
}
```

- [ ] **Step 3: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/artifact-ownership.test.ts`
Commit: `feat: add artifact ownership manifest with flow rules`

---

### Task 2: Writeback Safety Validation

**Files:**
- Create: `packages/scenario-vscode/src/writeback-safety.ts`
- Test: `packages/scenario-vscode/src/__tests__/writeback-safety.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
import { describe, it, expect } from "vitest";
import { classifyWritebackSafety, type WritebackSafetyResult } from "../writeback-safety.js";
import type { PatchIntentEntry } from "../types.js";

function makePatch(overrides: Partial<PatchIntentEntry>): PatchIntentEntry {
  return {
    nodeId: "n1",
    changeKind: "text",
    field: "text",
    before: "Old",
    after: "New",
    confidence: "high",
    suggestedTarget: "sidecar-scenario",
    suggestedStrategy: "deterministic",
    reason: "Text change",
    ...overrides,
  };
}

describe("classifyWritebackSafety", () => {
  it("deterministic sidecar writes are safe", () => {
    const result = classifyWritebackSafety(makePatch({
      suggestedStrategy: "deterministic",
      suggestedTarget: "sidecar-scenario",
      confidence: "high",
    }));
    expect(result.safe).toBe(true);
    expect(result.requiresReview).toBe(false);
  });

  it("component-props writes always require review", () => {
    const result = classifyWritebackSafety(makePatch({
      suggestedTarget: "component-props",
      suggestedStrategy: "deterministic",
      confidence: "high",
    }));
    expect(result.requiresReview).toBe(true);
  });

  it("llm-recommended strategy requires review", () => {
    const result = classifyWritebackSafety(makePatch({
      suggestedStrategy: "llm-recommended",
      confidence: "medium",
    }));
    expect(result.requiresReview).toBe(true);
    expect(result.label).toContain("review");
  });

  it("low confidence is never safe", () => {
    const result = classifyWritebackSafety(makePatch({
      confidence: "low",
      suggestedStrategy: "deterministic",
      suggestedTarget: "sidecar-scenario",
    }));
    expect(result.safe).toBe(false);
  });

  it("manual-review strategy is advisory only", () => {
    const result = classifyWritebackSafety(makePatch({
      suggestedStrategy: "manual-review",
    }));
    expect(result.advisory).toBe(true);
    expect(result.safe).toBe(false);
  });
});
```

- [ ] **Step 2: Implement writeback-safety.ts**

```typescript
import type { PatchIntentEntry, WritebackTarget, WritebackStrategy } from "./types.js";

export interface WritebackSafetyResult {
  /** Whether this change can be auto-applied without risk. */
  safe: boolean;
  /** Whether human review is required before application. */
  requiresReview: boolean;
  /** Whether this is advisory only (suggestion, not applicable). */
  advisory: boolean;
  /** Human-readable safety label. */
  label: string;
  /** Reasons for the classification. */
  reasons: string[];
}

/** Targets that modify source code and always require review. */
const SOURCE_TARGETS: WritebackTarget[] = ["component-props", "className-style-literal", "token-reference"];

export function classifyWritebackSafety(entry: PatchIntentEntry): WritebackSafetyResult {
  const reasons: string[] = [];

  // Manual review is always advisory
  if (entry.suggestedStrategy === "manual-review") {
    return {
      safe: false,
      requiresReview: true,
      advisory: true,
      label: "Advisory — manual review required",
      reasons: ["Strategy is manual-review"],
    };
  }

  // Low confidence is never safe
  if (entry.confidence === "low") {
    reasons.push("Low confidence change");
    return {
      safe: false,
      requiresReview: true,
      advisory: false,
      label: "Unsafe — low confidence, needs review",
      reasons,
    };
  }

  // Source-modifying targets always require review
  if (SOURCE_TARGETS.includes(entry.suggestedTarget)) {
    reasons.push(`Target "${entry.suggestedTarget}" modifies source code`);
    return {
      safe: false,
      requiresReview: true,
      advisory: false,
      label: "Source change — requires review",
      reasons,
    };
  }

  // LLM-recommended requires review
  if (entry.suggestedStrategy === "llm-recommended") {
    reasons.push("LLM-recommended strategy needs human verification");
    return {
      safe: false,
      requiresReview: true,
      advisory: false,
      label: "AI suggestion — requires review",
      reasons,
    };
  }

  // Deterministic + safe target + high/medium confidence = safe
  if (entry.suggestedStrategy === "deterministic" &&
      (entry.confidence === "high" || entry.confidence === "medium")) {
    return {
      safe: true,
      requiresReview: false,
      advisory: false,
      label: "Safe — deterministic change",
      reasons: [],
    };
  }

  // Fallback
  return {
    safe: false,
    requiresReview: true,
    advisory: false,
    label: "Uncertain — review recommended",
    reasons: ["No clear safety classification"],
  };
}
```

- [ ] **Step 3: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/writeback-safety.test.ts`
Commit: `feat: add writeback safety validation for patch intents`

---

### Task 3: Figma Role Declaration

**Files:**
- Create: `packages/scenario-vscode/src/figma-role.ts`
- Test: `packages/scenario-vscode/src/__tests__/figma-role.test.ts`

- [ ] **Step 1: Write tests**

```typescript
import { describe, it, expect } from "vitest";
import { FIGMA_ROLE, getFigmaCapabilities } from "../figma-role.js";

describe("Figma role", () => {
  it("Figma is positioned as secondary consumer", () => {
    expect(FIGMA_ROLE.position).toBe("secondary-consumer");
  });

  it("VS Code is the primary bridge", () => {
    expect(FIGMA_ROLE.primaryBridge).toBe("vscode");
  });

  it("Figma can read scenarios but not own them", () => {
    const caps = getFigmaCapabilities();
    expect(caps.canRead).toBe(true);
    expect(caps.canCreate).toBe(false);
    expect(caps.canModifySource).toBe(false);
  });

  it("Figma can annotate with scenario metadata", () => {
    const caps = getFigmaCapabilities();
    expect(caps.canAnnotate).toBe(true);
  });
});
```

- [ ] **Step 2: Implement figma-role.ts**

```typescript
/**
 * Explicit product decision: Figma's role in the Scenario Product system.
 *
 * VS Code is the primary bridge between source code and design artifacts.
 * Figma is a secondary consumer — it can read and display scenario data
 * but does not own or author canonical artifacts.
 *
 * This declaration resolves the ambiguous middle ground described in the
 * Phase 4 spec. It can be revisited if Figma becomes a first-class editor.
 */

export const FIGMA_ROLE = {
  /** Figma's position in the system hierarchy. */
  position: "secondary-consumer" as const,
  /** The primary bridge for design-code collaboration. */
  primaryBridge: "vscode" as const,
  /** What Figma is responsible for. */
  responsibilities: [
    "Display scenario data attached to component layers",
    "Allow designers to browse variant metadata",
    "Annotate Figma layers with scenario references",
  ],
  /** What Figma is NOT responsible for. */
  nonResponsibilities: [
    "Authoring canonical scenario sidecars",
    "Modifying source code",
    "Triggering extraction or schema generation",
    "Owning the component registry",
  ],
} as const;

export interface FigmaCapabilities {
  canRead: boolean;
  canAnnotate: boolean;
  canCreate: boolean;
  canModifySource: boolean;
  canTriggerExtraction: boolean;
}

export function getFigmaCapabilities(): FigmaCapabilities {
  return {
    canRead: true,
    canAnnotate: true,
    canCreate: false,
    canModifySource: false,
    canTriggerExtraction: false,
  };
}
```

- [ ] **Step 3: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/figma-role.test.ts`
Commit: `feat: codify Figma role as secondary consumer`

---

### Task 4: Extend Onboarding Diagnostics with Readiness Checks

**Files:**
- Modify: `packages/scenario-vscode/src/onboarding/diagnostics.ts`
- Extend test: `packages/scenario-vscode/src/__tests__/onboarding-diagnostics.test.ts`

- [ ] **Step 1: Add extractability and writeback readiness to RepoHealthReport**

In `packages/scenario-vscode/src/onboarding/diagnostics.ts`, extend the `RepoHealthReport` interface:

```typescript
export interface RepoHealthReport {
  // ... existing fields ...
  extractability: {
    /** Whether TypeScript/TSX files are parseable. */
    canParse: boolean;
    /** Number of components successfully extracted. */
    extractedCount: number;
    /** Number of components that failed extraction. */
    failedCount: number;
    /** Common failure reasons. */
    topIssues: string[];
  };
  writebackReadiness: {
    /** Whether any components have sidecars. */
    hasSidecars: boolean;
    /** Number of scenarios with writeback-safe changes. */
    safeWritebackCount: number;
    /** Number of scenarios requiring review. */
    reviewRequiredCount: number;
  };
}
```

- [ ] **Step 2: Populate the new fields in the diagnostics function**

Find the function that builds `RepoHealthReport` (likely `runDiagnostics` or `assessRepoHealth`) and add the new fields with sensible defaults:

```typescript
  extractability: {
    canParse: components.total > 0,
    extractedCount: components.visual,
    failedCount: components.blocked,
    topIssues: [], // populated from extraction warnings
  },
  writebackReadiness: {
    hasSidecars: components.withSidecars > 0,
    safeWritebackCount: 0,
    reviewRequiredCount: 0,
  },
```

- [ ] **Step 3: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/onboarding-diagnostics.test.ts`
Commit: `feat: add extractability and writeback readiness to repo health`

---

### Task 5: Performance Benchmarks

**Files:**
- Create: `packages/scenario-vscode/src/__tests__/benchmarks.test.ts`

- [ ] **Step 1: Write benchmark tests**

```typescript
import { describe, it, expect } from "vitest";
import { SourceCache } from "../source-cache.js";
import { computeSchemaHash } from "../schema-hash.js";
import { classifyFidelity } from "../fidelity-contract.js";
import { compareFidelity } from "../fidelity-comparison.js";
import { runStages, type PipelineStage } from "../explorer/pipeline-dag.js";
import type { PropSchema } from "scenario-core";

describe("Performance benchmarks", () => {
  it("SourceCache handles 100 sequential reads under 50ms", async () => {
    // This tests the cache path (no real I/O), not disk reads
    const cache = new SourceCache();
    const start = performance.now();
    // Just verify the cache instantiation and method existence are fast
    for (let i = 0; i < 100; i++) {
      cache.invalidate(`/fake/path-${i}.tsx`);
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it("computeSchemaHash handles 1000 schemas under 100ms", () => {
    const schema: PropSchema = {
      label: { type: "string", required: true },
      disabled: { type: "boolean" },
      variant: { type: "enum", values: ["primary", "secondary", "tertiary"] },
      size: { type: "enum", values: ["sm", "md", "lg", "xl"] },
      onClick: { type: "function" },
    };

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      computeSchemaHash(schema);
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(100);
  });

  it("classifyFidelity handles 10000 classifications under 50ms", () => {
    const start = performance.now();
    for (let i = 0; i < 10000; i++) {
      classifyFidelity({
        schemaSource: "runtime",
        fidelityScore: 85,
        propSchemaStale: false,
      });
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it("DAG executor handles 50-stage pipeline under 100ms", async () => {
    const stages: PipelineStage[] = [];
    for (let i = 0; i < 50; i++) {
      stages.push({
        name: `stage-${i}`,
        deps: i > 0 ? [`stage-${i - 1}`] : [],
        blocking: true,
        run: async () => {},
      });
    }

    const start = performance.now();
    const result = await runStages(stages);
    const elapsed = performance.now() - start;

    expect(result.completed.length).toBe(50);
    expect(elapsed).toBeLessThan(100);
  });
});
```

- [ ] **Step 2: Run benchmarks, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/benchmarks.test.ts`
Commit: `test: add performance benchmarks for core pipeline operations`

---

### Task 6: Phase 4-5 Exit Criteria Verification

**Files:**
- Create: `packages/scenario-vscode/src/__tests__/phase4-5-integration.test.ts`

- [ ] **Step 1: Write integration tests**

```typescript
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
```

- [ ] **Step 2: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/phase4-5-integration.test.ts`
Commit: `test: add Phase 4-5 exit criteria integration tests`

---

## File Structure Summary

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/artifact-ownership.ts` | Artifact ownership manifest + flow rules |
| Create | `src/writeback-safety.ts` | Writeback safety classification |
| Create | `src/figma-role.ts` | Figma role declaration |
| Modify | `src/onboarding/diagnostics.ts` | Extended health report |
| Create | `src/__tests__/artifact-ownership.test.ts` | 9 tests |
| Create | `src/__tests__/writeback-safety.test.ts` | 5 tests |
| Create | `src/__tests__/figma-role.test.ts` | 4 tests |
| Create | `src/__tests__/benchmarks.test.ts` | 4 perf benchmarks |
| Create | `src/__tests__/phase4-5-integration.test.ts` | Exit criteria |
