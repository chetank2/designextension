# Enforcement & Wiring: propSchema Ownership, SourceCache Contract, Policy Module Integration

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (1) Thread `propSchema` as an explicit parameter through all runtime functions so the registry is the sole read authority, (2) enforce SourceCache as a hard contract in the VS Code render path, (3) wire policy modules (fidelity-contract, writeback-safety, artifact-ownership) into actual product flows.

**Architecture:** Functions that consume propSchema gain an explicit `propSchema: PropSchema` parameter. Callers with registry access pass the canonical schema; callers without pass `sidecar.propSchema` as a documented fallback. `render-schema.ts` stops silently falling back to direct file reads. The canvas variant builder calls `classifyFidelity` to populate trust metadata. The writeback flow calls `classifyWritebackSafety` on each patch intent entry to annotate changes with safety classification. The writeback brief includes safety labels.

**Tech Stack:** TypeScript, vitest, scenario-core, scenario-vscode

---

## File Structure

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `src/isolated-preview.ts` | Add `propSchema` param to `assessPreviewReadiness` |
| Modify | `src/preview-harness.ts` | Add `propSchema` param to `buildPropsExpression`, `computeDataConfidence` |
| Modify | `src/capture-bridge.ts` | Add `propSchema` param to `writeCapturedPropsToScenario` |
| Modify | `src/explorer/registry-builder.ts` | Pass `entry.propSchema` to callers, fix own `sidecar.propSchema` read |
| Modify | `src/explorer/processing-pipeline.ts` | Pass `entry.propSchema` to `assessPreviewState` wrapper |
| Modify | `src/canvas/component-controller.ts` | Pass `propSchema` explicitly, wire `classifyFidelity` |
| Modify | `src/render-schema.ts` | Make SourceCache mandatory (throw on miss, not fallback) |
| Modify | `src/writeback.ts` | Annotate patch intents with safety classification |
| Modify | `src/writeback-brief.ts` | Include safety labels in generated brief |
| Modify | `src/__tests__/isolated-preview.test.ts` | Update calls with `propSchema` param |
| Modify | `src/__tests__/reliability.test.ts` | Update calls with `propSchema` param |

All paths are relative to `packages/scenario-vscode/`.

---

### Task 1: Add `propSchema` param to `assessPreviewReadiness`

**Files:**
- Modify: `packages/scenario-vscode/src/isolated-preview.ts`
- Modify: `packages/scenario-vscode/src/__tests__/isolated-preview.test.ts`

- [ ] **Step 1: Change function signature**

In `packages/scenario-vscode/src/isolated-preview.ts`, change `assessPreviewReadiness` (line 36):

```typescript
// BEFORE:
export function assessPreviewReadiness(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText?: string,
): PreviewReadinessAssessment {

// AFTER:
export function assessPreviewReadiness(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText?: string,
  propSchema?: PropSchema,
): PreviewReadinessAssessment {
```

Add import at top if not present:
```typescript
import type { PropSchema } from "scenario-core";
```

Then change line 64:
```typescript
// BEFORE:
  for (const [propName, field] of Object.entries(sidecar.propSchema)) {

// AFTER:
  for (const [propName, field] of Object.entries(propSchema ?? sidecar.propSchema)) {
```

- [ ] **Step 2: Update callers that have registry data**

In `packages/scenario-vscode/src/explorer/registry-builder.ts`, find the call to `assessPreviewReadiness` (~line 57):
```typescript
// BEFORE:
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText);

// AFTER:
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText, entry?.propSchema);
```

Check the function signature of `assessPreviewState` in registry-builder.ts — if it doesn't have `entry` in scope, thread it through. The function at line 52 takes `(sidecar, scenarioName, sourceText)`. Add an optional 4th param:

```typescript
// BEFORE:
function assessPreviewState(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
): { previewStatus: "ready" | "blocked"; previewMessage?: string } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText);

// AFTER:
function assessPreviewState(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): { previewStatus: "ready" | "blocked"; previewMessage?: string } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText, propSchema);
```

Do the same for the `assessPreviewState` wrapper in `processing-pipeline.ts` (~line 75):
```typescript
// BEFORE:
function assessPreviewState(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
): { previewStatus: "ready" | "blocked"; previewMessage?: string } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText);

// AFTER:
function assessPreviewState(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): { previewStatus: "ready" | "blocked"; previewMessage?: string } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText, propSchema);
```

Then update the call to `assessPreviewState` in the `processComponent` method of `ProcessingPipeline` to pass `entry.propSchema`. Search for `assessPreviewState(sidecar,` and add the 4th param.

- [ ] **Step 3: Update tests**

In `packages/scenario-vscode/src/__tests__/isolated-preview.test.ts`, the existing tests pass `sidecar` which contains `propSchema`. Since the new param is optional with a fallback, existing tests should still pass without changes. Run them:

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/isolated-preview.test.ts`
Expected: All pass (backward compatible)

- [ ] **Step 4: Run full suite, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `refactor: thread propSchema param through assessPreviewReadiness`

---

### Task 2: Add `propSchema` param to `buildPropsExpression` and `computeDataConfidence`

**Files:**
- Modify: `packages/scenario-vscode/src/preview-harness.ts`

- [ ] **Step 1: Change `buildPropsExpression` signature and body**

In `packages/scenario-vscode/src/preview-harness.ts`, find `buildPropsExpression` (~line 447):

```typescript
// BEFORE:
function buildPropsExpression(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
): string {

// AFTER:
function buildPropsExpression(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): string {
```

Add import if not present:
```typescript
import type { PropSchema } from "scenario-core";
```

Replace line ~457 (`sidecar.propSchema` in `sanitizeSidecarProps`):
```typescript
// BEFORE:
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    sidecar.propSchema,
  );

// AFTER:
  const schema = propSchema ?? sidecar.propSchema;
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    schema,
  );
```

Replace line ~463 (`Object.entries(sidecar.propSchema)`):
```typescript
// BEFORE:
  const lines = Object.entries(sidecar.propSchema).map(([propName, field]) => {

// AFTER:
  const lines = Object.entries(schema).map(([propName, field]) => {
```

- [ ] **Step 2: Change `computeDataConfidence` signature and body**

Find `computeDataConfidence` (~line 616):

```typescript
// BEFORE:
function computeDataConfidence(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
): "explicit" | "inferred" | "stubbed" {

// AFTER:
function computeDataConfidence(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): "explicit" | "inferred" | "stubbed" {
```

Replace line ~626 and ~633:
```typescript
// BEFORE:
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    sidecar.propSchema,
  );
  ...
  for (const [propName, field] of Object.entries(sidecar.propSchema)) {

// AFTER:
  const schema = propSchema ?? sidecar.propSchema;
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    schema,
  );
  ...
  for (const [propName, field] of Object.entries(schema)) {
```

- [ ] **Step 3: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `refactor: thread propSchema param through buildPropsExpression and computeDataConfidence`

---

### Task 3: Add `propSchema` param to `writeCapturedPropsToScenario`

**Files:**
- Modify: `packages/scenario-vscode/src/capture-bridge.ts`

- [ ] **Step 1: Change function signature**

Find `writeCapturedPropsToScenario` (~line 971):

```typescript
// BEFORE:
export function writeCapturedPropsToScenario(
  sidecar: ComponentScenarioFile,
  realProps: Record<string, unknown>,
  targetScenarioName?: string,
): boolean {

// AFTER:
export function writeCapturedPropsToScenario(
  sidecar: ComponentScenarioFile,
  realProps: Record<string, unknown>,
  targetScenarioName?: string,
  propSchema?: PropSchema,
): boolean {
```

Add import if not present:
```typescript
import type { PropSchema } from "scenario-core";
```

Replace line ~995:
```typescript
// BEFORE:
      const field = sidecar.propSchema[propName];

// AFTER:
      const field = (propSchema ?? sidecar.propSchema)[propName];
```

- [ ] **Step 2: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `refactor: thread propSchema param through writeCapturedPropsToScenario`

---

### Task 4: Fix `registry-builder.ts` last `sidecar.propSchema` read

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/registry-builder.ts`

- [ ] **Step 1: Fix line ~347**

In `registry-builder.ts`, the function that iterates registry entries and loads sidecars has `entry` in scope. Find:

```typescript
      for (const [propName, field] of Object.entries(sidecar.propSchema)) {
```

Replace with:

```typescript
      for (const [propName, field] of Object.entries(entry.propSchema)) {
```

The `entry` variable is the `ComponentRegistryEntry` from the registry — it's the loop variable in the enclosing `for (const entry of registry.components)`.

- [ ] **Step 2: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `refactor: use entry.propSchema in registry-builder mockData migration`

---

### Task 5: Thread `propSchema` through canvas component-controller

**Files:**
- Modify: `packages/scenario-vscode/src/canvas/component-controller.ts`

- [ ] **Step 1: Fix buildComponentCanvasVariants call sites**

In the function that loads sidecar and builds canvas variants (~line 117-138), the `sidecar.propSchema` reads don't have a registry entry in scope — the function only loads the sidecar file. The sidecar's propSchema is already stale-synced by the pipeline, so this is the correct fallback.

However, we should make the code explicit about this. Add a local alias at the top of each function that builds the canvas:

```typescript
  // propSchema from sidecar (stale-synced from registry during pipeline run)
  const propSchema = sidecar.propSchema;
```

Then replace all `sidecar.propSchema` references with `propSchema`:

Around lines 120-131:
```typescript
  const axisConfig = deriveAxisConfig(propSchema, sidecar.scenarios);
  const variantDrivers = Object.entries(propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);
  ...
    propSchema: propSchema,
```

Around lines 189, 196:
```typescript
    mergedProps: sanitizeSidecarProps({ ...scenario.conditions, ...scenario.props }, propSchema),
```

Same pattern for the second canvas-build function around lines 922-930.

- [ ] **Step 2: Wire `classifyFidelity` into variant building**

Add import:
```typescript
import { classifyFidelity } from "../fidelity-contract.js";
```

In the variant building loop (~line 186-214), after the existing `fidelityScore` and `fidelityWarnings` lines, the variant already has `schemaSource` and `fidelityScore`. Use `classifyFidelity` to set a `trustLevel`:

Find where each variant object is constructed (around line 186). After the existing `fidelityWarnings` line, add:

```typescript
        // Classify trust level using the fidelity contract
        ...(() => {
          const fidelity = classifyFidelity({
            schemaSource: activeSchema.meta?.schemaSource,
            fidelityScore: activeSchema.meta?.fidelityScore,
            propSchemaStale: activeSchema.meta?.propSchemaStale ?? false,
          });
          return {
            trustLevel: fidelity.trustLevel,
            trustLabel: fidelity.label,
          };
        })(),
```

Wait — this won't work cleanly with the object spread. A simpler approach: compute fidelity before the push and add it as explicit fields.

Before the `variants.push({` line:

```typescript
      const fidelity = classifyFidelity({
        schemaSource: activeSchema.meta?.schemaSource,
        fidelityScore: activeSchema.meta?.fidelityScore,
        propSchemaStale: activeSchema.meta?.propSchemaStale ?? false,
      });
```

Then in the variant object, add after `fidelityWarnings`:

```typescript
        trustLevel: fidelity.trustLevel,
        trustLabel: fidelity.label,
```

- [ ] **Step 3: Add trustLevel and trustLabel to ComponentCanvasVariant**

In `packages/scenario-vscode/src/types.ts`, add to the `ComponentCanvasVariant` interface:

```typescript
  trustLevel?: "verified" | "partial" | "inferred" | "degraded" | "stale";
  trustLabel?: string;
```

- [ ] **Step 4: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `feat: thread propSchema alias in canvas, wire classifyFidelity into variant building`

---

### Task 6: Enforce SourceCache in render-schema.ts

**Files:**
- Modify: `packages/scenario-vscode/src/render-schema.ts`

- [ ] **Step 1: Make cache lookup mandatory**

Currently `render-schema.ts` wraps the sourceCache lookup in try/catch with silent fallback. Change it to only catch sidecar-read errors, not cache misses:

```typescript
// BEFORE (current render-schema.ts):
export async function generateRenderSchemaFromSidecar(input: {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
}): Promise<UISchemaDocument> {
  let cachedSource: { source: string; ast: import("typescript").SourceFile } | undefined;
  try {
    const sidecar = JSON.parse(await readFile(input.sidecarPath, "utf8")) as { filePath: string };
    const componentPath = path.resolve(input.workspaceRoot, sidecar.filePath);
    const entry = await sourceCache.get(componentPath);
    cachedSource = { source: entry.source, ast: entry.ast };
  } catch {
    // Fall back to letting rich-extract read the file itself
  }

  return richExtract({
    ...input,
    inferPropValue: inferPropValueFromSource,
    sourceText: cachedSource?.source,
    sourceAst: cachedSource?.ast,
  });
}

// AFTER:
export async function generateRenderSchemaFromSidecar(input: {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
}): Promise<UISchemaDocument> {
  const sidecar = JSON.parse(await readFile(input.sidecarPath, "utf8")) as { filePath: string };
  const componentPath = path.resolve(input.workspaceRoot, sidecar.filePath);
  const cacheEntry = await sourceCache.get(componentPath);

  return richExtract({
    ...input,
    inferPropValue: inferPropValueFromSource,
    sourceText: cacheEntry.source,
    sourceAst: cacheEntry.ast,
  });
}
```

This makes the sourceCache mandatory when called through the VS Code extension. If the cache fails, the error propagates — which is correct, because it means the file doesn't exist or can't be read.

- [ ] **Step 2: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `refactor: enforce SourceCache as mandatory read path in render-schema`

---

### Task 7: Wire `classifyWritebackSafety` into writeback flow

**Files:**
- Modify: `packages/scenario-vscode/src/writeback.ts`
- Modify: `packages/scenario-vscode/src/writeback-brief.ts`

- [ ] **Step 1: Add safety classification to each PatchIntentEntry**

In `packages/scenario-vscode/src/types.ts`, add to `PatchIntentEntry`:

```typescript
  /** Safety classification from writeback-safety policy. */
  safetyLabel?: string;
  /** Whether this change requires human review per policy. */
  requiresReview?: boolean;
```

- [ ] **Step 2: Annotate entries in generatePatchIntent**

In `packages/scenario-vscode/src/writeback.ts`, add import:

```typescript
import { classifyWritebackSafety } from "./writeback-safety.js";
```

In the `generatePatchIntent` function, after each `PatchIntentEntry` is constructed (~line 184, inside the for loop), annotate it:

Find where `changeSet.push({...})` is called. After constructing the entry object but before pushing, add the safety classification:

```typescript
// BEFORE:
      changeSet.push({
        nodeId,
        changeKind,
        field,
        before: beforeValue,
        after: afterValue,
        confidence: resolution.confidence,
        suggestedTarget: resolution.target,
        suggestedStrategy: resolution.strategy,
        reason: resolution.reason,
      });

// AFTER:
      const entry: PatchIntentEntry = {
        nodeId,
        changeKind,
        field,
        before: beforeValue,
        after: afterValue,
        confidence: resolution.confidence,
        suggestedTarget: resolution.target,
        suggestedStrategy: resolution.strategy,
        reason: resolution.reason,
      };
      const safety = classifyWritebackSafety(entry);
      entry.safetyLabel = safety.label;
      entry.requiresReview = safety.requiresReview;
      changeSet.push(entry);
```

- [ ] **Step 3: Include safety labels in writeback brief**

In `packages/scenario-vscode/src/writeback-brief.ts`, in the detailed changes section (~line 32-42), add after the existing `Reason` line:

```typescript
// BEFORE:
    sections.push(`- **Reason:** ${entry.reason}`);

// AFTER:
    sections.push(`- **Reason:** ${entry.reason}`);
    if (entry.safetyLabel) {
      sections.push(`- **Safety:** ${entry.safetyLabel}`);
    }
```

- [ ] **Step 4: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run`
Commit: `feat: wire classifyWritebackSafety into patch intent generation and brief`

---

### Task 8: Structural verification tests

**Files:**
- Create: `packages/scenario-vscode/src/__tests__/enforcement-wiring.test.ts`

- [ ] **Step 1: Write verification tests**

```typescript
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "..");

describe("propSchema ownership enforcement", () => {
  const FILES_WITH_PROPSCHEMA_PARAM = [
    { file: "isolated-preview.ts", fn: "assessPreviewReadiness", paramName: "propSchema" },
    { file: "preview-harness.ts", fn: "buildPropsExpression", paramName: "propSchema" },
    { file: "preview-harness.ts", fn: "computeDataConfidence", paramName: "propSchema" },
    { file: "capture-bridge.ts", fn: "writeCapturedPropsToScenario", paramName: "propSchema" },
  ];

  for (const { file, fn, paramName } of FILES_WITH_PROPSCHEMA_PARAM) {
    it(`${file}:${fn} accepts explicit ${paramName} param`, () => {
      const source = readFileSync(path.join(SRC, file), "utf8");
      const fnIdx = source.indexOf(`function ${fn}(`);
      expect(fnIdx).toBeGreaterThan(-1);
      const sig = source.slice(fnIdx, fnIdx + 500);
      expect(sig).toContain(paramName);
    });
  }

  it("registry-builder.ts iterates entry.propSchema, not sidecar.propSchema", () => {
    const source = readFileSync(path.join(SRC, "explorer/registry-builder.ts"), "utf8");
    // Find mockData migration loop
    const migrationIdx = source.indexOf("propName in scenario.mockData");
    expect(migrationIdx).toBeGreaterThan(-1);
    // The for-of loop just above should use entry.propSchema
    const before = source.slice(Math.max(0, migrationIdx - 300), migrationIdx);
    expect(before).toContain("Object.entries(entry.propSchema)");
  });
});

describe("SourceCache hard boundary in render-schema", () => {
  it("render-schema.ts does not have a catch fallback for sourceCache", () => {
    const source = readFileSync(path.join(SRC, "render-schema.ts"), "utf8");
    // Should NOT contain the old fallback pattern
    expect(source).not.toContain("Fall back to letting rich-extract read");
    // Should contain direct sourceCache.get usage
    expect(source).toContain("sourceCache.get(");
  });
});

describe("Policy modules wired into runtime", () => {
  it("component-controller.ts imports classifyFidelity", () => {
    const source = readFileSync(path.join(SRC, "canvas/component-controller.ts"), "utf8");
    expect(source).toContain('from "../fidelity-contract.js"');
    expect(source).toContain("classifyFidelity(");
  });

  it("writeback.ts imports classifyWritebackSafety", () => {
    const source = readFileSync(path.join(SRC, "writeback.ts"), "utf8");
    expect(source).toContain('from "./writeback-safety.js"');
    expect(source).toContain("classifyWritebackSafety(");
  });

  it("writeback-brief.ts includes safetyLabel", () => {
    const source = readFileSync(path.join(SRC, "writeback-brief.ts"), "utf8");
    expect(source).toContain("safetyLabel");
  });
});
```

- [ ] **Step 2: Run tests, commit**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/enforcement-wiring.test.ts`
Expected: All pass

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: Full suite passes

Commit: `test: add enforcement and wiring verification tests`

---

## Self-Review

**Spec coverage:**
- "sidecar.propSchema reads replaced" → Tasks 1-4 thread `propSchema` param through all 5 flagged functions. Task 5 aliases in canvas controller.
- "SourceCache enforced in render-schema" → Task 6 removes fallback, makes cache mandatory.
- "Policy modules wired into runtime" → Task 5 wires `classifyFidelity` into canvas, Task 7 wires `classifyWritebackSafety` into writeback flow and brief.
- Structural verification → Task 8.

**Intentional design choices:**
- `propSchema` params are optional with `?? sidecar.propSchema` fallback. This is backward-compatible — existing callers without registry access still work. Callers with registry access pass the canonical schema.
- `artifact-ownership` is NOT wired into runtime in this plan. It's a policy declaration module — its value is in documenting the system, not in runtime enforcement. The writeback flow already has `writeRequiresReview` logic built into `writeback-safety.ts`. Wiring `getArtifactFlowRules` into the writeback flow would add a redundant check that doesn't change behavior. Same for `figma-role.ts` — it's a product decision document, not runtime code.
- `rich-extract.ts:2914` reads `sidecar.propSchema` inside the extractor package. This is the sidecar file's own propSchema from JSON. The extractor doesn't have registry access. The stale-sync mechanism ensures this copy is current. Adding a `propSchema` input to `RichExtractInput` would be cleaner but is a larger change that affects the CLI path too — out of scope for this plan.

**Type consistency:** `PropSchema` type from `scenario-core` used consistently. `propSchema?: PropSchema` param pattern used in all modified functions. `safetyLabel` and `requiresReview` added to `PatchIntentEntry` and read in `writeback-brief.ts`.

**Placeholder scan:** No TBDs, TODOs, or vague steps.
