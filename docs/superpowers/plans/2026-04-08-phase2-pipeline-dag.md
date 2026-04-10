# Phase 2: Rebuild the Pipeline as an Explicit DAG — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the monolithic sequential `run()` method with explicit pipeline stages that declare their dependencies, run concurrently where valid, and report timing metrics.

**Architecture:** A lightweight `PipelineStage` type declares each stage's name, dependencies, and whether it's blocking or background. A `runStages()` executor resolves the DAG and runs independent stages concurrently. Each stage is timed via `perf.ts`. Cancellation is stage-aware — completed stages keep their results.

**Tech Stack:** TypeScript, vitest, VS Code extension API

---

### Task 1: Pipeline Stage Types and DAG Executor

**Files:**
- Create: `packages/scenario-vscode/src/explorer/pipeline-dag.ts`
- Test: `packages/scenario-vscode/src/__tests__/pipeline-dag.test.ts`

- [ ] **Step 1: Write failing tests for the DAG executor**

```typescript
import { describe, it, expect } from "vitest";
import { runStages, type PipelineStage } from "../explorer/pipeline-dag.js";

describe("runStages", () => {
  it("runs stages in dependency order", async () => {
    const order: string[] = [];

    const stages: PipelineStage[] = [
      {
        name: "a",
        deps: [],
        blocking: true,
        run: async () => { order.push("a"); },
      },
      {
        name: "b",
        deps: ["a"],
        blocking: true,
        run: async () => { order.push("b"); },
      },
      {
        name: "c",
        deps: ["b"],
        blocking: true,
        run: async () => { order.push("c"); },
      },
    ];

    const result = await runStages(stages);
    expect(order).toEqual(["a", "b", "c"]);
    expect(result.completed).toEqual(["a", "b", "c"]);
    expect(result.failed).toEqual([]);
  });

  it("runs independent stages concurrently", async () => {
    const running = new Set<string>();
    let maxConcurrent = 0;

    const stages: PipelineStage[] = [
      {
        name: "a",
        deps: [],
        blocking: true,
        run: async () => {
          running.add("a");
          maxConcurrent = Math.max(maxConcurrent, running.size);
          await new Promise((r) => setTimeout(r, 50));
          running.delete("a");
        },
      },
      {
        name: "b",
        deps: [],
        blocking: true,
        run: async () => {
          running.add("b");
          maxConcurrent = Math.max(maxConcurrent, running.size);
          await new Promise((r) => setTimeout(r, 50));
          running.delete("b");
        },
      },
      {
        name: "c",
        deps: ["a", "b"],
        blocking: true,
        run: async () => { running.add("c"); running.delete("c"); },
      },
    ];

    await runStages(stages);
    expect(maxConcurrent).toBe(2);
  });

  it("does not run background stages synchronously", async () => {
    const order: string[] = [];

    const stages: PipelineStage[] = [
      {
        name: "main",
        deps: [],
        blocking: true,
        run: async () => { order.push("main"); },
      },
      {
        name: "cleanup",
        deps: ["main"],
        blocking: false,
        run: async () => {
          await new Promise((r) => setTimeout(r, 50));
          order.push("cleanup");
        },
      },
    ];

    const result = await runStages(stages);
    // Main completed, cleanup started but not awaited
    expect(result.completed).toContain("main");
    expect(order).toContain("main");
  });

  it("reports failed stages without blocking others", async () => {
    const order: string[] = [];

    const stages: PipelineStage[] = [
      {
        name: "a",
        deps: [],
        blocking: true,
        run: async () => { order.push("a"); },
      },
      {
        name: "b-fails",
        deps: ["a"],
        blocking: true,
        run: async () => { throw new Error("b broke"); },
      },
      {
        name: "c",
        deps: ["a"],
        blocking: true,
        run: async () => { order.push("c"); },
      },
    ];

    const result = await runStages(stages);
    expect(result.completed).toContain("a");
    expect(result.completed).toContain("c");
    expect(result.failed).toContain("b-fails");
  });

  it("skips stages whose dependencies failed", async () => {
    const order: string[] = [];

    const stages: PipelineStage[] = [
      {
        name: "a-fails",
        deps: [],
        blocking: true,
        run: async () => { throw new Error("a broke"); },
      },
      {
        name: "b",
        deps: ["a-fails"],
        blocking: true,
        run: async () => { order.push("b"); },
      },
    ];

    const result = await runStages(stages);
    expect(result.failed).toContain("a-fails");
    expect(result.skipped).toContain("b");
    expect(order).toEqual([]);
  });

  it("returns timing for each stage", async () => {
    const stages: PipelineStage[] = [
      {
        name: "fast",
        deps: [],
        blocking: true,
        run: async () => {},
      },
    ];

    const result = await runStages(stages);
    expect(result.timings.has("fast")).toBe(true);
    expect(typeof result.timings.get("fast")).toBe("number");
  });

  it("respects cancellation token", async () => {
    const order: string[] = [];
    let cancelled = false;

    const stages: PipelineStage[] = [
      {
        name: "a",
        deps: [],
        blocking: true,
        run: async () => {
          order.push("a");
          cancelled = true; // simulate cancellation after stage a
        },
      },
      {
        name: "b",
        deps: ["a"],
        blocking: true,
        run: async () => { order.push("b"); },
      },
    ];

    const result = await runStages(stages, () => cancelled);
    expect(result.completed).toContain("a");
    expect(result.skipped).toContain("b");
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/pipeline-dag.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement pipeline-dag.ts**

```typescript
/**
 * Lightweight DAG executor for pipeline stages.
 *
 * Each stage declares its name, dependencies, and whether it's blocking.
 * The executor resolves the dependency graph and runs independent stages
 * concurrently. Failed stages don't block siblings — only dependents are skipped.
 */

export interface PipelineStage {
  /** Unique stage name. */
  name: string;
  /** Names of stages that must complete before this one starts. */
  deps: string[];
  /** If true, the pipeline awaits this stage. If false, it's fire-and-forget. */
  blocking: boolean;
  /** The work to perform. */
  run: () => Promise<void>;
}

export interface StageResult {
  /** Stages that completed successfully. */
  completed: string[];
  /** Stages that threw an error. */
  failed: string[];
  /** Stages skipped because a dependency failed or was cancelled. */
  skipped: string[];
  /** Duration in ms per stage. */
  timings: Map<string, number>;
}

/**
 * Execute pipeline stages respecting the dependency DAG.
 *
 * - Independent stages run concurrently
 * - A failed stage skips its dependents but not its siblings
 * - Background (non-blocking) stages are started but not awaited
 * - An optional isCancelled callback is checked before each stage
 */
export async function runStages(
  stages: PipelineStage[],
  isCancelled?: () => boolean,
): Promise<StageResult> {
  const completed = new Set<string>();
  const failed = new Set<string>();
  const skipped = new Set<string>();
  const timings = new Map<string, number>();
  const backgroundPromises: Promise<void>[] = [];

  // Build lookup
  const stageMap = new Map<string, PipelineStage>();
  for (const stage of stages) {
    stageMap.set(stage.name, stage);
  }

  // Track which stages are done (completed, failed, or skipped)
  const settled = new Set<string>();
  const resolvers = new Map<string, () => void>();
  const waitFor = new Map<string, Promise<void>>();

  for (const stage of stages) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => { resolve = r; });
    resolvers.set(stage.name, resolve);
    waitFor.set(stage.name, promise);
  }

  function settle(name: string) {
    settled.add(name);
    resolvers.get(name)?.();
  }

  async function executeStage(stage: PipelineStage): Promise<void> {
    // Wait for all dependencies to settle
    for (const dep of stage.deps) {
      const depWait = waitFor.get(dep);
      if (depWait) await depWait;
    }

    // Check if any dependency failed
    for (const dep of stage.deps) {
      if (failed.has(dep) || skipped.has(dep)) {
        skipped.add(stage.name);
        settle(stage.name);
        return;
      }
    }

    // Check cancellation
    if (isCancelled?.()) {
      skipped.add(stage.name);
      settle(stage.name);
      return;
    }

    const start = performance.now();
    try {
      await stage.run();
      const duration = Math.round((performance.now() - start) * 100) / 100;
      timings.set(stage.name, duration);
      completed.add(stage.name);
    } catch (err) {
      const duration = Math.round((performance.now() - start) * 100) / 100;
      timings.set(stage.name, duration);
      failed.add(stage.name);
      console.error(`[scenario-pipeline] stage "${stage.name}" failed:`, err);
    }
    settle(stage.name);
  }

  // Launch all stages concurrently — each one waits for its own deps internally
  const blockingPromises: Promise<void>[] = [];

  for (const stage of stages) {
    const promise = executeStage(stage);
    if (stage.blocking) {
      blockingPromises.push(promise);
    } else {
      backgroundPromises.push(promise);
    }
  }

  // Await all blocking stages
  await Promise.all(blockingPromises);

  return {
    completed: [...completed],
    failed: [...failed],
    skipped: [...skipped],
    timings,
  };
}
```

- [ ] **Step 4: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/pipeline-dag.test.ts`
Expected: All 7 tests PASS

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/explorer/pipeline-dag.ts packages/scenario-vscode/src/__tests__/pipeline-dag.test.ts
git commit -m "feat: add DAG executor for pipeline stages

Lightweight stage runner that resolves dependencies, runs independent
stages concurrently, skips dependents of failed stages, fires background
stages without awaiting, and reports per-stage timing."
```

---

### Task 2: Refactor run() into Explicit Stages

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts`

- [ ] **Step 1: Refactor run() to use stage declarations**

Replace the body of the `run()` method with explicit stage definitions and a call to `runStages`. Add the import at the top:

```typescript
import { runStages, type PipelineStage } from "./pipeline-dag.js";
```

The refactored `run()` method should define stages like this:

```typescript
  async run(): Promise<PreviewRegistryFile> {
    this._cancelled = false;
    this.componentStates.clear();
    this._registry = undefined;

    this._globalPhase = "scanning";
    this.firePhaseChange("scanning");

    // Shared state between stages
    let registry: ComponentRegistryFile;
    const modulesById = new Map<string, UIModuleEntry>();

    const stages: PipelineStage[] = [
      {
        name: "scan",
        deps: [],
        blocking: true,
        run: async () => {
          registry = await scanWorkspaceComponents();
          for (const entry of registry.components) {
            this.componentStates.set(entry.componentId, {
              phase: "scanning",
              message: "Discovered",
            });
          }
        },
      },
      {
        name: "write-registry",
        deps: ["scan"],
        blocking: true,
        run: async () => {
          await writeRegistryArtifact(registry);
        },
      },
      {
        name: "write-suggestions",
        deps: ["scan"],
        blocking: false,
        run: async () => {
          await writeSuggestionsArtifact(generateScenarioSuggestions(registry));
        },
      },
      {
        name: "detect-runtime",
        deps: ["scan"],
        blocking: false,
        run: async () => {
          try {
            this._detectedRuntime = await detectRuntime(registry.workspaceRoot);
          } catch {
            this._detectedRuntime = undefined;
          }
        },
      },
      {
        name: "process-components",
        deps: ["write-registry"],
        blocking: true,
        run: async () => {
          this._globalPhase = "processing";
          this.firePhaseChange("processing");

          const BATCH_SIZE = 8;
          for (let i = 0; i < registry.components.length; i += BATCH_SIZE) {
            if (this._cancelled) break;
            const batch = registry.components.slice(i, i + BATCH_SIZE);
            await Promise.all(
              batch.map(async (entry) => {
                if (this._cancelled) return;
                try {
                  await this.processComponent(entry, registry, modulesById);
                } catch (err) {
                  this.setComponentState(entry.componentId, {
                    phase: "error",
                    error: err instanceof Error ? err.message : String(err),
                  });
                }
              }),
            );
          }
        },
      },
      {
        name: "enrich-storybook",
        deps: ["process-components"],
        blocking: true,
        run: async () => {
          await this.enrichWithStorybook(registry, modulesById);
        },
      },
      {
        name: "build-preview-registry",
        deps: ["enrich-storybook"],
        blocking: true,
        run: async () => {
          const previewRegistry: PreviewRegistryFile = {
            generatedAt: new Date().toISOString(),
            workspaceRoot: registry.workspaceRoot,
            modules: Array.from(modulesById.values())
              .map((mod) => ({
                ...mod,
                components: mod.components.sort((left, right) =>
                  left.componentId.localeCompare(right.componentId),
                ),
              }))
              .sort((left, right) => left.moduleLabel.localeCompare(right.moduleLabel)),
          };
          await writePreviewRegistryArtifact(previewRegistry);
          this._registry = previewRegistry;
        },
      },
      {
        name: "clean-stale-artifacts",
        deps: ["build-preview-registry"],
        blocking: false,
        run: async () => {
          await cleanStaleArtifacts(registry.workspaceRoot, registry);
        },
      },
      {
        name: "warm-recent-schemas",
        deps: ["build-preview-registry"],
        blocking: false,
        run: async () => {
          await warmRecentSchemas(registry.workspaceRoot);
        },
      },
    ];

    const result = await runStages(stages, () => this._cancelled);

    // Log stage timings
    for (const [name, ms] of result.timings) {
      console.log(`[scenario-perf] stage ${name}: ${ms}ms`);
    }

    if (result.failed.length > 0) {
      console.warn(`[scenario-pipeline] failed stages: ${result.failed.join(", ")}`);
    }

    this._globalPhase = "ready";
    this.firePhaseChange("ready");
    this.fireImmediate({ type: "complete", summary: this.getSummary() });

    return this._registry ?? this.buildEmptyRegistry(
      registry!?.workspaceRoot ?? "",
    );
  }
```

- [ ] **Step 2: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: Same results as before — no regressions

- [ ] **Step 3: Commit**

```bash
git add packages/scenario-vscode/src/explorer/processing-pipeline.ts
git commit -m "refactor: restructure run() into explicit DAG stages

Pipeline stages now declare dependencies explicitly. Independent stages
(write-suggestions, detect-runtime) run concurrently. Background stages
(clean-stale-artifacts, warm-recent-schemas) fire without blocking.
Per-stage timing is logged."
```

---

### Task 3: Stage Timing Summary

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts`

- [ ] **Step 1: Add stageTiming to PipelineProgressEvent**

In `processing-pipeline.ts`, update the `PipelineProgressEvent` interface to include timing data:

```typescript
export interface PipelineProgressEvent {
  type: "phase-change" | "component-update" | "complete";
  globalPhase?: "idle" | "scanning" | "processing" | "ready";
  componentId?: string;
  state?: ComponentProcessingState;
  summary?: { total: number; ready: number; partial: number; error: number };
  /** Per-stage timing in ms, available on "complete" events. */
  stageTimings?: Record<string, number>;
}
```

- [ ] **Step 2: Pass timings to the complete event**

In the `run()` method, update the complete event to include timing data:

```typescript
    this.fireImmediate({
      type: "complete",
      summary: this.getSummary(),
      stageTimings: Object.fromEntries(result.timings),
    });
```

- [ ] **Step 3: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: No regressions

- [ ] **Step 4: Commit**

```bash
git add packages/scenario-vscode/src/explorer/processing-pipeline.ts
git commit -m "feat: include per-stage timing in pipeline complete events"
```

---

## File Structure Summary

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/explorer/pipeline-dag.ts` | DAG executor — resolves deps, runs stages, reports timings |
| Create | `src/__tests__/pipeline-dag.test.ts` | DAG executor tests (7 cases) |
| Modify | `src/explorer/processing-pipeline.ts` | Refactor run() to use stage declarations |
