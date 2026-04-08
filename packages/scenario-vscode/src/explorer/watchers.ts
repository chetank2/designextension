import * as vscode from "vscode";
import type { PreviewRegistryFile } from "../types.js";
import { invalidateParseCache } from "../scanner.js";
import { markComponentDirty, invalidateSchemaCache } from "./schema-status.js";

// ---------------------------------------------------------------------------
// File-system watcher + debounce infrastructure
// ---------------------------------------------------------------------------
let fileWatcher: vscode.FileSystemWatcher | undefined;
let sidecarWatcher: vscode.FileSystemWatcher | undefined;
let rebuildTimer: ReturnType<typeof setTimeout> | undefined;
let pendingRebuildCallback: (() => void) | undefined;

/** Track files that changed since last rebuild, for incremental refresh. */
const pendingChangedFiles = new Set<string>();

function scheduleRebuild(): void {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer);
  }
  rebuildTimer = setTimeout(() => {
    rebuildTimer = undefined;
    pendingRebuildCallback?.();
  }, 300);
}

/**
 * Map a changed file to the component IDs it affects, using the latest
 * preview registry to find which components reference the file.
 */
function markAffectedComponentsDirty(filePath: string, registry: PreviewRegistryFile | null): void {
  if (!registry) return;
  const normalizedPath = filePath.replace(/\\/g, "/");
  for (const mod of registry.modules) {
    for (const comp of mod.components) {
      const compRelative = comp.filePath.replace(/\\/g, "/");
      // Check if the changed file is the component source or its sidecar
      if (
        normalizedPath.endsWith(compRelative) ||
        normalizedPath === comp.sidecarPath.replace(/\\/g, "/") ||
        filePath === comp.sidecarPath
      ) {
        markComponentDirty(comp.componentId);
        // Invalidate schema cache entries for this component's sidecar
        if (comp.sidecarPath) {
          invalidateSchemaCache(comp.sidecarPath);
        }
      }
    }
  }
}

/** Module-level reference so extension.ts can feed us the latest registry for dirty tracking. */
let latestRegistry: PreviewRegistryFile | null = null;

export function setLatestRegistry(registry: PreviewRegistryFile | null): void {
  latestRegistry = registry;
}

function handleFileChange(uri: vscode.Uri): void {
  invalidateParseCache(uri.fsPath);
  pendingChangedFiles.add(uri.fsPath);
  markAffectedComponentsDirty(uri.fsPath, latestRegistry);
  scheduleRebuild();
}

function handleSidecarChange(uri: vscode.Uri): void {
  // Invalidate all schema cache entries whose key starts with this sidecar path
  invalidateSchemaCache(uri.fsPath);
  pendingChangedFiles.add(uri.fsPath);
  markAffectedComponentsDirty(uri.fsPath, latestRegistry);
  scheduleRebuild();
}

/**
 * Initialise file-system watchers. Call once; subsequent calls are no-ops.
 * The `onRebuild` callback is invoked (debounced) whenever a watched file changes.
 */
export function initFileWatchers(onRebuild: () => void): void {
  if (fileWatcher) return; // already initialised

  pendingRebuildCallback = onRebuild;

  fileWatcher = vscode.workspace.createFileSystemWatcher("**/*.{tsx,ts,jsx,js}");
  fileWatcher.onDidChange(handleFileChange);
  fileWatcher.onDidCreate(handleFileChange);
  fileWatcher.onDidDelete(handleFileChange);

  sidecarWatcher = vscode.workspace.createFileSystemWatcher("**/*.scenario.json");
  sidecarWatcher.onDidChange(handleSidecarChange);
  sidecarWatcher.onDidCreate(handleSidecarChange);
  sidecarWatcher.onDidDelete(handleSidecarChange);
}

/** Dispose file-system watchers — call on extension deactivation. */
export function disposeFileWatchers(): void {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer);
    rebuildTimer = undefined;
  }
  fileWatcher?.dispose();
  fileWatcher = undefined;
  sidecarWatcher?.dispose();
  sidecarWatcher = undefined;
  pendingRebuildCallback = undefined;
}

/**
 * Drain the list of files changed since the last rebuild and return them.
 * Intended for use by extension.ts to drive incremental refresh.
 */
export function drainPendingChangedFiles(): string[] {
  const files = [...pendingChangedFiles];
  pendingChangedFiles.clear();
  return files;
}
