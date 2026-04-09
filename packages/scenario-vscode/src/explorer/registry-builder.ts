import { stat } from "node:fs/promises";
import { sourceCache } from "../source-cache.js";
import path from "node:path";
import type { ComponentScenario, ComponentScenarioFile, PropSchema } from "scenario-core";
import type {
  DataConfidence,
  DataSource,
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
  invalidateParseCache,
  writeGeneratedSidecar,
  writePreviewRegistryArtifact,
  writeRegistryArtifact,
  writeSuggestionsArtifact,
} from "../scanner.js";
import { detectRuntime } from "../adapters/runtime/index.js";
import type { RuntimeAdapter } from "../adapters/runtime/types.js";
import { markStart, markEnd } from "../perf.js";
import { scanStorybookStories, mapStoriesToSidecar } from "../storybook/index.js";
import { classifyRegistryEntry, isProviderOrWrapper } from "./classification.js";
import {
  fileExists,
  schemaFileName,
  getSchemaCacheEntry,
  setSchemaCacheEntry,
  clearDirty,
  getDirtyComponentsSet,
  warmRecentSchemas,
  cleanStaleArtifacts,
} from "./schema-status.js";

/** Detected runtime adapter, set during workspace initialization */
let detectedRuntimeAdapter: RuntimeAdapter | undefined;

export function getDetectedRuntime(): RuntimeAdapter | undefined {
  return detectedRuntimeAdapter;
}

// ---------------------------------------------------------------------------
// Helpers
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
      previewMessage: assessment.reasons.map((reason) => `[${reason.category}] ${reason.message}`).join("\n"),
    };
  }

  return {
    previewStatus: "ready",
    previewMessage: assessment.status === "ready-with-stubs"
      ? `Preview will mount with stubs for: ${assessment.stubbedProps.join(", ")}`
      : undefined,
  };
}

export function startCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^\w|\s\w)/g, (match) => match.toUpperCase());
}

export function inferModuleInfo(filePath: string): {
  moduleId: string;
  moduleLabel: string;
  sourceRoot: string;
} {
  const normalized = filePath.replace(/\\/g, "/");
  const moduleMatch = normalized.match(/(?:^|\/)src\/modules\/([^/]+)/);
  if (moduleMatch?.[1]) {
    return {
      moduleId: moduleMatch[1],
      moduleLabel: startCase(moduleMatch[1]),
      sourceRoot: `src/modules/${moduleMatch[1]}`,
    };
  }

  const segments = normalized.split("/");
  const srcIndex = segments.lastIndexOf("src");
  const parentSegment = srcIndex >= 0 && segments[srcIndex + 1]
    ? segments[srcIndex + 1]
    : path.dirname(normalized).split("/").pop() || "workspace";

  return {
    moduleId: parentSegment,
    moduleLabel: startCase(parentSegment),
    sourceRoot: srcIndex >= 0 && segments[srcIndex + 1]
      ? `src/${segments[srcIndex + 1]}`
      : path.dirname(normalized),
  };
}

export function inferDataSourceAndConfidence(
  scenario: ComponentScenario,
): { dataSource: DataSource; dataConfidence: DataConfidence } {
  const mergedProps = { ...scenario.conditions, ...scenario.props };
  const hasExplicitProps = Object.keys(mergedProps).length > 0;
  const hasMockData = Object.keys(scenario.mockData ?? {}).length > 0;

  // If scenario has explicit props set, it's defined/explicit
  if (hasExplicitProps && scenario.status !== "draft") {
    return { dataSource: "defined", dataConfidence: "explicit" };
  }

  // If it has mockData but no real props, it's captured or inferred
  if (hasMockData && !hasExplicitProps) {
    return { dataSource: "captured", dataConfidence: "captured" };
  }

  // Draft scenarios with props are inferred
  if (hasExplicitProps && scenario.status === "draft") {
    return { dataSource: "inferred", dataConfidence: "inferred" };
  }

  // No data at all — stubbed
  return { dataSource: "inferred", dataConfidence: "stubbed" };
}

// ---------------------------------------------------------------------------
// Incremental refresh
// ---------------------------------------------------------------------------

/**
 * Perform an incremental refresh, re-scanning only changed files and
 * merging into the existing registry rather than rebuilding from scratch.
 *
 * Falls back to a full rebuild if the existing registry is empty.
 */
export async function incrementalRefresh(
  changedFiles: string[],
  existingRegistry: PreviewRegistryFile,
): Promise<PreviewRegistryFile> {
  if (existingRegistry.modules.length === 0 || changedFiles.length === 0) {
    return buildWorkspaceArtifacts();
  }

  // Invalidate parse caches for changed files
  for (const filePath of changedFiles) {
    invalidateParseCache(filePath);
  }

  // Do a full scan but only regenerate sidecars/schemas for dirty components.
  // This gives us the correct registry while avoiding redundant schema work.
  const registry = await scanWorkspaceComponents();
  await writeRegistryArtifact(registry);
  await writeSuggestionsArtifact(generateScenarioSuggestions(registry));

  // Build the module map from the existing registry, then overlay dirty components
  const modulesById = new Map<string, UIModuleEntry>();
  const dirtyComponents = getDirtyComponentsSet();

  // Seed from existing registry
  for (const mod of existingRegistry.modules) {
    const cloned: UIModuleEntry = {
      ...mod,
      components: mod.components.map((c) => ({ ...c })),
    };
    modulesById.set(cloned.moduleId, cloned);
  }

  // For dirty components, regenerate their entries
  for (const entry of registry.components) {
    if (!dirtyComponents.has(entry.componentId)) continue;

    const componentKind = classifyRegistryEntry(entry);
    const isInfrastructure = componentKind !== "visual-component" && componentKind !== "layout-shell";
    if (isInfrastructure || isProviderOrWrapper(entry)) continue;

    const sidecarPath = path.join(
      registry.workspaceRoot,
      ".scenario",
      "sidecars",
      `${entry.componentId}.scenario.json`,
    );

    if (!(await fileExists(sidecarPath))) continue;

    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    const componentPath = path.join(registry.workspaceRoot, sidecar.filePath);
    const componentSource = await sourceCache.getSource(componentPath).catch(() => "");

    const previewStates: PreviewStateEntry[] = [];
    for (const scenario of sidecar.scenarios) {
      previewStates.push({
        scenarioName: scenario.scenarioName,
        description: scenario.description,
        sidecarPath,
        warnings: 0,
        schemaStatus: "pending",
        ...assessPreviewState(sidecar, scenario.scenarioName, componentSource, entry.propSchema),
        ...inferDataSourceAndConfidence(scenario),
        variantLabel: scenario.variantLabel,
        variantGroup: scenario.variantGroup,
        interactionState: scenario.interactionState,
        linkedBaseVariant: scenario.linkedBaseVariant,
        breakpoint: scenario.breakpoint,
        variantSource: scenario.variantSource,
      });
    }

    const moduleInfo = inferModuleInfo(sidecar.filePath);
    const module = modulesById.get(moduleInfo.moduleId) ?? {
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      sourceRoot: moduleInfo.sourceRoot,
      components: [],
    };

    // Replace or add the component in the module
    const existingIdx = module.components.findIndex((c) => c.componentId === entry.componentId);
    const newComp: PreviewComponentEntry = {
      componentId: sidecar.componentId,
      filePath: sidecar.filePath,
      sidecarPath,
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      warnings: entry.warnings,
      componentKind: classifyRegistryEntry(entry, componentSource),
      previewStates,
    };

    if (existingIdx >= 0) {
      module.components[existingIdx] = newComp;
    } else {
      module.components.push(newComp);
    }
    modulesById.set(moduleInfo.moduleId, module);

    // Clear the dirty flag
    clearDirty(entry.componentId);
  }

  const previewRegistry: PreviewRegistryFile = {
    generatedAt: new Date().toISOString(),
    workspaceRoot: existingRegistry.workspaceRoot,
    modules: Array.from(modulesById.values())
      .map((module) => ({
        ...module,
        components: module.components.sort((left, right) =>
          left.componentId.localeCompare(right.componentId),
        ),
      }))
      .sort((left, right) => left.moduleLabel.localeCompare(right.moduleLabel)),
  };

  await writePreviewRegistryArtifact(previewRegistry);
  return previewRegistry;
}

// ---------------------------------------------------------------------------
// buildWorkspaceArtifacts — now uses lazy schema generation
// ---------------------------------------------------------------------------

export async function buildWorkspaceArtifacts(): Promise<PreviewRegistryFile> {
  markStart("buildWorkspaceArtifacts");
  markStart("buildWorkspaceArtifacts.scan");
  const registry = await scanWorkspaceComponents();
  const scanTiming = markEnd("buildWorkspaceArtifacts.scan");
  await writeRegistryArtifact(registry);
  await writeSuggestionsArtifact(generateScenarioSuggestions(registry));
  markStart("buildWorkspaceArtifacts.schemas");

  // Detect runtime adapter for preview commands
  try {
    detectedRuntimeAdapter = await detectRuntime(registry.workspaceRoot);
  } catch {
    detectedRuntimeAdapter = undefined;
  }

  const modulesById = new Map<string, UIModuleEntry>();

  for (const entry of registry.components) {
    const componentKind = classifyRegistryEntry(entry);
    const isInfrastructure = componentKind !== "visual-component" && componentKind !== "layout-shell";

    // Infrastructure components (providers, wrappers, etc.) are added to the
    // registry with their kind label but without sidecar/schema generation.
    if (isInfrastructure || isProviderOrWrapper(entry)) {
      const moduleInfo = inferModuleInfo(entry.filePath);
      const module = modulesById.get(moduleInfo.moduleId) ?? {
        moduleId: moduleInfo.moduleId,
        moduleLabel: moduleInfo.moduleLabel,
        sourceRoot: moduleInfo.sourceRoot,
        components: [],
      };
      module.components.push({
        componentId: entry.componentId,
        filePath: entry.filePath,
        sidecarPath: "",
        moduleId: moduleInfo.moduleId,
        moduleLabel: moduleInfo.moduleLabel,
        warnings: entry.warnings,
        componentKind,
        previewStates: [],
      });
      modulesById.set(moduleInfo.moduleId, module);
      continue;
    }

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

    let sidecarDirty = false;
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
        const inferred = componentSource ? inferPropValueFromSource(componentSource, propName, field) : undefined;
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

    // Resolve sidecar mtime for schema cache validation
    let sidecarMtime = 0;
    try {
      const sidecarStat = await stat(sidecarPath);
      sidecarMtime = sidecarStat.mtimeMs;
    } catch {
      // If stat fails, skip cache
    }

    const previewStates: PreviewStateEntry[] = [];

    for (const scenario of sidecar.scenarios) {
      const schemaCacheKey = `${sidecarPath}::${scenario.scenarioName}`;

      // Try schema cache first — if cached, mark as ready
      const cachedSchema = getSchemaCacheEntry(schemaCacheKey, sidecarMtime);

      if (cachedSchema) {
        const renderSchema = cachedSchema.renderSchema as Record<string, unknown>;
        previewStates.push({
          scenarioName: scenario.scenarioName,
          description: scenario.description,
          sidecarPath,
          schemaPath: cachedSchema.schemaPath,
          warnings: ((renderSchema.meta as Record<string, unknown>)?.warnings as unknown[] | undefined)?.length ?? 0,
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
        continue;
      }

      // Lazy: mark as pending instead of generating synchronously
      previewStates.push({
        scenarioName: scenario.scenarioName,
        description: scenario.description,
        sidecarPath,
        warnings: 0,
        schemaStatus: "pending",
        ...assessPreviewState(sidecar, scenario.scenarioName, componentSource, entry.propSchema),
        ...inferDataSourceAndConfidence(scenario),
        variantLabel: scenario.variantLabel,
        variantGroup: scenario.variantGroup,
        interactionState: scenario.interactionState,
        linkedBaseVariant: scenario.linkedBaseVariant,
        breakpoint: scenario.breakpoint,
        variantSource: scenario.variantSource,
      });
    }

    const moduleInfo = inferModuleInfo(sidecar.filePath);
    const module = modulesById.get(moduleInfo.moduleId) ?? {
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      sourceRoot: moduleInfo.sourceRoot,
      components: [],
    };

    module.components.push({
      componentId: sidecar.componentId,
      filePath: sidecar.filePath,
      sidecarPath,
      moduleId: moduleInfo.moduleId,
      moduleLabel: moduleInfo.moduleLabel,
      warnings: entry.warnings,
      componentKind: classifyRegistryEntry(entry, componentSource),
      previewStates,
    });
    modulesById.set(moduleInfo.moduleId, module);
  }

  // ── Storybook enrichment pass ──
  try {
    const storybookMap = await scanStorybookStories(registry.workspaceRoot);
    for (const modules of modulesById.values()) {
      for (const comp of modules.components) {
        const storyData = storybookMap.get(comp.componentId);
        if (!storyData) continue;

        comp.hasStories = true;

        // Enrich sidecar with story data if the component has a sidecar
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

            // Add story-derived scenarios to previewStates (with storybook dataSource)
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
                // Update existing entry to mark as storybook source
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
  } catch {
    // Storybook scan failed entirely — continue without enrichment
  }

  const previewRegistry: PreviewRegistryFile = {
    generatedAt: new Date().toISOString(),
    workspaceRoot: registry.workspaceRoot,
    modules: Array.from(modulesById.values())
      .map((module) => ({
        ...module,
        components: module.components.sort((left, right) =>
          left.componentId.localeCompare(right.componentId),
        ),
      }))
      .sort((left, right) => left.moduleLabel.localeCompare(right.moduleLabel)),
  };

  await writePreviewRegistryArtifact(previewRegistry);

  // Clean stale artifacts in the background
  cleanStaleArtifacts(registry.workspaceRoot, registry).catch(() => {
    // Ignore cleanup failures
  });

  // Warm recently viewed schemas in the background
  warmRecentSchemas(registry.workspaceRoot).catch(() => {
    // Ignore warming failures
  });

  const schemasTiming = markEnd("buildWorkspaceArtifacts.schemas");
  const totalTiming = markEnd("buildWorkspaceArtifacts");
  if (totalTiming) {
    const parts: string[] = [];
    if (scanTiming) parts.push(`scan: ${scanTiming.durationMs}ms`);
    if (schemasTiming) parts.push(`schemas: ${schemasTiming.durationMs}ms`);
    const detail = parts.length > 0 ? ` (${parts.join(", ")})` : "";
    console.log(`[scenario-perf] ${totalTiming.label}: ${totalTiming.durationMs}ms${detail}`);
  }

  return previewRegistry;
}
