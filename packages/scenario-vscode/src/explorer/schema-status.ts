import { access, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type { ComponentScenarioFile } from "scenario-core";
import type { ComponentRegistryFile } from "../types.js";
import { generateRenderSchemaFromSidecar } from "../render-schema.js";
import { loadJsonFile, writeRenderSchemaArtifact } from "../scanner.js";
import { FileCache } from "../cache.js";

// ---------------------------------------------------------------------------
// Schema generation cache: keyed by "sidecarPath::scenarioName", validated by
// sidecar mtime so stale entries are automatically skipped.
// ---------------------------------------------------------------------------
const schemaCache = new FileCache<{ renderSchema: object; schemaPath: string }>();

// ---------------------------------------------------------------------------
// Component-level dirty tracking
// ---------------------------------------------------------------------------
const dirtyComponents = new Set<string>();

/** Mark a component as dirty so its schemas will be regenerated on next access. */
export function markComponentDirty(componentId: string): void {
  dirtyComponents.add(componentId);
}

/** Check whether a component is dirty. */
export function isDirty(componentId: string): boolean {
  return dirtyComponents.has(componentId);
}

/** Clear the dirty flag for a component after regeneration. */
export function clearDirty(componentId: string): void {
  dirtyComponents.delete(componentId);
}

/** Returns the full set of dirty component IDs (for testing). */
export function getDirtyComponents(): ReadonlySet<string> {
  return dirtyComponents;
}

/**
 * Provides direct read access to the dirty components set.
 * Used by registry-builder for incremental refresh.
 */
export function getDirtyComponentsSet(): Set<string> {
  return dirtyComponents;
}

// ---------------------------------------------------------------------------
// Schema cache helpers
// ---------------------------------------------------------------------------

/** Invalidate all schema cache entries for a given sidecar path. */
export function invalidateSchemaCache(sidecarPath: string): void {
  schemaCache.invalidate(sidecarPath);
}

/**
 * Look up a cached schema entry.
 * Returns undefined if not cached or stale.
 */
export function getSchemaCacheEntry(
  cacheKey: string,
  sidecarMtime: number,
): { renderSchema: object; schemaPath: string } | undefined {
  return sidecarMtime > 0 ? schemaCache.get(cacheKey, sidecarMtime) : undefined;
}

/**
 * Store a schema entry in the cache.
 */
export function setSchemaCacheEntry(
  cacheKey: string,
  sidecarMtime: number,
  value: { renderSchema: object; schemaPath: string },
): void {
  if (sidecarMtime > 0) {
    schemaCache.set(cacheKey, sidecarMtime, value);
  }
}

// ---------------------------------------------------------------------------
// Recently viewed components — used for background warm generation
// ---------------------------------------------------------------------------
const recentlyViewed = new Set<string>();

/**
 * Record that a component was recently viewed (e.g. when opening a canvas).
 * Background warming will prioritise these sidecar paths.
 */
export function markComponentViewed(sidecarPath: string): void {
  recentlyViewed.add(sidecarPath);
}

/** Returns the set of recently viewed sidecar paths (for testing). */
export function getRecentlyViewed(): ReadonlySet<string> {
  return recentlyViewed;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function schemaFileName(componentId: string, scenarioName: string): string {
  return `${componentId}.${scenarioName}.render-schema.json`;
}

// ---------------------------------------------------------------------------
// Lazy schema generation — schemas start as "pending" and are generated
// on-demand via ensureSchemaGenerated
// ---------------------------------------------------------------------------

/**
 * Ensure a render schema exists for a given sidecar + scenario combination.
 * Returns the schema path and any warnings, or null on failure.
 *
 * 1. Checks the schema cache first
 * 2. If not cached, generates the schema, writes the artifact, and caches it
 * 3. Returns the schema path
 */
export async function ensureSchemaGenerated(
  workspaceRoot: string,
  sidecarPath: string,
  scenarioName: string,
): Promise<{ schemaPath: string; warnings: string[] } | null> {
  // Resolve sidecar mtime for cache validation
  let sidecarMtime = 0;
  try {
    const sidecarStat = await stat(sidecarPath);
    sidecarMtime = sidecarStat.mtimeMs;
  } catch {
    // If stat fails, skip cache
  }

  const cacheKey = `${sidecarPath}::${scenarioName}`;

  // Check cache first
  const cached = getSchemaCacheEntry(cacheKey, sidecarMtime);
  if (cached) {
    const renderSchema = cached.renderSchema as Record<string, unknown>;
    const meta = renderSchema.meta as Record<string, unknown> | undefined;
    const cachedPropHash = meta?.propSchemaHash as string | undefined;

    // If the sidecar's propSchemaHash has changed since this schema was generated,
    // the cache entry is stale — fall through to regeneration
    if (cachedPropHash) {
      const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
      if (sidecar.propSchemaHash && cachedPropHash !== sidecar.propSchemaHash) {
        // Stale — fall through to regeneration below
      } else {
        const warnings = ((meta?.warnings) as string[] | undefined) ?? [];
        return { schemaPath: cached.schemaPath, warnings };
      }
    } else {
      // No hash to compare — trust the cache
      const warnings = ((meta?.warnings) as string[] | undefined) ?? [];
      return { schemaPath: cached.schemaPath, warnings };
    }
  }

  // Generate fresh
  try {
    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    const renderSchema = await generateRenderSchemaFromSidecar({
      workspaceRoot,
      sidecarPath,
      scenarioName,
    });
    const schemaPath = await writeRenderSchemaArtifact(
      workspaceRoot,
      schemaFileName(sidecar.componentId, scenarioName),
      renderSchema,
    );

    // Cache the result
    setSchemaCacheEntry(cacheKey, sidecarMtime, { renderSchema, schemaPath });

    // Clear dirty flag for this component
    clearDirty(sidecar.componentId);

    const warnings = renderSchema.meta?.warnings ?? [];
    return { schemaPath, warnings };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Background warm generation
// ---------------------------------------------------------------------------

/**
 * Pre-generate schemas for recently viewed components in the background.
 * Processes one scenario at a time to avoid blocking.
 */
export async function warmRecentSchemas(workspaceRoot: string): Promise<void> {
  for (const sidecarPath of recentlyViewed) {
    try {
      if (!(await fileExists(sidecarPath))) continue;
      const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
      for (const scenario of sidecar.scenarios) {
        await ensureSchemaGenerated(workspaceRoot, sidecarPath, scenario.scenarioName);
      }
    } catch {
      // Skip failures silently during background warming
    }
  }
}

// ---------------------------------------------------------------------------
// Stale artifact cleanup
// ---------------------------------------------------------------------------

/**
 * Remove render schema files in `.scenario/render-schema/` that no longer
 * correspond to any component/scenario in the current registry.
 *
 * Returns the number of deleted files.
 */
export async function cleanStaleArtifacts(
  workspaceRoot: string,
  registry: ComponentRegistryFile,
): Promise<number> {
  const renderSchemaDir = path.join(workspaceRoot, ".scenario", "render-schema");
  let files: string[];
  try {
    files = await readdir(renderSchemaDir);
  } catch {
    return 0; // Directory doesn't exist yet
  }

  // Build set of valid schema file names from the registry
  const validNames = new Set<string>();
  for (const entry of registry.components) {
    const sidecarPath = path.join(
      workspaceRoot,
      ".scenario",
      "sidecars",
      `${entry.componentId}.scenario.json`,
    );
    try {
      const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
      for (const scenario of sidecar.scenarios) {
        validNames.add(schemaFileName(sidecar.componentId, scenario.scenarioName));
      }
    } catch {
      // Sidecar doesn't exist — no valid schemas for this component
    }
  }

  let deletedCount = 0;
  for (const file of files) {
    if (!file.endsWith(".render-schema.json")) continue;
    if (!validNames.has(file)) {
      try {
        await unlink(path.join(renderSchemaDir, file));
        deletedCount++;
      } catch {
        // Ignore delete failures
      }
    }
  }

  return deletedCount;
}
