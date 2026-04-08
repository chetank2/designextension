import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { sourceCache } from "./source-cache.js";
import * as vscode from "vscode";
import type {
  ComponentRegistryEntry,
  ComponentRegistryFile,
  PreviewRegistryFile,
  RenderSchemaEditsFile,
  RuntimeCaptureArtifact,
  RuntimeCaptureErrorArtifact,
  ScenarioSuggestionsFile,
} from "./types.js";
import { parseComponentFile, createProjectTypeChecker } from "./parser.js";
import type { ProjectTypeChecker } from "./parser.js";
import { getFrameworkAdapter } from "./adapters/framework/index.js";
import type { DiscoveredComponent } from "./adapters/framework/types.js";
import { FileCache } from "./cache.js";
import { markStart, markEnd } from "./perf.js";

/** Cache for parsed component entries keyed by absolute file path + mtime. */
const parseCache = new FileCache<ComponentRegistryEntry[]>();

/** Invalidate the parse cache for a specific file. */
export function invalidateParseCache(filePath: string): void {
  parseCache.invalidate(filePath);
  sourceCache.invalidate(filePath);
}

/** Clear the entire parse cache. */
export function clearParseCache(): void {
  parseCache.clear();
  sourceCache.invalidateAll();
}

const SCENARIO_DIR = ".scenario";
const SIDECARS_DIR = "sidecars";
const RENDER_SCHEMA_DIR = "render-schema";
const RENDER_EDITS_DIR = "render-edits";
const IMPLEMENTATION_BRIEFS_DIR = "implementation-briefs";
const PATCH_INTENT_DIR = "patch-intents";
const WRITEBACK_BRIEFS_DIR = "writeback-briefs";
const RUNTIME_CAPTURE_DIR = "runtime-capture";
const REGISTRY_FILE = "component-registry.json";
const SUGGESTIONS_FILE = "scenario-suggestions.json";
const PREVIEW_REGISTRY_FILE = "module-preview-registry.json";

export async function getWorkspaceRoot(): Promise<string> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error("Open a workspace folder before running Scenario commands.");
  }

  return folder.uri.fsPath;
}

export async function scanWorkspaceComponents(): Promise<ComponentRegistryFile> {
  markStart("scanWorkspaceComponents");
  const workspaceRoot = await getWorkspaceRoot();
  const patterns = ["**/*.tsx", "**/*.ts", "**/*.jsx", "**/*.js"];
  const excludes = "**/{node_modules,dist,build,.next,.turbo,.git,.scenario}/**";
  const uris = (
    await Promise.all(patterns.map((pattern) => vscode.workspace.findFiles(pattern, excludes)))
  ).flat();

  // Create TypeScript program once for the entire scan (type-checker-based resolution)
  let typeChecker: ProjectTypeChecker | undefined;
  try {
    typeChecker = createProjectTypeChecker(workspaceRoot);
  } catch {
    // Fall back to AST-only parsing
  }

  let cacheHits = 0;
  let cacheMisses = 0;
  const components: ComponentRegistryEntry[] = [];

  // Collect file contents for framework adapter discovery
  const fileContents: Array<{ filePath: string; sourceText: string; absolutePath: string }> = [];

  for (const uri of uris) {
    const absolutePath = uri.fsPath;
    const relativePath = path.relative(workspaceRoot, absolutePath);

    // Check file mtime for cache hit
    let fileMtime = 0;
    try {
      const fileStat = await stat(absolutePath);
      fileMtime = fileStat.mtimeMs;
    } catch {
      // If stat fails, skip cache and parse fresh
    }

    const cached = fileMtime > 0 ? parseCache.get(absolutePath, fileMtime) : undefined;

    let sourceText: string;
    try {
      sourceText = await sourceCache.getSource(absolutePath);
    } catch {
      continue; // File read failed — skip
    }
    fileContents.push({ filePath: relativePath, sourceText, absolutePath });

    let parsed: ComponentRegistryEntry[];
    if (cached) {
      parsed = cached;
      cacheHits++;
    } else {
      parsed = parseComponentFile(absolutePath, sourceText, typeChecker).map(
        (entry) => ({ ...entry, filePath: relativePath }),
      );
      if (fileMtime > 0) {
        parseCache.set(absolutePath, fileMtime, parsed);
      }
      cacheMisses++;
    }

    for (const entry of parsed) {
      if (entry.exportName[0] && entry.exportName[0] === entry.exportName[0].toUpperCase()) {
        components.push(entry);
      }
    }
  }

  // Augment components with framework adapter data (style signals, previewability hints)
  try {
    // Build a lookup of discovered adapter components keyed by filePath + exportName
    const adapterDiscovered = new Map<string, DiscoveredComponent>();

    // Try each file against the framework adapter
    for (const { filePath, sourceText } of fileContents) {
      try {
        const adapter = getFrameworkAdapter(filePath, sourceText);
        if (adapter) {
          const discovered = adapter.discoverComponents(workspaceRoot, [{ filePath, sourceText }]);
          for (const dc of discovered) {
            adapterDiscovered.set(`${dc.filePath}::${dc.exportName}`, dc);
          }
        }
      } catch {
        // Adapter failed for this file — skip silently
      }
    }

    // Merge adapter insights into existing component entries
    for (const entry of components) {
      const key = `${entry.filePath}::${entry.exportName}`;
      const discovered = adapterDiscovered.get(key);
      if (discovered) {
        // Augment warnings with style signal info when available
        const styleInfo = discovered.styleSignals.filter((s) => s !== "unknown");
        if (styleInfo.length > 0) {
          const styleNote = `[adapter] style signals: ${styleInfo.join(", ")}`;
          if (!entry.warnings.includes(styleNote)) {
            entry.warnings.push(styleNote);
          }
        }
        if (discovered.providerRisk) {
          const providerNote = "[adapter] provider risk detected";
          if (!entry.warnings.includes(providerNote)) {
            entry.warnings.push(providerNote);
          }
        }
      }
    }
  } catch {
    // Framework adapter augmentation failed entirely — fall back to existing data
  }

  components.sort((left, right) => left.componentId.localeCompare(right.componentId));

  const scanTiming = markEnd("scanWorkspaceComponents");
  if (scanTiming) {
    console.log(
      `[scenario-perf] ${scanTiming.label}: ${scanTiming.durationMs}ms (files: ${uris.length}, cache-hits: ${cacheHits}, cache-misses: ${cacheMisses})`,
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    workspaceRoot,
    components,
  };
}

/**
 * Targeted incremental scan: re-parse only the given changed files,
 * then merge results into the existing registry.
 *
 * - Changed files are re-read via sourceCache and re-parsed
 * - Deleted files (stat fails) have their components removed
 * - Unaffected components are preserved from existingRegistry
 * - New components discovered in changed files are added
 */
export async function scanChangedFiles(
  changedAbsolutePaths: string[],
  existingRegistry: ComponentRegistryFile,
): Promise<ComponentRegistryFile> {
  if (changedAbsolutePaths.length === 0) {
    return existingRegistry;
  }

  markStart("scanChangedFiles");
  const workspaceRoot = existingRegistry.workspaceRoot;

  // Normalize changed paths for comparison
  const changedRelative = new Set<string>();
  for (const abs of changedAbsolutePaths) {
    changedRelative.add(path.relative(workspaceRoot, abs));
  }

  // Create type checker for re-parsing
  let typeChecker: ProjectTypeChecker | undefined;
  try {
    typeChecker = createProjectTypeChecker(workspaceRoot);
  } catch {
    // Fall back to AST-only parsing
  }

  // Preserve components from unchanged files
  const preserved = existingRegistry.components.filter(
    (entry) => !changedRelative.has(entry.filePath),
  );

  // Re-parse changed files
  const freshComponents: ComponentRegistryEntry[] = [];
  for (const absolutePath of changedAbsolutePaths) {
    const relativePath = path.relative(workspaceRoot, absolutePath);

    // Check if file still exists
    let fileMtime: number;
    try {
      const fileStat = await stat(absolutePath);
      fileMtime = fileStat.mtimeMs;
    } catch {
      // File deleted — its components are already excluded from preserved
      sourceCache.invalidate(absolutePath);
      parseCache.invalidate(absolutePath);
      continue;
    }

    // Invalidate caches for this file so we get fresh data
    sourceCache.invalidate(absolutePath);
    parseCache.invalidate(absolutePath);

    let sourceText: string;
    try {
      sourceText = await sourceCache.getSource(absolutePath);
    } catch {
      continue;
    }

    const parsed = parseComponentFile(absolutePath, sourceText, typeChecker).map(
      (entry) => ({ ...entry, filePath: relativePath }),
    );

    for (const entry of parsed) {
      if (entry.exportName[0] && entry.exportName[0] === entry.exportName[0].toUpperCase()) {
        freshComponents.push(entry);
      }
    }
  }

  const components = [...preserved, ...freshComponents].sort(
    (left, right) => left.componentId.localeCompare(right.componentId),
  );

  const scanTiming = markEnd("scanChangedFiles");
  if (scanTiming) {
    console.log(
      `[scenario-perf] ${scanTiming.label}: ${scanTiming.durationMs}ms (changed: ${changedAbsolutePaths.length}, preserved: ${preserved.length}, fresh: ${freshComponents.length})`,
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    workspaceRoot,
    components,
  };
}

export async function writeScenarioArtifact(
  workspaceRoot: string,
  fileName: string,
  value: object,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeRegistryArtifact(
  registry: ComponentRegistryFile,
): Promise<string> {
  return writeScenarioArtifact(registry.workspaceRoot, REGISTRY_FILE, registry);
}

export async function writeSuggestionsArtifact(
  suggestions: ScenarioSuggestionsFile,
): Promise<string> {
  return writeScenarioArtifact(suggestions.workspaceRoot, SUGGESTIONS_FILE, suggestions);
}

export async function writePreviewRegistryArtifact(
  registry: PreviewRegistryFile,
): Promise<string> {
  return writeScenarioArtifact(registry.workspaceRoot, PREVIEW_REGISTRY_FILE, registry);
}

export async function writeGeneratedSidecar(
  workspaceRoot: string,
  fileName: string,
  value: object,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, SIDECARS_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeRenderEditsArtifact(
  workspaceRoot: string,
  fileName: string,
  value: RenderSchemaEditsFile,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, RENDER_EDITS_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeRenderSchemaArtifact(
  workspaceRoot: string,
  fileName: string,
  value: object,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, RENDER_SCHEMA_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeImplementationBriefArtifact(
  workspaceRoot: string,
  fileName: string,
  value: string,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, IMPLEMENTATION_BRIEFS_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, value, "utf8");
  return outputPath;
}

export async function writePatchIntentArtifact(
  workspaceRoot: string,
  fileName: string,
  value: object,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, PATCH_INTENT_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeWritebackBriefArtifact(
  workspaceRoot: string,
  fileName: string,
  value: string,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, WRITEBACK_BRIEFS_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, value, "utf8");
  return outputPath;
}

export async function writeRuntimeCaptureArtifact(
  workspaceRoot: string,
  fileName: string,
  value: RuntimeCaptureArtifact,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, RUNTIME_CAPTURE_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function writeRuntimeCaptureErrorArtifact(
  workspaceRoot: string,
  fileName: string,
  value: RuntimeCaptureErrorArtifact,
): Promise<string> {
  const outputDir = path.join(workspaceRoot, SCENARIO_DIR, RUNTIME_CAPTURE_DIR);
  await mkdir(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return outputPath;
}

export async function loadJsonFile<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}
