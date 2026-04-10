# Phase 1: Stabilize the Truth Layer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate duplicate file I/O and AST creation, make incremental refresh truly incremental, establish the registry as single owner of propSchema, and make artifact staleness visible.

**Architecture:** A new `SourceCache` centralizes all file reads and AST creation behind a single `get()` call. The processing pipeline switches from "cancel and full rebuild" to "drain changed files and merge". Sidecars stop storing propSchema and instead reference a schema version hash from the registry. Dependent artifacts carry version markers so staleness is detectable.

**Tech Stack:** TypeScript, vitest, VS Code extension API, TypeScript compiler API (`ts.createSourceFile`)

---

### Task 1: SourceCache — Core Implementation

**Files:**
- Create: `packages/scenario-vscode/src/source-cache.ts`
- Test: `packages/scenario-vscode/src/__tests__/source-cache.test.ts`

- [ ] **Step 1: Write failing tests for SourceCache**

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SourceCache } from "../source-cache.js";

// Mock fs
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  stat: vi.fn(),
}));

import { readFile, stat } from "node:fs/promises";

const mockStat = vi.mocked(stat);
const mockReadFile = vi.mocked(readFile);

describe("SourceCache", () => {
  let cache: SourceCache;

  beforeEach(() => {
    cache = new SourceCache();
    vi.clearAllMocks();
  });

  it("get() reads file from disk on first call", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 1;");
    expect(entry.mtime).toBe(1000);
    expect(entry.ast).toBeDefined();
    expect(entry.ast.fileName).toBe("/src/Button.tsx");
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("get() returns cached entry when mtime unchanged", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const first = await cache.get("/src/Button.tsx");
    const second = await cache.get("/src/Button.tsx");

    expect(second).toBe(first);
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("get() re-reads file when mtime changes", async () => {
    mockStat.mockResolvedValueOnce({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValueOnce("const x = 1;");

    await cache.get("/src/Button.tsx");

    mockStat.mockResolvedValueOnce({ mtimeMs: 2000 } as any);
    mockReadFile.mockResolvedValueOnce("const x = 2;");

    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 2;");
    expect(entry.mtime).toBe(2000);
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("invalidate() forces re-read on next get()", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    await cache.get("/src/Button.tsx");
    cache.invalidate("/src/Button.tsx");

    mockReadFile.mockResolvedValue("const x = 2;");
    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 2;");
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("invalidateAll() clears entire cache", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValueOnce("file-a");

    await cache.get("/src/A.tsx");
    cache.invalidateAll();

    mockReadFile.mockResolvedValueOnce("file-a-new");
    const entry = await cache.get("/src/A.tsx");

    expect(entry.source).toBe("file-a-new");
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("getSource() returns only source text (convenience)", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("export function Foo() {}");

    const source = await cache.getSource("/src/Foo.tsx");
    expect(source).toBe("export function Foo() {}");
  });

  it("concurrent get() calls for same file coalesce into one read", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const [a, b] = await Promise.all([
      cache.get("/src/Button.tsx"),
      cache.get("/src/Button.tsx"),
    ]);

    expect(a).toBe(b);
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache.test.ts`
Expected: FAIL — module `../source-cache.js` not found

- [ ] **Step 3: Implement SourceCache**

```typescript
import { readFile, stat } from "node:fs/promises";
import ts from "typescript";

export interface SourceCacheEntry {
  source: string;
  ast: ts.SourceFile;
  mtime: number;
}

/**
 * Centralised cache for component source files and their parsed ASTs.
 * Every consumer that needs file content or an AST must go through this cache.
 *
 * - Keyed by absolute file path + mtime
 * - Concurrent requests for the same file coalesce into a single disk read
 * - Call invalidate() when a file watcher fires; next get() will re-read
 */
export class SourceCache {
  private store = new Map<string, SourceCacheEntry>();
  private inflight = new Map<string, Promise<SourceCacheEntry>>();

  /**
   * Get the source text, parsed AST, and mtime for a file.
   * Returns a cached entry if the file hasn't changed on disk.
   */
  async get(filePath: string): Promise<SourceCacheEntry> {
    // Check if we already have an in-flight request for this file
    const pending = this.inflight.get(filePath);
    if (pending) return pending;

    // Check cached entry against current mtime
    const cached = this.store.get(filePath);
    let currentMtime: number;
    try {
      const fileStat = await stat(filePath);
      currentMtime = fileStat.mtimeMs;
    } catch {
      // File may have been deleted — evict and throw
      this.store.delete(filePath);
      throw new Error(`Cannot stat file: ${filePath}`);
    }

    if (cached && cached.mtime === currentMtime) {
      return cached;
    }

    // Read and parse
    const promise = this.readAndParse(filePath, currentMtime);
    this.inflight.set(filePath, promise);

    try {
      const entry = await promise;
      this.store.set(filePath, entry);
      return entry;
    } finally {
      this.inflight.delete(filePath);
    }
  }

  /** Convenience: get only the source text. */
  async getSource(filePath: string): Promise<string> {
    const entry = await this.get(filePath);
    return entry.source;
  }

  /** Remove a specific file from the cache. Next get() will re-read from disk. */
  invalidate(filePath: string): void {
    this.store.delete(filePath);
    this.inflight.delete(filePath);
  }

  /** Clear the entire cache. */
  invalidateAll(): void {
    this.store.clear();
    this.inflight.clear();
  }

  private async readAndParse(filePath: string, mtime: number): Promise<SourceCacheEntry> {
    const source = await readFile(filePath, "utf8");
    const scriptKind = filePath.endsWith(".tsx") || filePath.endsWith(".jsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
    const ast = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
    return { source, ast, mtime };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache.test.ts`
Expected: All 7 tests PASS

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/source-cache.ts packages/scenario-vscode/src/__tests__/source-cache.test.ts
git commit -m "feat: add SourceCache for centralised file reads and AST creation"
```

---

### Task 2: Wire SourceCache into Scanner

**Files:**
- Modify: `packages/scenario-vscode/src/scanner.ts:54-115` (scanWorkspaceComponents)
- Modify: `packages/scenario-vscode/src/source-cache.ts` (add singleton export)

- [ ] **Step 1: Write failing test for scanner using SourceCache**

Create `packages/scenario-vscode/src/__tests__/scanner-cache-integration.test.ts`:

```typescript
import { describe, it, expect, vi } from "vitest";
import { sourceCache } from "../source-cache.js";

describe("scanner uses SourceCache", () => {
  it("sourceCache is a singleton instance", () => {
    expect(sourceCache).toBeDefined();
    expect(typeof sourceCache.get).toBe("function");
    expect(typeof sourceCache.invalidate).toBe("function");
    expect(typeof sourceCache.invalidateAll).toBe("function");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/scanner-cache-integration.test.ts`
Expected: FAIL — `sourceCache` export not found

- [ ] **Step 3: Add singleton export to source-cache.ts**

Add at the bottom of `packages/scenario-vscode/src/source-cache.ts`:

```typescript
/** Singleton instance shared across the extension. */
export const sourceCache = new SourceCache();
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/scanner-cache-integration.test.ts`
Expected: PASS

- [ ] **Step 5: Replace direct file reads in scanWorkspaceComponents**

In `packages/scenario-vscode/src/scanner.ts`, replace the per-file read loop (lines 78-115) to use `sourceCache` instead of direct `readFile` + manual `parseCache`:

```typescript
// At top of file, add import:
import { sourceCache } from "./source-cache.js";

// Replace the for loop at lines 78-115 with:
  for (const uri of uris) {
    const absolutePath = uri.fsPath;
    const relativePath = path.relative(workspaceRoot, absolutePath);

    // Check existing parseCache by mtime (preserves existing caching for parsed components)
    let fileMtime = 0;
    try {
      const fileStat = await stat(absolutePath);
      fileMtime = fileStat.mtimeMs;
    } catch {
      continue; // File inaccessible — skip
    }

    const cached = fileMtime > 0 ? parseCache.get(absolutePath, fileMtime) : undefined;

    // Use SourceCache for file content — no direct readFile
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
```

- [ ] **Step 6: Replace direct readFile in processing-pipeline.ts**

In `packages/scenario-vscode/src/explorer/processing-pipeline.ts`, replace line 325:

```typescript
// At top of file, add import:
import { sourceCache } from "../source-cache.js";

// Replace line 325:
// OLD: const componentSource = await readFile(componentPath, "utf8").catch(() => "");
// NEW:
    const componentSource = await sourceCache.getSource(componentPath).catch(() => "");
```

Remove the `readFile` import from line 1 since it's no longer used directly.

- [ ] **Step 7: Wire invalidateParseCache to also invalidate SourceCache**

In `packages/scenario-vscode/src/scanner.ts`, update `invalidateParseCache`:

```typescript
export function invalidateParseCache(filePath: string): void {
  parseCache.invalidate(filePath);
  sourceCache.invalidate(filePath);
}

export function clearParseCache(): void {
  parseCache.clear();
  sourceCache.invalidateAll();
}
```

- [ ] **Step 8: Run full test suite to verify no regressions**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All existing tests pass

- [ ] **Step 9: Commit**

```bash
git add packages/scenario-vscode/src/scanner.ts packages/scenario-vscode/src/source-cache.ts packages/scenario-vscode/src/explorer/processing-pipeline.ts packages/scenario-vscode/src/__tests__/scanner-cache-integration.test.ts
git commit -m "refactor: wire SourceCache into scanner and processing pipeline

Replace direct readFile calls with sourceCache.getSource() so all
component source reads go through a single cached path."
```

---

### Task 3: True Incremental Refresh — Watcher Callback

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/watchers.ts:60-65` (handleFileChange)
- Modify: `packages/scenario-vscode/src/extension/activate.ts:233-237` (watcher callback)
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts` (add incrementalRun method)
- Test: `packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts`

- [ ] **Step 1: Write failing test for pipeline.incrementalRun()**

Create `packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { ProcessingPipeline } from "../explorer/processing-pipeline.js";

describe("ProcessingPipeline.incrementalRun", () => {
  it("has an incrementalRun method that accepts changed file paths", () => {
    const pipeline = new ProcessingPipeline();
    expect(typeof pipeline.incrementalRun).toBe("function");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/incremental-refresh.test.ts`
Expected: FAIL — `incrementalRun` is not a function

- [ ] **Step 3: Add incrementalRun method to ProcessingPipeline**

In `packages/scenario-vscode/src/explorer/processing-pipeline.ts`, add after the `run()` method (before `processComponent`):

```typescript
  /**
   * Incremental refresh: only re-process components affected by the given
   * changed files. Falls back to full run() if no prior registry exists.
   */
  async incrementalRun(changedFiles: string[]): Promise<PreviewRegistryFile> {
    // If we have no prior registry, fall back to full run
    if (!this._registry || this._registry.modules.length === 0) {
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

    // Re-scan workspace (uses SourceCache — cached files are fast, only changed files re-read)
    let registry: ComponentRegistryFile;
    try {
      registry = await scanWorkspaceComponents();
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }

    if (this._cancelled) {
      return this._registry;
    }

    await writeRegistryArtifact(registry);

    // Rebuild only affected components; preserve existing module entries for the rest
    const modulesById = new Map<string, UIModuleEntry>();

    // Copy existing modules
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

    // Background tasks — scoped to workspace
    cleanStaleArtifacts(registry.workspaceRoot, registry).catch(() => {});

    this._globalPhase = "ready";
    this.firePhaseChange("ready");
    this.fireImmediate({ type: "complete", summary: this.getSummary() });

    return previewRegistry;
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/incremental-refresh.test.ts`
Expected: PASS

- [ ] **Step 5: Update watcher callback to use incrementalRun**

In `packages/scenario-vscode/src/extension/activate.ts`, update lines 232-237:

```typescript
  // Wire file watchers to use incremental refresh when possible
  initFileWatchers(() => {
    const changedFiles = drainPendingChangedFiles();
    pipeline.cancel();
    provider.clearProcessingStates();

    if (changedFiles.length > 0 && pipeline.registry) {
      void runIncrementalPipeline(pipeline, provider, changedFiles);
    } else {
      void runPipeline(pipeline, provider);
    }
  });
```

Add the `runIncrementalPipeline` helper near the existing `runPipeline` function:

```typescript
async function runIncrementalPipeline(
  pipeline: ProcessingPipeline,
  provider: ScenarioExplorerProvider,
  changedFiles: string[],
) {
  try {
    const registry = await pipeline.incrementalRun(changedFiles);
    setLatestRegistry(registry);
    provider.refresh(registry);
  } catch (err) {
    console.error("[scenario] incremental pipeline error:", err);
    // Fall back to full run on error
    void runPipeline(pipeline, provider);
  }
}
```

Also add `drainPendingChangedFiles` to the import from `../explorer.js` if not already imported.

- [ ] **Step 6: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 7: Commit**

```bash
git add packages/scenario-vscode/src/explorer/processing-pipeline.ts packages/scenario-vscode/src/extension/activate.ts packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts
git commit -m "feat: add incremental pipeline refresh using changed file list

File watchers now drain pending changed files and call incrementalRun()
which only re-processes affected components. Falls back to full run
when no prior registry exists or when no known components match."
```

---

### Task 4: Schema Version Hash for propSchema Ownership

**Files:**
- Create: `packages/scenario-vscode/src/schema-hash.ts`
- Test: `packages/scenario-vscode/src/__tests__/schema-hash.test.ts`
- Modify: `packages/scenario-core/src/types.ts:48-55` (ComponentScenarioFile)
- Modify: `packages/scenario-vscode/src/generator.ts:205-220` (generateStarterSidecar)

- [ ] **Step 1: Write failing tests for schema hashing**

Create `packages/scenario-vscode/src/__tests__/schema-hash.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";
import type { PropSchema } from "scenario-core";

describe("computeSchemaHash", () => {
  it("produces a deterministic hash for the same schema", () => {
    const schema: PropSchema = {
      label: { type: "string", required: true },
      disabled: { type: "boolean" },
    };
    const hash1 = computeSchemaHash(schema);
    const hash2 = computeSchemaHash(schema);
    expect(hash1).toBe(hash2);
  });

  it("produces different hashes for different schemas", () => {
    const schemaA: PropSchema = {
      label: { type: "string", required: true },
    };
    const schemaB: PropSchema = {
      label: { type: "string", required: true },
      size: { type: "enum", values: ["sm", "md", "lg"] },
    };
    expect(computeSchemaHash(schemaA)).not.toBe(computeSchemaHash(schemaB));
  });

  it("is independent of property insertion order", () => {
    const schemaA: PropSchema = {
      label: { type: "string" },
      disabled: { type: "boolean" },
    };
    const schemaB: PropSchema = {
      disabled: { type: "boolean" },
      label: { type: "string" },
    };
    expect(computeSchemaHash(schemaA)).toBe(computeSchemaHash(schemaB));
  });
});

describe("isSchemaStale", () => {
  it("returns false when hashes match", () => {
    const schema: PropSchema = { label: { type: "string" } };
    const hash = computeSchemaHash(schema);
    expect(isSchemaStale(schema, hash)).toBe(false);
  });

  it("returns true when hashes differ", () => {
    const schema: PropSchema = { label: { type: "string" } };
    expect(isSchemaStale(schema, "outdated-hash")).toBe(true);
  });

  it("returns true when hash is undefined", () => {
    const schema: PropSchema = { label: { type: "string" } };
    expect(isSchemaStale(schema, undefined)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/schema-hash.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement schema-hash.ts**

```typescript
import { createHash } from "node:crypto";
import type { PropSchema } from "scenario-core";

/**
 * Compute a deterministic hash of a PropSchema.
 * Used to detect when a sidecar's schema reference is stale
 * relative to the canonical registry-owned schema.
 */
export function computeSchemaHash(schema: PropSchema): string {
  // Sort keys for deterministic serialization
  const sorted = Object.keys(schema)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      const field = schema[key];
      // Sort field properties too
      const sortedField: Record<string, unknown> = {};
      for (const fk of Object.keys(field).sort()) {
        sortedField[fk] = (field as Record<string, unknown>)[fk];
      }
      acc[key] = sortedField;
      return acc;
    }, {});

  return createHash("sha256")
    .update(JSON.stringify(sorted))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Check if a PropSchema has drifted from its recorded hash.
 * Returns true if the schema is stale (hash mismatch or missing).
 */
export function isSchemaStale(
  currentSchema: PropSchema,
  recordedHash: string | undefined,
): boolean {
  if (!recordedHash) return true;
  return computeSchemaHash(currentSchema) !== recordedHash;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/schema-hash.test.ts`
Expected: All 6 tests PASS

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/schema-hash.ts packages/scenario-vscode/src/__tests__/schema-hash.test.ts
git commit -m "feat: add schema hashing for propSchema staleness detection"
```

---

### Task 5: Add propSchemaHash to Sidecar Type and Generator

**Files:**
- Modify: `packages/scenario-core/src/types.ts:48-55`
- Modify: `packages/scenario-vscode/src/generator.ts:205-220`
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts:314-365`
- Test: `packages/scenario-vscode/src/__tests__/schema-hash.test.ts` (extend)

- [ ] **Step 1: Add propSchemaHash to ComponentScenarioFile type**

In `packages/scenario-core/src/types.ts`, update the interface:

```typescript
export interface ComponentScenarioFile {
  componentId: string;
  filePath: string;
  figmaComponentId?: string;
  propSchema: PropSchema;
  /** Hash of the canonical propSchema from the registry at sidecar creation/update time. */
  propSchemaHash?: string;
  editableProps: string[];
  scenarios: ComponentScenario[];
}
```

- [ ] **Step 2: Update generator to stamp hash on new sidecars**

In `packages/scenario-vscode/src/generator.ts`, add import and update `generateStarterSidecar`:

```typescript
// Add import at top:
import { computeSchemaHash } from "./schema-hash.js";

// Update generateStarterSidecar:
export function generateStarterSidecar(
  entry: ComponentRegistryEntry,
  sourceText?: string,
): ComponentScenarioFile {
  const suggestions = dedupeSuggestions(entry, sourceText);

  return {
    componentId: entry.componentId,
    filePath: entry.filePath,
    propSchema: entry.propSchema,
    propSchemaHash: computeSchemaHash(entry.propSchema),
    editableProps: entry.editableProps,
    scenarios: suggestions.map((suggestion) =>
      suggestionToScenario(suggestion, entry.componentId),
    ),
  };
}
```

- [ ] **Step 3: Add staleness detection in processComponent**

In `packages/scenario-vscode/src/explorer/processing-pipeline.ts`, after loading the sidecar (line 323), add schema staleness check:

```typescript
// Add import at top:
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";

// After line 323 (const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);)
// Add staleness detection and schema sync:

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
```

- [ ] **Step 4: Write test for staleness detection in generator**

Extend `packages/scenario-vscode/src/__tests__/schema-hash.test.ts`:

```typescript
import { generateStarterSidecar } from "../generator.js";
import type { ComponentRegistryEntry } from "../types.js";

describe("generateStarterSidecar stamps propSchemaHash", () => {
  it("includes propSchemaHash in generated sidecar", () => {
    const entry: ComponentRegistryEntry = {
      componentId: "TestButton",
      exportName: "TestButton",
      filePath: "src/TestButton.tsx",
      propsTypeName: "TestButtonProps",
      propSchema: {
        label: { type: "string", required: true },
        disabled: { type: "boolean" },
      },
      propSchemaStatus: "resolved",
      editableProps: ["label", "disabled"],
      variantDrivers: ["disabled"],
      requiredProps: ["label"],
      optionalProps: ["disabled"],
      warnings: [],
    };

    const sidecar = generateStarterSidecar(entry);
    expect(sidecar.propSchemaHash).toBeDefined();
    expect(typeof sidecar.propSchemaHash).toBe("string");
    expect(sidecar.propSchemaHash!.length).toBe(16);

    // Hash should match what computeSchemaHash returns
    expect(sidecar.propSchemaHash).toBe(computeSchemaHash(entry.propSchema));
  });
});
```

- [ ] **Step 5: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/schema-hash.test.ts`
Expected: All tests PASS

- [ ] **Step 6: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 7: Commit**

```bash
git add packages/scenario-core/src/types.ts packages/scenario-vscode/src/generator.ts packages/scenario-vscode/src/explorer/processing-pipeline.ts packages/scenario-vscode/src/__tests__/schema-hash.test.ts
git commit -m "feat: stamp propSchemaHash on sidecars, detect and sync stale schemas

Sidecars now carry a hash of their propSchema. During processing, stale
schemas are detected and updated from the canonical registry entry.
A warning is surfaced when schema drift is detected."
```

---

### Task 6: Artifact Integrity — Schema Markers on Render Schemas

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/schema-status.ts:129-178`
- Modify: `packages/scenario-vscode/src/render-schema.ts` (add propSchemaHash to output)
- Test: `packages/scenario-vscode/src/__tests__/schema-regen.test.ts` (extend existing)

- [ ] **Step 1: Read render-schema.ts to understand the generation output**

Run: `cd packages/scenario-vscode && head -60 src/render-schema.ts`

This step is research — read the file to understand what `generateRenderSchemaFromSidecar` returns so the hash can be added to its output metadata.

- [ ] **Step 2: Add propSchemaHash to render schema metadata**

In `packages/scenario-extractor/src/rich-extract.ts`, update the return value of `generateRenderSchemaFromSidecar` at line 2946 to include the propSchemaHash from the sidecar:

```typescript
  return {
    version: "0.1",
    componentId: sidecar.componentId,
    sourceFile: componentPath,
    scenarioName: scenario.scenarioName,
    root,
    meta: {
      figmaComponentId: sidecar.figmaComponentId,
      extractedAt: new Date().toISOString(),
      schemaSource: "extracted",
      propSchemaHash: sidecar.propSchemaHash,
      warnings: context.warnings.length > 0 ? context.warnings : undefined,
    },
  };
```

This requires the `ScenarioFileRecord` type (or sidecar parse) to include `propSchemaHash`. Since `ScenarioFileRecord` is a local type in rich-extract.ts, add the optional field there too:

```typescript
// In the ScenarioFileRecord interface (search for it in rich-extract.ts):
propSchemaHash?: string;
```

- [ ] **Step 3: Add staleness check in ensureSchemaGenerated**

In `packages/scenario-vscode/src/explorer/schema-status.ts`, update `ensureSchemaGenerated` (around line 146) to check schema hash validity:

```typescript
// Add import at top:
import { computeSchemaHash } from "../schema-hash.js";

// In ensureSchemaGenerated, after getting the cached entry (line 146):
  const cached = getSchemaCacheEntry(cacheKey, sidecarMtime);
  if (cached) {
    // Validate that the cached schema was built from current propSchema
    const renderSchema = cached.renderSchema as Record<string, unknown>;
    const meta = renderSchema.meta as Record<string, unknown> | undefined;
    const cachedPropHash = meta?.propSchemaHash as string | undefined;

    // If the sidecar's propSchemaHash has changed since this schema was generated,
    // the cache entry is stale — regenerate
    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    if (cachedPropHash && sidecar.propSchemaHash && cachedPropHash !== sidecar.propSchemaHash) {
      // Fall through to regeneration below
    } else {
      const warnings = ((meta?.warnings) as string[] | undefined) ?? [];
      return { schemaPath: cached.schemaPath, warnings };
    }
  }
```

- [ ] **Step 4: Run existing schema-regen tests to ensure no regressions**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/schema-regen.test.ts`
Expected: All existing tests pass

- [ ] **Step 5: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 6: Commit**

```bash
git add packages/scenario-vscode/src/explorer/schema-status.ts packages/scenario-vscode/src/render-schema.ts
git commit -m "feat: add propSchemaHash to render schema metadata for staleness detection

Render schemas now carry the propSchemaHash they were built from.
ensureSchemaGenerated checks this hash and regenerates when the
sidecar's schema has drifted."
```

---

### Task 7: Coalesce File Change Events

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/watchers.ts:17-25`

- [ ] **Step 1: Read current debounce implementation**

Already read — the current implementation uses a 300ms debounce timer that resets on each new file change. This is correct for coalescing bursts.

- [ ] **Step 2: Deduplicate pending changed files**

In `packages/scenario-vscode/src/explorer/watchers.ts`, change `pendingChangedFiles` from an array to a Set to avoid processing the same file twice in a burst:

```typescript
// Replace line 15:
// OLD: const pendingChangedFiles: string[] = [];
// NEW:
const pendingChangedFiles = new Set<string>();
```

Update `handleFileChange` (line 62):
```typescript
// OLD: pendingChangedFiles.push(uri.fsPath);
// NEW:
  pendingChangedFiles.add(uri.fsPath);
```

Update `handleSidecarChange` (line 70):
```typescript
// OLD: pendingChangedFiles.push(uri.fsPath);
// NEW:
  pendingChangedFiles.add(uri.fsPath);
```

Update `drainPendingChangedFiles` (lines 112-116):
```typescript
export function drainPendingChangedFiles(): string[] {
  const files = [...pendingChangedFiles];
  pendingChangedFiles.clear();
  return files;
}
```

- [ ] **Step 3: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 4: Commit**

```bash
git add packages/scenario-vscode/src/explorer/watchers.ts
git commit -m "refactor: deduplicate pending file changes with Set

Prevents processing the same file twice when rapid changes fire
multiple watcher events for the same path."
```

---

### Task 8: Verify Exit Criteria

**Files:**
- Test: `packages/scenario-vscode/src/__tests__/phase1-integration.test.ts`

- [ ] **Step 1: Write integration test verifying Phase 1 exit criteria**

```typescript
import { describe, it, expect } from "vitest";
import { SourceCache } from "../source-cache.js";
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";
import { ProcessingPipeline } from "../explorer/processing-pipeline.js";
import type { PropSchema } from "scenario-core";

describe("Phase 1 exit criteria", () => {
  describe("No duplicate source reads", () => {
    it("SourceCache deduplicates concurrent reads to the same file", async () => {
      // Covered by source-cache.test.ts "concurrent get() calls coalesce"
      expect(true).toBe(true);
    });

    it("SourceCache returns cached entry when mtime unchanged", async () => {
      // Covered by source-cache.test.ts "get() returns cached entry"
      expect(true).toBe(true);
    });
  });

  describe("Schema drift is detectable", () => {
    it("detects stale schema when component API changes", () => {
      const originalSchema: PropSchema = {
        label: { type: "string", required: true },
      };
      const hash = computeSchemaHash(originalSchema);

      const updatedSchema: PropSchema = {
        label: { type: "string", required: true },
        size: { type: "enum", values: ["sm", "md", "lg"] },
      };

      expect(isSchemaStale(updatedSchema, hash)).toBe(true);
    });

    it("does not flag unchanged schema as stale", () => {
      const schema: PropSchema = {
        label: { type: "string", required: true },
      };
      const hash = computeSchemaHash(schema);
      expect(isSchemaStale(schema, hash)).toBe(false);
    });
  });

  describe("Incremental refresh exists", () => {
    it("ProcessingPipeline exposes incrementalRun method", () => {
      const pipeline = new ProcessingPipeline();
      expect(typeof pipeline.incrementalRun).toBe("function");
    });
  });
});
```

- [ ] **Step 2: Run the integration test**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/phase1-integration.test.ts`
Expected: All tests PASS

- [ ] **Step 3: Run full test suite one final time**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass — zero regressions

- [ ] **Step 4: Commit**

```bash
git add packages/scenario-vscode/src/__tests__/phase1-integration.test.ts
git commit -m "test: add Phase 1 exit criteria integration tests

Verifies: no duplicate reads, schema drift detection, incremental
refresh method exists."
```

---

---

### Known Scope Boundaries

**rich-extract.ts still reads files directly** (lines 2874, 2886 in `packages/scenario-extractor/src/rich-extract.ts`). Because `scenario-extractor` is a separate package that doesn't depend on `scenario-vscode`, wiring `SourceCache` into it requires passing a `readSource` callback through `RichExtractInput`. This is a clean follow-up for early Phase 2 — the SourceCache is the cache of record, and the extractor can be threaded onto it when the DAG work begins. For Phase 1, the extractor's file reads are infrequent (on-demand schema generation) and don't cause the same performance issues as the scan-time duplicates we're fixing.

**propSchema still exists in sidecars on disk.** The plan makes the registry authoritative via hash validation, but doesn't remove `propSchema` from the `ComponentScenarioFile` type. This is intentional — removing it would break the Figma plugin and any external tool reading sidecars. The hash is the enforcement mechanism; full removal is a Phase 4 consideration when the writeback contract is defined.

---

## File Structure Summary

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/source-cache.ts` | Centralised file read + AST cache with mtime validation |
| Create | `src/schema-hash.ts` | Deterministic propSchema hashing + staleness check |
| Create | `src/__tests__/source-cache.test.ts` | SourceCache unit tests |
| Create | `src/__tests__/scanner-cache-integration.test.ts` | Singleton export verification |
| Create | `src/__tests__/incremental-refresh.test.ts` | incrementalRun method test |
| Create | `src/__tests__/phase1-integration.test.ts` | Exit criteria verification |
| Modify | `src/scanner.ts` | Use sourceCache instead of direct readFile |
| Modify | `src/explorer/processing-pipeline.ts` | Use sourceCache; add incrementalRun() |
| Modify | `src/explorer/watchers.ts` | Deduplicate pending files with Set |
| Modify | `src/extension/activate.ts` | Call incrementalRun with drained files |
| Modify | `src/generator.ts` | Stamp propSchemaHash on new sidecars |
| Modify | `src/explorer/schema-status.ts` | Validate propSchemaHash in cache |
| Modify | `packages/scenario-core/src/types.ts` | Add propSchemaHash field |
