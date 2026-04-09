import path from "node:path";
import { sourceCache } from "../source-cache.js";
import * as vscode from "vscode";
import type { ComponentScenarioFile, PropSchema } from "scenario-core";
import type {
  ComponentRegistryEntry,
  ComponentRegistryFile,
  PreviewComponentEntry,
  PreviewRegistryFile,
  PreviewStateEntry,
  UIModuleEntry,
} from "../types.js";
import { generateStarterSidecar, generateScenarioSuggestions } from "../generator.js";
import { assessPreviewReadiness } from "../isolated-preview.js";
import { inferPropValueFromSource } from "../mock-inference.js";
import {
  loadJsonFile,
  scanWorkspaceComponents,
  scanChangedFiles,
  writeGeneratedSidecar,
  writePreviewRegistryArtifact,
  writeRegistryArtifact,
  writeSuggestionsArtifact,
} from "../scanner.js";
import { detectRuntime } from "../adapters/runtime/index.js";
import type { RuntimeAdapter } from "../adapters/runtime/types.js";
import { scanStorybookStories, mapStoriesToSidecar } from "../storybook/index.js";
import { classifyRegistryEntry, isProviderOrWrapper } from "./classification.js";
import { runStages, type PipelineStage } from "./pipeline-dag.js";
import {
  fileExists,
  getSchemaCacheEntry,
  cleanStaleArtifacts,
  warmRecentSchemas,
} from "./schema-status.js";
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";
import {
  inferModuleInfo,
  inferDataSourceAndConfidence,
  getDetectedRuntime,
} from "./registry-builder.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ComponentProcessingPhase =
  | "scanning"
  | "generating"
  | "capturing"
  | "ready"
  | "partial"
  | "error";

export interface ComponentProcessingState {
  phase: ComponentProcessingPhase;
  message?: string;
  captureProgress?: { done: number; total: number };
  error?: string;
}

export interface PipelineProgressEvent {
  type: "phase-change" | "component-update" | "complete";
  globalPhase?: "idle" | "scanning" | "processing" | "ready";
  componentId?: string;
  state?: ComponentProcessingState;
  summary?: { total: number; ready: number; partial: number; error: number };
  /** Per-stage timing in ms, available on "complete" events. */
  stageTimings?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Helpers (mirrors registry-builder's private helper)
// ---------------------------------------------------------------------------

function assessPreviewState(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): { previewStatus: "ready" | "blocked"; previewMessage?: string } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText, propSchema);
  if (assessment.status.startsWith("blocked")) {
    return {
      previewStatus: "blocked",
      previewMessage: assessment.reasons
        .map((reason) => `[${reason.category}] ${reason.message}`)
        .join("\n"),
    };
  }

  return {
    previewStatus: "ready",
    previewMessage:
      assessment.status === "ready-with-stubs"
        ? `Preview will mount with stubs for: ${assessment.stubbedProps.join(", ")}`
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// ProcessingPipeline
// ---------------------------------------------------------------------------

/** Minimum interval (ms) between event firings to avoid flooding listeners. */
const DEBOUNCE_MS = 200;

export class ProcessingPipeline {
  private readonly _onProgress = new vscode.EventEmitter<PipelineProgressEvent>();
  readonly onProgress = this._onProgress.event;

  private componentStates = new Map<string, ComponentProcessingState>();
  private _globalPhase: "idle" | "scanning" | "processing" | "ready" = "idle";
  private _cancelled = false;
  private _lastFireTime = 0;
  private _pendingFire: ReturnType<typeof setTimeout> | undefined;
  private _pendingEvent: PipelineProgressEvent | undefined;

  /** The final registry produced by the last successful run. */
  private _registry: PreviewRegistryFile | undefined;

  /** The component registry from the last full scan (needed for incremental merges). */
  private _componentRegistry: ComponentRegistryFile | null = null;

  /** The detected runtime adapter (set during scanning). */
  private _detectedRuntime: RuntimeAdapter | undefined;

  // -- Public accessors -----------------------------------------------------

  get globalPhase() {
    return this._globalPhase;
  }

  get registry(): PreviewRegistryFile | undefined {
    return this._registry;
  }

  get detectedRuntime(): RuntimeAdapter | undefined {
    return this._detectedRuntime;
  }

  getComponentState(componentId: string): ComponentProcessingState | undefined {
    return this.componentStates.get(componentId);
  }

  getSummary(): { total: number; ready: number; partial: number; error: number } {
    let total = 0,
      ready = 0,
      partial = 0,
      error = 0;
    for (const state of this.componentStates.values()) {
      total++;
      if (state.phase === "ready") ready++;
      else if (state.phase === "partial") partial++;
      else if (state.phase === "error") error++;
    }
    return { total, ready, partial, error };
  }

  cancel() {
    this._cancelled = true;
  }

  // -- Pipeline execution ---------------------------------------------------

  async run(): Promise<PreviewRegistryFile> {
    this._cancelled = false;
    this.componentStates.clear();
    this._registry = undefined;

    this._globalPhase = "scanning";
    this.firePhaseChange("scanning");

    // Shared state populated by stages
    let registry!: ComponentRegistryFile;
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
          this._componentRegistry = registry;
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
    this.fireImmediate({
      type: "complete",
      summary: this.getSummary(),
      stageTimings: Object.fromEntries(result.timings),
    });

    return this._registry ?? this.buildEmptyRegistry(registry?.workspaceRoot ?? "");
  }

  /**
   * Incremental refresh: only re-process components affected by the given
   * changed files. Falls back to full run() if no prior registry exists.
   */
  async incrementalRun(changedFiles: string[]): Promise<PreviewRegistryFile> {
    // If we have no prior registry, fall back to full run
    if (!this._registry || this._registry.modules.length === 0 || !this._componentRegistry) {
      return this.run();
    }

    if (changedFiles.length === 0) {
      return this._registry;
    }

    this._cancelled = false;
    this._globalPhase = "processing";
    this.firePhaseChange("processing");

    // Determine which components are affected by the changed files
    const affectedComponentIds = new Set<string>();
    const normalizedChanges = changedFiles.map((f) => f.replace(/\\/g, "/"));

    for (const mod of this._registry.modules) {
      for (const comp of mod.components) {
        const compPath = comp.filePath.replace(/\\/g, "/");
        const sidecarPath = comp.sidecarPath.replace(/\\/g, "/");

        for (const changed of normalizedChanges) {
          if (changed.endsWith(compPath) || changed === sidecarPath) {
            affectedComponentIds.add(comp.componentId);
            break;
          }
        }
      }
    }

    if (affectedComponentIds.size === 0) {
      // No known components affected — could be a new file; do full run
      return this.run();
    }

    // Targeted re-parse: only changed files are re-read and re-parsed.
    let registry: ComponentRegistryFile;
    try {
      registry = await scanChangedFiles(changedFiles, this._componentRegistry);
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }
    this._componentRegistry = registry;

    if (this._cancelled) {
      return this._registry;
    }

    await writeRegistryArtifact(registry);

    // Rebuild only affected components; preserve existing module entries for the rest
    const modulesById = new Map<string, UIModuleEntry>();

    // Copy existing modules, excluding affected components
    for (const mod of this._registry.modules) {
      const cloned: UIModuleEntry = {
        ...mod,
        components: mod.components
          .filter((c) => !affectedComponentIds.has(c.componentId))
          .map((c) => ({ ...c })),
      };
      if (cloned.components.length > 0) {
        modulesById.set(cloned.moduleId, cloned);
      }
    }

    // Re-process only affected components
    const affectedEntries = registry.components.filter((e) =>
      affectedComponentIds.has(e.componentId),
    );

    const BATCH_SIZE = 8;
    for (let i = 0; i < affectedEntries.length; i += BATCH_SIZE) {
      if (this._cancelled) break;
      const batch = affectedEntries.slice(i, i + BATCH_SIZE);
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

    // Build final registry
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

    // Background tasks
    cleanStaleArtifacts(registry.workspaceRoot, registry).catch(() => {});

    this._globalPhase = "ready";
    this.firePhaseChange("ready");
    this.fireImmediate({ type: "complete", summary: this.getSummary() });

    return previewRegistry;
  }

  // -- Per-component processing ---------------------------------------------

  private async processComponent(
    entry: ComponentRegistryEntry,
    registry: ComponentRegistryFile,
    modulesById: Map<string, UIModuleEntry>,
  ): Promise<void> {
    const componentKind = classifyRegistryEntry(entry);
    const isInfrastructure =
      componentKind !== "visual-component" && componentKind !== "layout-shell";

    // Infrastructure components skip sidecar generation
    if (isInfrastructure || isProviderOrWrapper(entry)) {
      const moduleInfo = inferModuleInfo(entry.filePath);
      const mod = modulesById.get(moduleInfo.moduleId) ?? {
        moduleId: moduleInfo.moduleId,
        moduleLabel: moduleInfo.moduleLabel,
        sourceRoot: moduleInfo.sourceRoot,
        components: [],
      };
      mod.components.push({
        componentId: entry.componentId,
        filePath: entry.filePath,
        sidecarPath: "",
        moduleId: moduleInfo.moduleId,
        moduleLabel: moduleInfo.moduleLabel,
        warnings: entry.warnings,
        componentKind,
        previewStates: [],
      });
      modulesById.set(moduleInfo.moduleId, mod);

      this.setComponentState(entry.componentId, {
        phase: "ready",
        message: `Infrastructure component (${componentKind})`,
      });
      return;
    }

    // -- Generating phase --
    this.setComponentState(entry.componentId, {
      phase: "generating",
      message: "Checking sidecar",
    });

    const sidecarPath = path.join(
      registry.workspaceRoot,
      ".scenario",
      "sidecars",
      `${entry.componentId}.scenario.json`,
    );

    if (!(await fileExists(sidecarPath))) {
      const sidecar = generateStarterSidecar(entry);
      await writeGeneratedSidecar(
        registry.workspaceRoot,
        `${entry.componentId}.scenario.json`,
        sidecar,
      );
    }

    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    const componentPath = path.join(registry.workspaceRoot, sidecar.filePath);
    const componentSource = await sourceCache.getSource(componentPath).catch(() => "");

    // Migrate mockData → props where appropriate
    let sidecarDirty = false;

    // Check if sidecar schema is stale relative to registry
    if (isSchemaStale(entry.propSchema, sidecar.propSchemaHash)) {
      sidecar.propSchema = entry.propSchema;
      sidecar.propSchemaHash = computeSchemaHash(entry.propSchema);
      sidecarDirty = true;

      // Add warning visible in the explorer
      const staleNote = "[schema] propSchema updated from registry — component API may have changed";
      if (!entry.warnings.includes(staleNote)) {
        entry.warnings.push(staleNote);
      }
    }

    for (const scenario of sidecar.scenarios) {
      if (!scenario.mockData) {
        scenario.mockData = {};
      }
      if (!scenario.props) {
        scenario.props = {};
      }
      for (const [propName, field] of Object.entries(entry.propSchema)) {
        if (propName in scenario.mockData) {
          if (!(propName in scenario.props) && !(propName in scenario.conditions)) {
            scenario.props[propName] = scenario.mockData[propName];
          }
          delete scenario.mockData[propName];
          sidecarDirty = true;
        }
        if (field.type !== "object" && field.type !== "unknown") {
          continue;
        }
        if (propName in scenario.props || propName in scenario.conditions) {
          continue;
        }
        const inferred = componentSource
          ? inferPropValueFromSource(componentSource, propName, field)
          : undefined;
        if (inferred !== undefined) {
          scenario.props[propName] = inferred;
          sidecarDirty = true;
        }
      }
    }
    if (sidecarDirty) {
      await writeGeneratedSidecar(
        registry.workspaceRoot,
        `${entry.componentId}.scenario.json`,
        sidecar,
      );
    }

    // -- Assess readiness for each scenario --
    this.setComponentState(entry.componentId, {
      phase: "capturing",
      message: "Assessing readiness",
      captureProgress: { done: 0, total: sidecar.scenarios.length },
    });

    let sidecarMtime = 0;
    try {
      const { stat } = await import("node:fs/promises");
      const sidecarStat = await stat(sidecarPath);
      sidecarMtime = sidecarStat.mtimeMs;
    } catch {
      // stat failed — skip cache
    }

    const previewStates: PreviewStateEntry[] = [];
    let hasBlocker = false;

    for (let i = 0; i < sidecar.scenarios.length; i++) {
      const scenario = sidecar.scenarios[i];
      const schemaCacheKey = `${sidecarPath}::${scenario.scenarioName}`;
      const cachedSchema = getSchemaCacheEntry(schemaCacheKey, sidecarMtime);

      if (cachedSchema) {
        const renderSchema = cachedSchema.renderSchema as Record<string, unknown>;
        previewStates.push({
          scenarioName: scenario.scenarioName,
          description: scenario.description,
          sidecarPath,
          schemaPath: cachedSchema.schemaPath,
          warnings:
            ((renderSchema.meta as Record<string, unknown>)?.warnings as unknown[] | undefined)
              ?.length ?? 0,
          schemaStatus: "ready",
          ...assessPreviewState(sidecar, scenario.scenarioName, componentSource, entry.propSchema),
          ...inferDataSourceAndConfidence(scenario),
          variantLabel: scenario.variantLabel,
          variantGroup: scenario.variantGroup,
          interactionState: scenario.interactionState,
          linkedBaseVariant: scenario.linkedBaseVariant,
          breakpoint: scenario.breakpoint,
          variantSource: scenario.variantSource,
        });
      } else {
        const stateResult = assessPreviewState(sidecar, scenario.scenarioName, componentSource, entry.propSchema);
        if (stateResult.previewStatus === "blocked") {
          hasBlocker = true;
        }
        previewStates.push({
          scenarioName: scenario.scenarioName,
          description: scenario.description,
          sidecarPath,
          warnings: 0,
          schemaStatus: "pending",
          ...stateResult,
          ...inferDataSourceAndConfidence(scenario),
          variantLabel: scenario.variantLabel,
          variantGroup: scenario.variantGroup,
          interactionState: scenario.interactionState,
          linkedBaseVariant: scenario.linkedBaseVariant,
          breakpoint: scenario.breakpoint,
          variantSource: scenario.variantSource,
        });
      }

      // Update capture progress
      this.setComponentState(entry.componentId, {
        phase: "capturing",
        message: `Assessed scenario ${i + 1}/${sidecar.scenarios.length}`,
        captureProgress: { done: i + 1, total: sidecar.scenarios.length },
      });
    }

    // Add to module map
    const moduleInfo = inferModuleInfo(sidecar.filePath);
    const mod = modulesById.get(moduleInfo.moduleId) ?? {
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      sourceRoot: moduleInfo.sourceRoot,
      components: [],
    };

    mod.components.push({
      componentId: sidecar.componentId,
      filePath: sidecar.filePath,
      sidecarPath,
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      warnings: entry.warnings,
      componentKind: classifyRegistryEntry(entry, componentSource),
      previewStates,
    });
    modulesById.set(moduleInfo.moduleId, mod);

    // Determine final phase based on assessment
    const allReady = previewStates.every(
      (ps) => ps.previewStatus === "ready" && ps.schemaStatus !== "schema-error",
    );

    if (hasBlocker) {
      this.setComponentState(entry.componentId, {
        phase: "partial",
        message: "Some scenarios are blocked",
      });
    } else if (allReady) {
      this.setComponentState(entry.componentId, {
        phase: "ready",
        message: "All scenarios assessed",
      });
    } else {
      this.setComponentState(entry.componentId, {
        phase: "partial",
        message: "Schemas pending lazy generation",
      });
    }
  }

  // -- Storybook enrichment -------------------------------------------------

  private async enrichWithStorybook(
    registry: ComponentRegistryFile,
    modulesById: Map<string, UIModuleEntry>,
  ): Promise<void> {
    const storybookMap = await scanStorybookStories(registry.workspaceRoot);

    for (const mod of modulesById.values()) {
      for (const comp of mod.components) {
        const storyData = storybookMap.get(comp.componentId);
        if (!storyData) continue;

        comp.hasStories = true;

        if (comp.sidecarPath) {
          try {
            const existingSidecar = await loadJsonFile<ComponentScenarioFile>(comp.sidecarPath);
            const enriched = mapStoriesToSidecar(
              storyData.meta,
              storyData.stories,
              existingSidecar,
            );
            await writeGeneratedSidecar(
              registry.workspaceRoot,
              `${comp.componentId}.scenario.json`,
              enriched,
            );

            for (const story of storyData.stories) {
              const kebabName = story.storyName
                .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
                .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
                .toLowerCase();
              const alreadyPresent = comp.previewStates.some(
                (ps) => ps.scenarioName === kebabName,
              );
              if (!alreadyPresent) {
                comp.previewStates.push({
                  scenarioName: kebabName,
                  description: `Storybook story: ${story.storyName}`,
                  sidecarPath: comp.sidecarPath,
                  warnings: 0,
                  schemaStatus: "ready",
                  previewStatus: "ready",
                  dataSource: "storybook",
                  dataConfidence: "explicit",
                  variantSource: "storybook",
                });
              } else {
                const existing = comp.previewStates.find(
                  (ps) => ps.scenarioName === kebabName,
                );
                if (existing) {
                  existing.dataSource = "storybook";
                }
              }
            }
          } catch {
            // Sidecar enrichment failed — skip
          }
        }
      }
    }
  }

  // -- Event helpers --------------------------------------------------------

  private setComponentState(componentId: string, state: ComponentProcessingState) {
    this.componentStates.set(componentId, state);
    this.fireDebouncedEvent({
      type: "component-update",
      componentId,
      state,
      summary: this.getSummary(),
    });
  }

  private firePhaseChange(phase: "idle" | "scanning" | "processing" | "ready") {
    this.fireImmediate({
      type: "phase-change",
      globalPhase: phase,
      summary: this.getSummary(),
    });
  }

  /** Fire an event immediately, bypassing debounce. Used for phase changes and completion. */
  private fireImmediate(event: PipelineProgressEvent) {
    // Flush any pending debounced event first
    if (this._pendingFire !== undefined) {
      clearTimeout(this._pendingFire);
      this._pendingFire = undefined;
      this._pendingEvent = undefined;
    }
    this._lastFireTime = Date.now();
    this._onProgress.fire(event);
  }

  /** Fire a component-update event with debouncing (max once per DEBOUNCE_MS). */
  private fireDebouncedEvent(event: PipelineProgressEvent) {
    const now = Date.now();
    const elapsed = now - this._lastFireTime;

    if (elapsed >= DEBOUNCE_MS) {
      this._lastFireTime = now;
      this._onProgress.fire(event);
      return;
    }

    // Store the latest event and schedule a deferred fire
    this._pendingEvent = event;
    if (this._pendingFire === undefined) {
      this._pendingFire = setTimeout(() => {
        this._pendingFire = undefined;
        if (this._pendingEvent) {
          this._lastFireTime = Date.now();
          this._onProgress.fire(this._pendingEvent);
          this._pendingEvent = undefined;
        }
      }, DEBOUNCE_MS - elapsed);
    }
  }

  // -- Utilities ------------------------------------------------------------

  private buildEmptyRegistry(workspaceRoot: string): PreviewRegistryFile {
    return {
      generatedAt: new Date().toISOString(),
      workspaceRoot,
      modules: [],
    };
  }
}
