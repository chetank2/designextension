// Thin re-export layer — the implementation lives in src/explorer/*.ts

export { classifyRegistryEntry, isProviderOrWrapper } from "./explorer/classification.js";

export {
  markComponentDirty,
  isDirty,
  clearDirty,
  getDirtyComponents,
  markComponentViewed,
  getRecentlyViewed,
  ensureSchemaGenerated,
  warmRecentSchemas,
  cleanStaleArtifacts,
} from "./explorer/schema-status.js";

export {
  initFileWatchers,
  disposeFileWatchers,
  setLatestRegistry,
  drainPendingChangedFiles,
} from "./explorer/watchers.js";

export {
  buildWorkspaceArtifacts,
  incrementalRefresh,
  getDetectedRuntime,
  startCase,
  inferModuleInfo,
  inferDataSourceAndConfidence,
} from "./explorer/registry-builder.js";

export { ScenarioExplorerProvider } from "./explorer/provider.js";
export { formatScenarioNodeLabel, groupPreviewStates } from "./explorer/provider.js";
