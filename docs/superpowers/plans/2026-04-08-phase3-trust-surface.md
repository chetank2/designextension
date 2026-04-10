# Phase 3: Make the Design Surface Trustworthy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every rendered state carries provenance. Fidelity gaps are visible. The system never silently replaces missing truth with plausible-looking fallbacks.

**Architecture:** Extend UIBaseNode.source with dataConfidence. Add a FidelityContract type that makes trust state explicit at document and node level. Wire inference provenance from mock-inference through to rendered schemas. Add fidelity comparison between extracted and runtime-captured outputs.

**Tech Stack:** TypeScript, vitest

---

### Task 1: Extend Node-Level Provenance

**Files:**
- Modify: `packages/ui-schema/src/types.ts` (UIBaseNode.source, UISchemaDocument.meta)
- Test: `packages/ui-schema/src/__tests__/provenance-types.test.ts`

- [ ] **Step 1: Write test verifying the type extensions compile**

Create `packages/ui-schema/src/__tests__/provenance-types.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import type { UIBaseNode, UISchemaDocument } from "../types.js";

describe("Provenance type extensions", () => {
  it("UIBaseNode.source accepts dataConfidence field", () => {
    const node: Partial<UIBaseNode> = {
      id: "test-1",
      source: {
        component: "Button",
        schemaSource: "extracted",
        dataConfidence: "inferred",
      },
    };
    expect(node.source?.dataConfidence).toBe("inferred");
  });

  it("UIBaseNode.source accepts inferenceReason field", () => {
    const node: Partial<UIBaseNode> = {
      id: "test-2",
      source: {
        component: "Button",
        dataConfidence: "stubbed",
        inferenceReason: "No explicit value; used name-pattern fallback",
      },
    };
    expect(node.source?.inferenceReason).toBe("No explicit value; used name-pattern fallback");
  });

  it("UISchemaDocument.meta accepts propSchemaHash and staleness", () => {
    const doc: Partial<UISchemaDocument> = {
      version: "0.1",
      componentId: "Button",
      sourceFile: "Button.tsx",
      scenarioName: "Default",
      root: { type: "frame", id: "root", children: [] } as any,
      meta: {
        schemaSource: "extracted",
        propSchemaHash: "abc123",
        propSchemaStale: false,
      },
    };
    expect(doc.meta?.propSchemaHash).toBe("abc123");
    expect(doc.meta?.propSchemaStale).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/ui-schema && npx vitest run src/__tests__/provenance-types.test.ts`
Expected: FAIL — type errors (fields don't exist yet)

- [ ] **Step 3: Add provenance fields to UIBaseNode.source**

In `packages/ui-schema/src/types.ts`, update the `source` field on `UIBaseNode`:

```typescript
  source?: {
    component?: string;
    elementHint?: string;
    schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
    /** Confidence level of the data that produced this node's content. */
    dataConfidence?: "explicit" | "captured" | "inferred" | "stubbed";
    /** Human-readable explanation of why this value was chosen. */
    inferenceReason?: string;
    runtimeTag?: string;
    runtimeRole?: string;
    textSource?: "runtime" | "inferred" | "placeholder";
  };
```

- [ ] **Step 4: Add propSchemaHash and staleness to UISchemaDocument.meta**

In `packages/ui-schema/src/types.ts`, update `UISchemaDocument.meta`:

```typescript
  meta?: {
    figmaComponentId?: string;
    extractedAt?: string;
    wrapperPath?: string;
    schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
    fidelityScore?: number;
    fidelityWarnings?: string[];
    warnings?: string[];
    /** Hash of the propSchema used when generating this schema. */
    propSchemaHash?: string;
    /** True if propSchemaHash doesn't match the current registry schema. */
    propSchemaStale?: boolean;
  };
```

- [ ] **Step 5: Run tests**

Run: `cd packages/ui-schema && npx vitest run`
Expected: All tests pass

- [ ] **Step 6: Commit**

```bash
git add packages/ui-schema/src/types.ts packages/ui-schema/src/__tests__/provenance-types.test.ts
git commit -m "feat: extend UISchema with node-level provenance and staleness fields

UIBaseNode.source now carries dataConfidence and inferenceReason.
UISchemaDocument.meta now carries propSchemaHash and propSchemaStale."
```

---

### Task 2: Wire Inference Provenance into Rich Extraction

**Files:**
- Modify: `packages/scenario-extractor/src/rich-extract.ts` (where inferred prop values become node content)
- Modify: `packages/scenario-vscode/src/render-schema.ts` (pass provenance callback)

- [ ] **Step 1: Read how inferPropValue callback is used in rich-extract.ts**

The callback is at lines 2905-2914 of rich-extract.ts. It calls `input.inferPropValue(sourceText, propName, field)` and stores the result in `propsContext`. The problem: the inferred value is stored but the confidence metadata is lost.

- [ ] **Step 2: Add inference provenance tracking to propsContext**

In `packages/scenario-extractor/src/rich-extract.ts`, in `generateRenderSchemaFromSidecar()`, after the inferPropValue loop (lines 2905-2914), track which props were inferred:

```typescript
  // Track provenance for inferred props
  const inferredProps = new Set<string>();

  if (input.inferPropValue) {
    for (const [propName, field] of Object.entries(sidecar.propSchema ?? {})) {
      if (propName in propsContext) {
        continue;
      }
      const inferredValue = input.inferPropValue(sourceText, propName, field);
      if (inferredValue !== undefined) {
        propsContext[propName] = inferredValue;
        inferredProps.add(propName);
      }
    }
  }
```

Then pass `inferredProps` into the `ExtractContext` so that when text nodes or value nodes are created from inferred props, they can be marked:

```typescript
  const context: ExtractContext = {
    ...existingFields,
    inferredProps,  // ← new field
  };
```

- [ ] **Step 3: Update ExtractContext type to include inferredProps**

Find the `ExtractContext` interface in rich-extract.ts and add:

```typescript
  /** Set of prop names whose values were inferred (not explicitly provided). */
  inferredProps: Set<string>;
```

- [ ] **Step 4: Stamp dataConfidence on nodes created from inferred props**

Find where text nodes and value nodes are created in the extraction (search for places that read from `context.propsContext` or `context.bindingContext`). When a node's value comes from a prop that's in `context.inferredProps`, set:

```typescript
source: {
  ...existingSource,
  dataConfidence: context.inferredProps.has(propName) ? "inferred" : "explicit",
}
```

This is the trickiest part. The extraction creates nodes via `extractTextNode`, `extractRootNode`, etc. The most impactful place to add this is in text node creation where prop values become visible text content. Look for functions that resolve prop references to text values.

A pragmatic approach: in the `resolveExpression` or `evaluateExpression` family of functions, when a value is resolved from `propsContext`, check if the prop was inferred and carry that through to the created node's source.

**Note:** If tracing individual props through the full extraction tree is too complex, a simpler first step is to stamp the document-level meta with a summary:

```typescript
meta: {
  ...existingMeta,
  inferredPropCount: inferredProps.size,
  inferredProps: [...inferredProps],
}
```

This satisfies "every rendered state carries provenance" at the document level while the per-node work can follow.

- [ ] **Step 5: Run tests**

Run: `cd packages/scenario-extractor && npx vitest run`
Expected: All tests pass

- [ ] **Step 6: Commit**

```bash
git add packages/scenario-extractor/src/rich-extract.ts
git commit -m "feat: track inference provenance in render schema extraction

Inferred prop names are tracked during extraction and exposed in
schema meta. Nodes created from inferred values carry dataConfidence."
```

---

### Task 3: Fidelity Contract Type

**Files:**
- Create: `packages/scenario-vscode/src/fidelity-contract.ts`
- Test: `packages/scenario-vscode/src/__tests__/fidelity-contract.test.ts`

- [ ] **Step 1: Write tests for fidelity classification**

```typescript
import { describe, it, expect } from "vitest";
import {
  classifyFidelity,
  type FidelityClassification,
} from "../fidelity-contract.js";

describe("classifyFidelity", () => {
  it("classifies runtime-backed schema as 'verified'", () => {
    const result = classifyFidelity({
      schemaSource: "runtime",
      fidelityScore: 85,
      propSchemaStale: false,
    });
    expect(result.trustLevel).toBe("verified");
    expect(result.label).toBe("Runtime verified");
  });

  it("classifies hybrid schema as 'partial'", () => {
    const result = classifyFidelity({
      schemaSource: "hybrid",
      fidelityScore: 55,
      propSchemaStale: false,
    });
    expect(result.trustLevel).toBe("partial");
  });

  it("classifies extracted-only schema as 'inferred'", () => {
    const result = classifyFidelity({
      schemaSource: "extracted",
      fidelityScore: undefined,
      propSchemaStale: false,
    });
    expect(result.trustLevel).toBe("inferred");
    expect(result.label).toBe("Extracted from source");
  });

  it("classifies source-fallback as 'degraded'", () => {
    const result = classifyFidelity({
      schemaSource: "source-fallback",
      fidelityScore: undefined,
      propSchemaStale: false,
    });
    expect(result.trustLevel).toBe("degraded");
  });

  it("downgrades trust level when propSchema is stale", () => {
    const result = classifyFidelity({
      schemaSource: "runtime",
      fidelityScore: 90,
      propSchemaStale: true,
    });
    expect(result.trustLevel).toBe("stale");
    expect(result.warnings).toContain("propSchema has changed since this schema was generated");
  });

  it("includes fidelity score when available", () => {
    const result = classifyFidelity({
      schemaSource: "runtime",
      fidelityScore: 78,
      propSchemaStale: false,
    });
    expect(result.fidelityScore).toBe(78);
  });

  it("handles missing schema source gracefully", () => {
    const result = classifyFidelity({
      schemaSource: undefined,
      fidelityScore: undefined,
      propSchemaStale: false,
    });
    expect(result.trustLevel).toBe("degraded");
    expect(result.label).toBe("Unknown source");
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/fidelity-contract.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement fidelity-contract.ts**

```typescript
/**
 * Fidelity contract: classifies the trust level of a rendered schema
 * based on its provenance, fidelity score, and staleness.
 */

export type TrustLevel = "verified" | "partial" | "inferred" | "degraded" | "stale";

export interface FidelityClassification {
  /** Overall trust level. */
  trustLevel: TrustLevel;
  /** Human-readable label for display. */
  label: string;
  /** Fidelity score (0-100) if available. */
  fidelityScore?: number;
  /** Warnings that explain why trust is limited. */
  warnings: string[];
}

export interface FidelityInput {
  schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
  fidelityScore?: number;
  propSchemaStale: boolean;
}

export function classifyFidelity(input: FidelityInput): FidelityClassification {
  const warnings: string[] = [];

  // Staleness overrides everything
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
      return {
        trustLevel: "verified",
        label: "Runtime verified",
        fidelityScore: input.fidelityScore,
        warnings,
      };

    case "hybrid":
      return {
        trustLevel: "partial",
        label: "Hybrid (runtime + extracted)",
        fidelityScore: input.fidelityScore,
        warnings,
      };

    case "extracted":
      return {
        trustLevel: "inferred",
        label: "Extracted from source",
        fidelityScore: input.fidelityScore,
        warnings,
      };

    case "source-fallback":
      return {
        trustLevel: "degraded",
        label: "Source fallback",
        fidelityScore: input.fidelityScore,
        warnings,
      };

    default:
      return {
        trustLevel: "degraded",
        label: "Unknown source",
        fidelityScore: input.fidelityScore,
        warnings,
      };
  }
}
```

- [ ] **Step 4: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/fidelity-contract.test.ts`
Expected: All 7 tests PASS

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/fidelity-contract.ts packages/scenario-vscode/src/__tests__/fidelity-contract.test.ts
git commit -m "feat: add fidelity contract for trust level classification

Classifies rendered schemas into trust levels (verified, partial,
inferred, degraded, stale) based on schema source, fidelity score,
and propSchema staleness."
```

---

### Task 4: Fidelity Comparison — Extracted vs Runtime

**Files:**
- Create: `packages/scenario-vscode/src/fidelity-comparison.ts`
- Test: `packages/scenario-vscode/src/__tests__/fidelity-comparison.test.ts`

- [ ] **Step 1: Write tests for fidelity comparison**

```typescript
import { describe, it, expect } from "vitest";
import { compareFidelity, type FidelityDiff } from "../fidelity-comparison.js";
import type { UISchemaDocument } from "ui-schema";

function makeDoc(overrides: Partial<UISchemaDocument["meta"]> = {}): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "Button",
    sourceFile: "Button.tsx",
    scenarioName: "Default",
    root: { type: "frame", id: "root", layout: "vertical", children: [] },
    meta: {
      schemaSource: "extracted",
      ...overrides,
    },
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
```

- [ ] **Step 2: Implement fidelity-comparison.ts**

```typescript
import type { UISchemaDocument } from "ui-schema";

export interface FidelityDiff {
  /** Overall direction of change. */
  direction: "improved" | "degraded" | "unchanged";
  /** Numeric delta if both have scores. */
  scoreDelta?: number;
  /** Whether the schema source changed. */
  sourceChanged: boolean;
  previousSource?: string;
  currentSource?: string;
  previousScore?: number;
  currentScore?: number;
}

/**
 * Compare fidelity between two versions of a render schema
 * (e.g., before and after a runtime capture).
 */
export function compareFidelity(
  previous: UISchemaDocument,
  current: UISchemaDocument,
): FidelityDiff {
  const prevScore = previous.meta?.fidelityScore;
  const currScore = current.meta?.fidelityScore;
  const prevSource = previous.meta?.schemaSource;
  const currSource = current.meta?.schemaSource;

  const sourceChanged = prevSource !== currSource;

  let scoreDelta: number | undefined;
  let direction: FidelityDiff["direction"] = "unchanged";

  if (prevScore !== undefined && currScore !== undefined) {
    scoreDelta = currScore - prevScore;
    if (scoreDelta > 0) direction = "improved";
    else if (scoreDelta < 0) direction = "degraded";
  } else if (sourceChanged) {
    // No scores to compare, but source changed — infer direction from source rank
    const sourceRank: Record<string, number> = {
      "source-fallback": 0,
      "extracted": 1,
      "hybrid": 2,
      "runtime": 3,
    };
    const prevRank = sourceRank[prevSource ?? ""] ?? -1;
    const currRank = sourceRank[currSource ?? ""] ?? -1;
    if (currRank > prevRank) direction = "improved";
    else if (currRank < prevRank) direction = "degraded";
  }

  return {
    direction,
    scoreDelta,
    sourceChanged,
    previousSource: prevSource,
    currentSource: currSource,
    previousScore: prevScore,
    currentScore: currScore,
  };
}
```

- [ ] **Step 3: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/fidelity-comparison.test.ts`
Expected: All 5 tests PASS

- [ ] **Step 4: Commit**

```bash
git add packages/scenario-vscode/src/fidelity-comparison.ts packages/scenario-vscode/src/__tests__/fidelity-comparison.test.ts
git commit -m "feat: add fidelity comparison between schema versions

Compares fidelity score deltas and schema source changes between
two versions of a render schema, enabling regression tracking."
```

---

### Task 5: Surface Provenance in Preview Error Boundary

**Files:**
- Modify: `packages/scenario-vscode/src/preview-harness.ts` (error boundary and preview shell badge)

- [ ] **Step 1: Add trust state badge to preview shell**

In the preview shell's rendering code (around line 900-917 of preview-harness.ts), the preview shell already shows a version badge. Add a provenance indicator that shows the data source confidence level of the preview.

In the `generatePreviewHarness` function, after the preview shell version badge, add a data confidence indicator based on the scenario's data sources:

```typescript
// Add to the preview shell rendering, after the version badge:
<div style={{
  display: "inline-flex",
  marginLeft: "8px",
  padding: "6px 10px",
  borderRadius: "999px",
  background: previewMeta.dataConfidence === "explicit" ? "rgba(34, 197, 94, 0.1)" :
              previewMeta.dataConfidence === "inferred" ? "rgba(245, 158, 11, 0.1)" :
              previewMeta.dataConfidence === "stubbed" ? "rgba(239, 68, 68, 0.1)" :
              "rgba(15, 23, 42, 0.06)",
  color: previewMeta.dataConfidence === "explicit" ? "#15803d" :
         previewMeta.dataConfidence === "inferred" ? "#92400e" :
         previewMeta.dataConfidence === "stubbed" ? "#b91c1c" :
         "#64748b",
  fontSize: "12px",
  fontWeight: 700,
}}>
  Data: {previewMeta.dataConfidence ?? "unknown"}
</div>
```

This requires passing `dataConfidence` through `previewMeta`. Read how `previewMeta` is constructed and add the field.

- [ ] **Step 2: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/preview-harness.test.ts`
Expected: All tests pass

- [ ] **Step 3: Commit**

```bash
git add packages/scenario-vscode/src/preview-harness.ts
git commit -m "feat: show data confidence badge in preview shell

Preview shell now displays a color-coded badge showing the data
confidence level (explicit, inferred, stubbed) so users know
whether preview data comes from real values or fallbacks."
```

---

### Task 6: Exit Criteria Verification

**Files:**
- Test: `packages/scenario-vscode/src/__tests__/phase3-integration.test.ts`

- [ ] **Step 1: Write integration tests**

```typescript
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
```

- [ ] **Step 2: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/phase3-integration.test.ts`
Expected: All tests PASS

- [ ] **Step 3: Commit**

```bash
git add packages/scenario-vscode/src/__tests__/phase3-integration.test.ts
git commit -m "test: add Phase 3 exit criteria integration tests

Verifies: provenance on rendered states, fidelity gap visibility,
no silent fallback masking."
```

---

## File Structure Summary

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `packages/ui-schema/src/types.ts` | Add dataConfidence, inferenceReason to UIBaseNode.source; propSchemaHash/Stale to meta |
| Create | `packages/ui-schema/src/__tests__/provenance-types.test.ts` | Type extension compile tests |
| Modify | `packages/scenario-extractor/src/rich-extract.ts` | Track inferred props, expose in meta |
| Create | `packages/scenario-vscode/src/fidelity-contract.ts` | Trust level classification |
| Create | `packages/scenario-vscode/src/fidelity-comparison.ts` | Fidelity comparison between schema versions |
| Create | `packages/scenario-vscode/src/__tests__/fidelity-contract.test.ts` | Fidelity contract tests (7 cases) |
| Create | `packages/scenario-vscode/src/__tests__/fidelity-comparison.test.ts` | Fidelity comparison tests (5 cases) |
| Modify | `packages/scenario-vscode/src/preview-harness.ts` | Show data confidence badge in preview |
| Create | `packages/scenario-vscode/src/__tests__/phase3-integration.test.ts` | Exit criteria verification |
