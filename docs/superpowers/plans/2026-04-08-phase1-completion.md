# Phase 1 Completion: Enforce SourceCache Boundary, True Incremental Refresh, Schema Ownership

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the three Phase 1 gaps identified in audit: (1) enforce SourceCache as the only component-source read path, (2) replace full workspace rescan in incremental refresh with targeted re-parse of changed files only, (3) make sidecar propSchema a cached reference resolved from the registry instead of a duplicated copy.

**Architecture:** The SourceCache at `packages/scenario-vscode/src/source-cache.ts` already works correctly — the fix is replacing every direct `readFile` + `ts.createSourceFile` call for component source with `sourceCache.get()` or `sourceCache.getSource()`. For incremental refresh, we add a `scanChangedFiles()` function that parses only the given file paths and merges results into the existing registry. For schema ownership, sidecars keep `propSchemaHash` as their reference key; all runtime reads of `sidecar.propSchema` are replaced with registry lookups that fall back to the sidecar copy only when the registry is unavailable.

**Tech Stack:** TypeScript, vitest, scenario-core, scenario-extractor, scenario-vscode

---

## File Structure

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `packages/scenario-vscode/src/explorer/registry-builder.ts` | Replace 2 direct readFile calls with sourceCache.getSource() |
| Modify | `packages/scenario-vscode/src/isolated-preview.ts` | Replace 1 direct readFile call with sourceCache.getSource() |
| Modify | `packages/scenario-vscode/src/preview-harness.ts` | Replace 1 direct readFile call with sourceCache.getSource() |
| Modify | `packages/scenario-vscode/src/reliability.ts` | Replace 1 direct readFile call with sourceCache.getSource() |
| Modify | `packages/scenario-extractor/src/rich-extract.ts` | Accept optional `sourceText`/`ast` params to avoid internal readFile+createSourceFile |
| Modify | `packages/scenario-vscode/src/render-schema.ts` | Pass sourceCache data to rich-extract |
| Modify | `packages/scenario-vscode/src/scanner.ts` | Add scanChangedFiles() for targeted incremental parse |
| Modify | `packages/scenario-vscode/src/explorer/processing-pipeline.ts` | Use scanChangedFiles() in incrementalRun instead of scanWorkspaceComponents() |
| Modify | `packages/scenario-vscode/src/explorer/processing-pipeline.ts` | Resolve propSchema from registry, not sidecar copy |
| Create | `packages/scenario-vscode/src/__tests__/source-cache-boundary.test.ts` | Verify no bypass imports exist |
| Modify | `packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts` | Real incremental tests: selective parse, merge, delete/rename |
| Create | `packages/scenario-vscode/src/__tests__/phase1-exit-criteria.test.ts` | Integration tests for all Phase 1 exit criteria |

---

### Task 1: Wire SourceCache into registry-builder.ts

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/registry-builder.ts:1-3,198,336`

- [ ] **Step 1: Write failing test**

Create `packages/scenario-vscode/src/__tests__/source-cache-boundary.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Structural test: verify that key pipeline files do NOT import readFile
 * for component source reads. They should use sourceCache instead.
 *
 * This catches regressions where someone adds a direct readFile call
 * for component .tsx/.ts files in a pipeline module.
 */

const PIPELINE_FILES = [
  "explorer/registry-builder.ts",
  "isolated-preview.ts",
  "preview-harness.ts",
  "reliability.ts",
];

const SRC_ROOT = path.resolve(__dirname, "..");

describe("SourceCache boundary enforcement", () => {
  for (const file of PIPELINE_FILES) {
    it(`${file} does not use readFile for component source`, () => {
      const source = readFileSync(path.join(SRC_ROOT, file), "utf8");

      // Find readFile calls that read component source (not JSON, not config)
      // Pattern: readFile(componentPath or similar variable that ends with source)
      const lines = source.split("\n");
      const violations: string[] = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Match readFile calls that are NOT loading JSON (loadJsonFile is OK)
        // and NOT reading config/main/App files
        if (
          line.includes("readFile(") &&
          !line.includes("loadJsonFile") &&
          !line.includes("readFile(mainPath") &&
          !line.includes("readFile(path.join(input.workspaceRoot, \"src\"") &&
          !line.includes(".json") &&
          (line.includes("componentPath") ||
           line.includes("componentSource") ||
           line.includes("sourceComponentPath") ||
           line.includes("sourceText"))
        ) {
          violations.push(`Line ${i + 1}: ${line.trim()}`);
        }
      }

      expect(violations).toEqual([]);
    });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache-boundary.test.ts`
Expected: FAIL — registry-builder.ts has 2 readFile calls for componentPath

- [ ] **Step 3: Replace readFile calls in registry-builder.ts**

In `packages/scenario-vscode/src/explorer/registry-builder.ts`:

Replace the import at line 1:
```typescript
// BEFORE:
import { readFile, stat } from "node:fs/promises";

// AFTER:
import { stat } from "node:fs/promises";
import { sourceCache } from "../source-cache.js";
```

Replace line 198:
```typescript
// BEFORE:
const componentSource = await readFile(componentPath, "utf8").catch(() => "");

// AFTER:
const componentSource = await sourceCache.getSource(componentPath).catch(() => "");
```

Replace line 336:
```typescript
// BEFORE:
const componentSource = await readFile(componentPath, "utf8").catch(() => "");

// AFTER:
const componentSource = await sourceCache.getSource(componentPath).catch(() => "");
```

- [ ] **Step 4: Run boundary test to verify it passes for registry-builder.ts**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache-boundary.test.ts`
Expected: registry-builder.ts passes, others may still fail

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/explorer/registry-builder.ts packages/scenario-vscode/src/__tests__/source-cache-boundary.test.ts
git commit -m "refactor: wire SourceCache into registry-builder, add boundary test"
```

---

### Task 2: Wire SourceCache into isolated-preview.ts, preview-harness.ts, reliability.ts

**Files:**
- Modify: `packages/scenario-vscode/src/isolated-preview.ts:261`
- Modify: `packages/scenario-vscode/src/preview-harness.ts:1102`
- Modify: `packages/scenario-vscode/src/reliability.ts:662`

- [ ] **Step 1: Fix isolated-preview.ts**

In `packages/scenario-vscode/src/isolated-preview.ts`, add import if not present:
```typescript
import { sourceCache } from "./source-cache.js";
```

Replace line 261:
```typescript
// BEFORE:
const componentSource = await readFile(componentPath, "utf8").catch(() => "");

// AFTER:
const componentSource = await sourceCache.getSource(componentPath).catch(() => "");
```

- [ ] **Step 2: Fix preview-harness.ts**

In `packages/scenario-vscode/src/preview-harness.ts`, add import if not present:
```typescript
import { sourceCache } from "./source-cache.js";
```

Replace line 1102:
```typescript
// BEFORE:
const componentSource = await readFile(componentPath, "utf8");

// AFTER:
const componentSource = await sourceCache.getSource(componentPath);
```

- [ ] **Step 3: Fix reliability.ts**

In `packages/scenario-vscode/src/reliability.ts`, add import if not present:
```typescript
import { sourceCache } from "./source-cache.js";
```

Replace line 662:
```typescript
// BEFORE:
const sourceText = await readFile(sourceComponentPath, "utf8").catch(() => "");

// AFTER:
const sourceText = await sourceCache.getSource(sourceComponentPath).catch(() => "");
```

- [ ] **Step 4: Run boundary test to verify all 4 files pass**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache-boundary.test.ts`
Expected: All 4 PASS

- [ ] **Step 5: Run full test suite to check for regressions**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All existing tests pass

- [ ] **Step 6: Commit**

```bash
git add packages/scenario-vscode/src/isolated-preview.ts packages/scenario-vscode/src/preview-harness.ts packages/scenario-vscode/src/reliability.ts
git commit -m "refactor: replace direct readFile with sourceCache in preview and reliability"
```

---

### Task 3: Make rich-extract accept pre-read source to avoid internal readFile

**Files:**
- Modify: `packages/scenario-extractor/src/rich-extract.ts:2874-2896`
- Modify: `packages/scenario-vscode/src/render-schema.ts`

The `rich-extract.ts` lives in the `scenario-extractor` package, which does not (and should not) depend on the VS Code extension's `sourceCache`. The fix is to accept optional pre-read source text so callers that have the source already (like the VS Code extension) can pass it in.

- [ ] **Step 1: Add optional sourceText and sourceFile params to generateRenderSchemaFromSidecar**

In `packages/scenario-extractor/src/rich-extract.ts`, find the `RichExtractInput` interface (search for it near the top or where `generateRenderSchemaFromSidecar` is defined) and add:

```typescript
// Add to RichExtractInput interface:
  /** Pre-read component source text. If provided, skips internal readFile. */
  sourceText?: string;
  /** Pre-parsed AST. If provided along with sourceText, skips createSourceFile. */
  sourceAst?: ts.SourceFile;
```

Then modify `generateRenderSchemaFromSidecar` at line ~2889:

```typescript
// BEFORE:
  const sourceText = await readFile(componentPath, "utf8");
  const sourceFile = ts.createSourceFile(
    componentPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    componentPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

// AFTER:
  const sourceText = input.sourceText ?? await readFile(componentPath, "utf8");
  const sourceFile = input.sourceAst ?? ts.createSourceFile(
    componentPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    componentPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
```

- [ ] **Step 2: Pass sourceCache data from render-schema.ts**

In `packages/scenario-vscode/src/render-schema.ts`, update the call to pass cached source:

```typescript
import { sourceCache } from "./source-cache.js";

// In the function that calls richExtract, before the call:
const componentPath = path.resolve(workspaceRoot, sidecar.filePath);
let cachedSource: { source: string; ast: import("typescript").SourceFile } | undefined;
try {
  const entry = await sourceCache.get(componentPath);
  cachedSource = { source: entry.source, ast: entry.ast };
} catch {
  // Fall back to letting rich-extract read the file itself
}

// Add to the richExtract call:
return richExtract({
  // ...existing params...
  sourceText: cachedSource?.source,
  sourceAst: cachedSource?.ast,
});
```

- [ ] **Step 3: Run tests**

Run: `cd packages/scenario-extractor && npx vitest run`
Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All pass

- [ ] **Step 4: Commit**

```bash
git add packages/scenario-extractor/src/rich-extract.ts packages/scenario-vscode/src/render-schema.ts
git commit -m "refactor: accept pre-read source in rich-extract, wire through sourceCache"
```

---

### Task 4: Add scanChangedFiles() for targeted incremental parse

**Files:**
- Modify: `packages/scenario-vscode/src/scanner.ts`
- Modify: `packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts`

- [ ] **Step 1: Write failing tests for scanChangedFiles**

Replace the contents of `packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock vscode
vi.mock("vscode", () => ({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/mock-workspace" } }],
    findFiles: vi.fn().mockResolvedValue([]),
  },
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));

// Mock fs operations
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn().mockResolvedValue("export function Button() { return null; }"),
  stat: vi.fn().mockResolvedValue({ mtimeMs: 1000 }),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  access: vi.fn(),
}));

import { scanChangedFiles } from "../scanner.js";
import type { ComponentRegistryFile } from "../types.js";

describe("scanChangedFiles", () => {
  const baseRegistry: ComponentRegistryFile = {
    generatedAt: "2026-01-01T00:00:00Z",
    workspaceRoot: "/mock-workspace",
    components: [
      {
        componentId: "Button",
        exportName: "Button",
        filePath: "src/Button.tsx",
        propsTypeName: "ButtonProps",
        propSchema: { label: { type: "string", required: true } },
        propSchemaStatus: "resolved",
        editableProps: ["label"],
        variantDrivers: [],
        requiredProps: ["label"],
        optionalProps: [],
        warnings: [],
      },
      {
        componentId: "Card",
        exportName: "Card",
        filePath: "src/Card.tsx",
        propsTypeName: "CardProps",
        propSchema: {},
        propSchemaStatus: "resolved",
        editableProps: [],
        variantDrivers: [],
        requiredProps: [],
        optionalProps: [],
        warnings: [],
      },
    ],
  };

  it("returns existing registry when changedFiles is empty", async () => {
    const result = await scanChangedFiles([], baseRegistry);
    expect(result.components).toHaveLength(2);
    expect(result.components[0].componentId).toBe("Button");
  });

  it("preserves unaffected components from existing registry", async () => {
    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    // Card should be preserved as-is
    const card = result.components.find((c) => c.componentId === "Card");
    expect(card).toBeDefined();
    expect(card!.filePath).toBe("src/Card.tsx");
  });

  it("removes components from deleted files", async () => {
    const { stat } = await import("node:fs/promises");
    (stat as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("ENOENT"));

    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    // Button should be removed (file doesn't exist)
    const button = result.components.find((c) => c.componentId === "Button");
    expect(button).toBeUndefined();
    // Card should remain
    expect(result.components.find((c) => c.componentId === "Card")).toBeDefined();
  });

  it("updates generatedAt timestamp", async () => {
    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    expect(result.generatedAt).not.toBe(baseRegistry.generatedAt);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/incremental-refresh.test.ts`
Expected: FAIL — scanChangedFiles is not exported from scanner.ts

- [ ] **Step 3: Implement scanChangedFiles in scanner.ts**

Add to `packages/scenario-vscode/src/scanner.ts` after the `scanWorkspaceComponents` function:

```typescript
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
      // File deleted — its components are already excluded from `preserved`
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
```

- [ ] **Step 4: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/incremental-refresh.test.ts`
Expected: All 4 tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/scanner.ts packages/scenario-vscode/src/__tests__/incremental-refresh.test.ts
git commit -m "feat: add scanChangedFiles for targeted incremental parse"
```

---

### Task 5: Use scanChangedFiles in processing-pipeline incrementalRun

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts:317-368`

- [ ] **Step 1: Replace scanWorkspaceComponents with scanChangedFiles in incrementalRun**

In `packages/scenario-vscode/src/explorer/processing-pipeline.ts`, add `scanChangedFiles` to the imports from `../scanner.js`:

```typescript
import {
  loadJsonFile,
  scanWorkspaceComponents,
  scanChangedFiles,
  writeGeneratedSidecar,
  writePreviewRegistryArtifact,
  writeRegistryArtifact,
  writeSuggestionsArtifact,
} from "../scanner.js";
```

Then replace the incremental run's scan section (lines ~354-362):

```typescript
// BEFORE:
    // Re-scan workspace (uses SourceCache — cached files are fast, only changed files re-read)
    let registry: ComponentRegistryFile;
    try {
      registry = await scanWorkspaceComponents();
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }

// AFTER:
    // Targeted re-parse: only changed files are re-read and re-parsed.
    // The existing registry's unchanged components are preserved as-is.
    const existingComponentRegistry: ComponentRegistryFile = {
      generatedAt: new Date().toISOString(),
      workspaceRoot: this._registry.modules[0]?.sourceRoot
        ? path.dirname(this._registry.modules[0].sourceRoot)
        : "",
      components: this._registry.modules.flatMap((mod) =>
        mod.components.map((c) => ({
          componentId: c.componentId,
          exportName: c.componentId, // componentId is the export name
          filePath: c.filePath,
          propsTypeName: "",
          propSchema: {},
          propSchemaStatus: "resolved" as const,
          editableProps: [],
          variantDrivers: [],
          requiredProps: [],
          optionalProps: [],
          warnings: c.warnings,
        })),
      ),
    };

    let registry: ComponentRegistryFile;
    try {
      registry = await scanChangedFiles(changedFiles, existingComponentRegistry);
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }
```

Wait — the above approach has a problem. The `PreviewRegistryFile` doesn't store full `ComponentRegistryEntry` data (propSchema, editableProps, etc.). We need the prior `ComponentRegistryFile` to merge into. The pipeline should cache the component registry, not just the preview registry.

**Revised approach:** Store the component registry alongside the preview registry.

Add a field to the class:

```typescript
private _componentRegistry: ComponentRegistryFile | null = null;
```

In the full `run()` method, after `scanWorkspaceComponents()`, save it:

```typescript
this._componentRegistry = registry;
```

Then in `incrementalRun()`:

```typescript
// BEFORE:
    // Re-scan workspace (uses SourceCache — cached files are fast, only changed files re-read)
    let registry: ComponentRegistryFile;
    try {
      registry = await scanWorkspaceComponents();
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }

// AFTER:
    // Targeted re-parse: only changed files are re-read and re-parsed.
    let registry: ComponentRegistryFile;
    try {
      registry = await scanChangedFiles(changedFiles, this._componentRegistry!);
    } catch (err) {
      this._globalPhase = "ready";
      this.firePhaseChange("ready");
      throw err;
    }
    this._componentRegistry = registry;
```

- [ ] **Step 2: Also update the run() method to store the component registry**

Find the line in `run()` where `scanWorkspaceComponents()` is called and add after it:

```typescript
this._componentRegistry = registry;
```

- [ ] **Step 3: Also update the incrementalRun fallback**

At the top of `incrementalRun()`, the fallback check should also handle missing component registry:

```typescript
// BEFORE:
    if (!this._registry || this._registry.modules.length === 0) {
      return this.run();
    }

// AFTER:
    if (!this._registry || this._registry.modules.length === 0 || !this._componentRegistry) {
      return this.run();
    }
```

- [ ] **Step 4: Run full test suite**

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/explorer/processing-pipeline.ts
git commit -m "refactor: use scanChangedFiles in incrementalRun instead of full workspace scan"
```

---

### Task 6: Resolve propSchema from registry instead of sidecar copy

**Files:**
- Modify: `packages/scenario-vscode/src/explorer/processing-pipeline.ts:505-545`

The current code at line 505 syncs `sidecar.propSchema` from the registry when stale, but then iterates over `sidecar.propSchema` at line 525. The fix: always read propSchema from the registry entry (which is canonical), never from the sidecar.

- [ ] **Step 1: Write failing test**

Add to `packages/scenario-vscode/src/__tests__/source-cache-boundary.test.ts`:

```typescript
describe("propSchema single ownership", () => {
  it("processComponent reads propSchema from registry entry, not sidecar", () => {
    const source = readFileSync(
      path.join(SRC_ROOT, "explorer/processing-pipeline.ts"),
      "utf8",
    );

    // After the stale-sync block, the code should use entry.propSchema
    // not sidecar.propSchema for iteration
    const lines = source.split("\n");
    const violations: string[] = [];

    let inProcessComponent = false;
    let pastStaleSyncBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.includes("private async processComponent")) {
        inProcessComponent = true;
      }
      if (inProcessComponent && line.includes("isSchemaStale")) {
        pastStaleSyncBlock = true;
      }
      // After stale sync, sidecar.propSchema should not be used for iteration
      if (inProcessComponent && pastStaleSyncBlock) {
        if (
          line.includes("sidecar.propSchema") &&
          !line.includes("sidecar.propSchema =") &&
          !line.includes("sidecar.propSchemaHash")
        ) {
          violations.push(`Line ${i + 1}: ${line.trim()}`);
        }
      }
      // Reset on next method
      if (inProcessComponent && i > 0 && /^\s{2}(private |async |public )/.test(line) && !line.includes("processComponent")) {
        inProcessComponent = false;
        pastStaleSyncBlock = false;
      }
    }

    expect(violations).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache-boundary.test.ts`
Expected: FAIL — line 525 uses `sidecar.propSchema`

- [ ] **Step 3: Fix the code in processing-pipeline.ts**

In the `processComponent` method, find line ~525 where it says:
```typescript
for (const [propName, field] of Object.entries(sidecar.propSchema)) {
```

Replace with:
```typescript
for (const [propName, field] of Object.entries(entry.propSchema)) {
```

This ensures the iteration uses the registry's canonical schema, not the sidecar's potentially stale copy. The stale-sync block above still writes `sidecar.propSchema = entry.propSchema` so the sidecar file gets updated on disk, but the runtime read path uses the registry.

- [ ] **Step 4: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/source-cache-boundary.test.ts`
Expected: PASS

Run: `cd packages/scenario-vscode && npx vitest run`
Expected: All tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/scenario-vscode/src/explorer/processing-pipeline.ts packages/scenario-vscode/src/__tests__/source-cache-boundary.test.ts
git commit -m "refactor: read propSchema from registry entry, not sidecar copy"
```

---

### Task 7: Phase 1 Exit Criteria Integration Tests

**Files:**
- Create: `packages/scenario-vscode/src/__tests__/phase1-exit-criteria.test.ts`

- [ ] **Step 1: Write integration tests**

```typescript
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const VSCODE_SRC = path.resolve(__dirname, "..");

describe("Phase 1 exit criteria", () => {
  describe("No duplicate source reads in pipeline modules", () => {
    const PIPELINE_MODULES = [
      "explorer/processing-pipeline.ts",
      "explorer/registry-builder.ts",
      "isolated-preview.ts",
      "preview-harness.ts",
      "reliability.ts",
      "render-schema.ts",
    ];

    for (const mod of PIPELINE_MODULES) {
      it(`${mod} uses sourceCache, not direct readFile for component source`, () => {
        const source = readFileSync(path.join(VSCODE_SRC, mod), "utf8");
        const lines = source.split("\n");
        const directReads: string[] = [];

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (
            line.includes("readFile(") &&
            !line.includes("loadJsonFile") &&
            !line.includes("readFile(mainPath") &&
            !line.includes("readFile(path.join(input.workspaceRoot, \"src\"") &&
            !line.includes(".json") &&
            !line.includes("previewConfig") &&
            (line.includes("componentPath") ||
             line.includes("sourceText") ||
             line.includes("sourceComponentPath") ||
             line.includes("componentSource"))
          ) {
            directReads.push(`Line ${i + 1}: ${line.trim()}`);
          }
        }

        expect(directReads).toEqual([]);
      });
    }
  });

  describe("scanChangedFiles exists for incremental parsing", () => {
    it("scanner.ts exports scanChangedFiles", () => {
      const source = readFileSync(path.join(VSCODE_SRC, "scanner.ts"), "utf8");
      expect(source).toContain("export async function scanChangedFiles");
    });

    it("incrementalRun uses scanChangedFiles, not scanWorkspaceComponents", () => {
      const source = readFileSync(
        path.join(VSCODE_SRC, "explorer/processing-pipeline.ts"),
        "utf8",
      );

      // Find the incrementalRun method body
      const startIdx = source.indexOf("async incrementalRun");
      const methodBody = source.slice(startIdx, startIdx + 2000);

      expect(methodBody).toContain("scanChangedFiles");
      expect(methodBody).not.toContain("scanWorkspaceComponents");
    });
  });

  describe("Registry is the canonical propSchema owner", () => {
    it("processComponent iterates over entry.propSchema, not sidecar.propSchema", () => {
      const source = readFileSync(
        path.join(VSCODE_SRC, "explorer/processing-pipeline.ts"),
        "utf8",
      );

      // After isSchemaStale block, find the for-of loop over propSchema
      const staleIdx = source.indexOf("isSchemaStale");
      const afterStale = source.slice(staleIdx);
      const forOfMatch = afterStale.match(/for\s*\(\s*const\s*\[propName.*?\]\s*of\s*Object\.entries\((\w+)\.propSchema\)/);

      expect(forOfMatch).not.toBeNull();
      expect(forOfMatch![1]).toBe("entry");
    });
  });
});
```

- [ ] **Step 2: Run tests**

Run: `cd packages/scenario-vscode && npx vitest run src/__tests__/phase1-exit-criteria.test.ts`
Expected: All PASS

- [ ] **Step 3: Commit**

```bash
git add packages/scenario-vscode/src/__tests__/phase1-exit-criteria.test.ts
git commit -m "test: add Phase 1 exit criteria integration tests"
```

---

## Self-Review

**Spec coverage:**
- "SourceCache.get() is the only way to read component source" → Tasks 1, 2, 3 (rich-extract gets optional source passthrough)
- "Only changed files are reparsed" → Task 4 (scanChangedFiles) + Task 5 (wire into incrementalRun)
- "Registry is single owner of propSchema" → Task 6
- "Exit criteria tests" → Task 7
- "No duplicate AST creation for same file in single pipeline run" → Covered by SourceCache (it dedupes via mtime key)

**Not addressed in this plan (intentionally):**
- The `rich-extract.ts` internal `readFile` at line 2490 (import resolution for discovered functions) — this reads *imported* files, not the primary component source. It's a secondary read path that would require a broader refactor of the extractor's import resolver, which is out of scope for Phase 1 completion.
- Storybook parser's `ts.createSourceFile` — `.stories.tsx` files are not component source files; they are a different artifact type.
- Token scanner's `ts.createSourceFile` — scans CSS/token files, not component source.
- Framework adapter's `ts.createSourceFile` — discovery helper, not main pipeline.

**Type consistency:** `scanChangedFiles` signature matches across Task 4 (implementation) and Task 5 (usage). `ComponentRegistryFile` type used consistently.

**Placeholder scan:** No TBDs, TODOs, or vague steps found.
