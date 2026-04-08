import path from "node:path";
import * as vscode from "vscode";
import {
  generateImplementationBriefFromFile,
  openComponentCanvas,
  openRenderSchemaCanvas,
} from "../canvas.js";
import { openModuleCatalog } from "../catalog.js";
import { capturePropsFromApp } from "../capture-bridge.js";
import {
  ScenarioExplorerProvider,
  initFileWatchers,
  disposeFileWatchers,
  markComponentViewed,
  setLatestRegistry,
  drainPendingChangedFiles,
} from "../explorer.js";
import { ProcessingPipeline } from "../explorer/processing-pipeline.js";
import { openIsolatedPreview } from "../isolated-preview.js";
import { openLivePreview } from "../live-preview.js";
import { diagnoseRepo } from "../onboarding/diagnostics.js";
import { buildDiagnosticsHtml } from "../onboarding/diagnostics-html.js";
import { initializeRepo, promptIfNoConfig } from "../onboarding/index.js";
import { markEnd, markStart } from "../perf.js";
import { loadPreviewConfig, writeDefaultPreviewConfig } from "../preview/config.js";
import { clearTokenCache, invalidateTokenFile } from "../token-scanner.js";
import { getWorkspaceRoot } from "../scanner.js";
import { getCachedRegistry, setCachedRegistry } from "./state.js";
import {
  auditRepoReliability,
  buildRegistry,
  generateBriefForFirstSchema,
  generateRenderSchema,
  generateStarterSidecars,
  generateSuggestions,
  initializeWorkspace,
} from "../commands/workspace.js";
import { editMockData, reviewCapturedProps } from "../commands/capture.js";
import {
  openScenarioSchemaFromTarget,
  pickComponentSidecarFromRegistry,
  type ScenarioExplorerCommandTarget,
} from "../commands/navigation.js";
import type { TreeItem } from "vscode";

/** Run the processing pipeline and feed results into the provider. */
async function runPipeline(
  pipeline: ProcessingPipeline,
  provider: ScenarioExplorerProvider,
): Promise<void> {
  try {
    const registry = await pipeline.run();
    setCachedRegistry(registry);
    setLatestRegistry(registry);
    provider.setRegistry(registry);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Scenario explorer refresh failed: ${message}`);
  }
}

async function runIncrementalPipeline(
  pipeline: ProcessingPipeline,
  provider: ScenarioExplorerProvider,
  changedFiles: string[],
) {
  try {
    const registry = await pipeline.incrementalRun(changedFiles);
    setCachedRegistry(registry);
    setLatestRegistry(registry);
    provider.setRegistry(registry);
  } catch (err) {
    console.error("[scenario] incremental pipeline error:", err);
    // Fall back to full run on error
    void runPipeline(pipeline, provider);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  markStart("extension.activate");
  const provider = new ScenarioExplorerProvider();
  const pipeline = new ProcessingPipeline();

  // Connect pipeline progress events to the tree provider
  pipeline.onProgress((event) => {
    if (event.globalPhase) {
      provider.setGlobalPhase(event.globalPhase);
    }
    if (event.componentId && event.state) {
      provider.setProcessingState(event.componentId, event.state);
    }
    provider.refresh();
  });

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("scenarioExplorer", provider),
    vscode.window.registerTreeDataProvider("scenarioComponentPanel", provider),
    vscode.commands.registerCommand("scenarioTools.scanWorkspace", buildRegistry),
    vscode.commands.registerCommand("scenarioTools.buildRegistry", buildRegistry),
    vscode.commands.registerCommand("scenarioTools.generateSuggestions", generateSuggestions),
    vscode.commands.registerCommand("scenarioTools.generateStarterSidecars", generateStarterSidecars),
    vscode.commands.registerCommand("scenarioTools.generateRenderSchema", generateRenderSchema),
    vscode.commands.registerCommand("scenarioTools.auditRepoReliability", auditRepoReliability),
    vscode.commands.registerCommand("scenarioTools.openRenderSchemaCanvas", openRenderSchemaCanvas),
    vscode.commands.registerCommand("scenarioTools.generateImplementationBrief", generateImplementationBriefFromFile),
    vscode.commands.registerCommand("scenarioTools.openLivePreview", () => openLivePreview(context)),
    vscode.commands.registerCommand("scenarioTools.openIsolatedPreview", () => openIsolatedPreview(context, openLivePreview)),
    vscode.commands.registerCommand("scenarioTools.openModuleCatalog", () =>
      openModuleCatalog(
        (sidecarPath, scenarioName) =>
          openIsolatedPreview(context, openLivePreview, { sidecarPath, scenarioName }),
        (sidecarPath, scenarioName, schemaPath) =>
          openScenarioSchemaFromTarget({
            component: { sidecarPath },
            scenario: { scenarioName, schemaPath },
          }),
      )),
    vscode.commands.registerCommand("scenarioTools.capturePropsFromApp", capturePropsFromApp),
    vscode.commands.registerCommand("scenarioTools.reviewCapturedProps", reviewCapturedProps),
    vscode.commands.registerCommand("scenarioTools.editMockData", editMockData),
    vscode.commands.registerCommand("scenarioTools.refreshExplorer", () => {
      pipeline.cancel();
      provider.clearProcessingStates();
      void runPipeline(pipeline, provider);
    }),
    vscode.commands.registerCommand("scenarioTools.openComponentCanvas", async (target: ScenarioExplorerCommandTarget | TreeItem | string) => {
      let sidecarPath = typeof target === "string"
        ? target
        : (target as ScenarioExplorerCommandTarget)?.component?.sidecarPath;

      if (!sidecarPath) {
        sidecarPath = await pickComponentSidecarFromRegistry();
      }

      if (!sidecarPath) {
        void vscode.window.showErrorMessage("No sidecar path found for this component.");
        return;
      }

      // Gate canvas opening: check pipeline state for the component
      // Extract componentId from the sidecar path (filename without .scenario.json)
      const componentId = path.basename(sidecarPath, ".scenario.json");
      const pipelineState = pipeline.getComponentState(componentId);
      if (pipelineState && pipelineState.phase !== "ready" && pipelineState.phase !== "partial") {
        void vscode.window.showInformationMessage(
          `${componentId} is still processing (${pipelineState.phase})...`,
        );
        return;
      }

      markComponentViewed(sidecarPath);
      return openComponentCanvas(sidecarPath, getCachedRegistry(), {
        onOpenLivePreview: () => openLivePreview(context),
        onEditMockData: () => {
          void vscode.commands.executeCommand("scenarioTools.editMockData");
        },
        onGenerateBrief: async (componentId) => generateBriefForFirstSchema(componentId),
      });
    }),
    vscode.commands.registerCommand("scenarioTools.openScenarioSchema", openScenarioSchemaFromTarget),
    vscode.commands.registerCommand("scenarioTools.openScenarioPreview", (target: ScenarioExplorerCommandTarget | TreeItem) => {
      const sidecarPath = (target as ScenarioExplorerCommandTarget)?.component?.sidecarPath;
      const scenarioName = (target as ScenarioExplorerCommandTarget)?.scenario?.scenarioName;

      if (!sidecarPath || !scenarioName) {
        void vscode.window.showErrorMessage("Could not resolve the selected scenario preview.");
        return;
      }

      return openIsolatedPreview(context, openLivePreview, { sidecarPath, scenarioName });
    }),
    vscode.commands.registerCommand("scenarioTools.toggleInfrastructure", () => {
      provider.toggleInfrastructure();
      void vscode.window.showInformationMessage(
        provider.isShowingInfrastructure
          ? "Showing infrastructure components (providers, wrappers, hooks)"
          : "Hiding infrastructure components",
      );
    }),
    // Step 6a: Register new status/error commands
    vscode.commands.registerCommand("scenarioTools.showComponentStatus", (componentId: string) => {
      const state = pipeline.getComponentState(componentId);
      const phase = state?.phase ?? "unknown";
      const message = state?.message ?? "";
      void vscode.window.showInformationMessage(
        `Component "${componentId}" is still processing (${phase}). ${message}`.trim(),
      );
    }),
    vscode.commands.registerCommand("scenarioTools.showComponentError", (componentId: string, errorMessage?: string) => {
      const state = pipeline.getComponentState(componentId);
      const detail = errorMessage ?? state?.error ?? "Unknown error";
      void vscode.window.showErrorMessage(
        `Component "${componentId}" encountered an error: ${detail}`,
      );
    }),
    vscode.commands.registerCommand("scenarioTools.initPreviewConfig", async () => {
      try {
        const workspaceRoot = await getWorkspaceRoot();
        const config = await loadPreviewConfig(workspaceRoot);
        const outputPath = await writeDefaultPreviewConfig(workspaceRoot, config);
        void vscode.window.showInformationMessage(
          `Preview config written to ${path.basename(outputPath)}.`,
          "Open Config",
        ).then(async (choice) => {
          if (choice === "Open Config") {
            const doc = await vscode.workspace.openTextDocument(outputPath);
            await vscode.window.showTextDocument(doc);
          }
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to initialize preview config: ${message}`);
      }
    }),
    vscode.commands.registerCommand("scenarioTools.initRepo", async () => {
      try {
        const workspaceRoot = await getWorkspaceRoot();
        await initializeRepo(workspaceRoot);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to initialize repo: ${message}`);
      }
    }),
    vscode.commands.registerCommand("scenarioTools.showRepoDiagnostics", async () => {
      try {
        const workspaceRoot = await getWorkspaceRoot();
        const report = await diagnoseRepo(workspaceRoot);

        const panel = vscode.window.createWebviewPanel(
          "scenarioRepoDiagnostics",
          "Scenario: Repo Health",
          vscode.ViewColumn.One,
          { enableScripts: true },
        );

        panel.webview.html = buildDiagnosticsHtml(report);
        panel.webview.onDidReceiveMessage(async (message: { type: string }) => {
          if (message.type === "run-setup") {
            panel.dispose();
            await vscode.commands.executeCommand("scenarioTools.initRepo");
          }
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to show repo diagnostics: ${message}`);
      }
    }),
  );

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

  const tokenWatchPatterns = [
    "**/*.{css,scss,sass}",
    "**/tailwind.config.*",
    "**/tokens.json",
    "**/design-tokens.json",
    "**/*.tokens.json",
    "**/tokens/**/*.json",
    "**/theme.{ts,js,tsx,jsx}",
    "**/tokens.{ts,js}",
  ];

  for (const pattern of tokenWatchPatterns) {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const invalidate = (uri: vscode.Uri): void => invalidateTokenFile(uri.fsPath);
    watcher.onDidChange(invalidate);
    watcher.onDidCreate(invalidate);
    watcher.onDidDelete(invalidate);
    context.subscriptions.push(watcher);
  }

  // Start the pipeline on activation (replaces initializeWorkspace)
  void runPipeline(pipeline, provider);
  void getWorkspaceRoot()
    .then((root) => promptIfNoConfig(root))
    .catch(() => {
      // No workspace folder — skip onboarding prompt
    });

  const activateTiming = markEnd("extension.activate");
  if (activateTiming) console.log(`[scenario-perf] ${activateTiming.label}: ${activateTiming.durationMs}ms`);
}

export function deactivate(): void {
  disposeFileWatchers();
  clearTokenCache();
}
