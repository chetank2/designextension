import * as vscode from "vscode";
import path from "node:path";
import {
  generateImplementationBriefFromFile,
  openComponentCanvas,
  openRenderSchemaCanvas,
} from "./canvas.js";
import { openModuleCatalog } from "./catalog.js";
import {
  buildWorkspaceArtifacts,
  ScenarioExplorerProvider,
  initFileWatchers,
  disposeFileWatchers,
  ensureSchemaGenerated,
  markComponentViewed,
  setLatestRegistry,
  drainPendingChangedFiles,
  incrementalRefresh,
} from "./explorer.js";
import { generateScenarioSuggestions, generateStarterSidecar } from "./generator.js";
import { capturePropsFromApp } from "./capture-bridge.js";
import { buildCaptureReview, applyCaptureReview } from "./capture-review.js";
import { buildCaptureReviewHtml } from "./capture-review-html.js";
import { openIsolatedPreview } from "./isolated-preview.js";
import { openLivePreview } from "./live-preview.js";
import { generateRenderSchemaFromSidecar } from "./render-schema.js";
import {
  getWorkspaceRoot,
  loadJsonFile,
  scanWorkspaceComponents,
  writeRegistryArtifact,
  writeGeneratedSidecar,
  writeRenderSchemaArtifact,
  writeSuggestionsArtifact,
} from "./scanner.js";
import { loadPreviewConfig, writeDefaultPreviewConfig } from "./preview/config.js";
import { initializeRepo, promptIfNoConfig } from "./onboarding/index.js";
import { diagnoseRepo } from "./onboarding/diagnostics.js";
import { buildDiagnosticsHtml } from "./onboarding/diagnostics-html.js";
import { markStart, markEnd, measure } from "./perf.js";
import { auditWorkspaceReliability } from "./reliability.js";
import { clearTokenCache, invalidateTokenFile } from "./token-scanner.js";
import type { ComponentScenarioFile } from "scenario-core";
import type { PreviewRegistryFile } from "./types.js";
import type { TreeItem } from "vscode";

let cachedRegistry: PreviewRegistryFile | null = null;

interface ScenarioExplorerCommandTarget {
  type?: "component" | "scenario";
  component?: {
    sidecarPath?: string;
  };
  scenario?: {
    scenarioName?: string;
    schemaPath?: string;
  };
}

async function initializeWorkspace(
  provider: ScenarioExplorerProvider,
  useIncremental = false,
): Promise<void> {
  try {
    markStart("initializeWorkspace");
    let registry: PreviewRegistryFile;

    if (useIncremental && cachedRegistry) {
      const changedFiles = drainPendingChangedFiles();
      registry = await incrementalRefresh(changedFiles, cachedRegistry);
    } else {
      registry = await buildWorkspaceArtifacts();
    }

    cachedRegistry = registry;
    setLatestRegistry(registry);
    provider.setRegistry(registry);
    const timing = markEnd("initializeWorkspace");
    if (timing) console.log(`[scenario-perf] ${timing.label}: ${timing.durationMs}ms`);
  } catch (error) {
    markEnd("initializeWorkspace");
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Scenario explorer refresh failed: ${message}`);
  }
}

async function buildRegistry(): Promise<void> {
  const registry = await scanWorkspaceComponents();
  const outputPath = await writeRegistryArtifact(registry);

  void vscode.window.showInformationMessage(
    `Scenario registry built for ${registry.components.length} components.`,
    "Open File",
  ).then(async (choice) => {
    if (choice === "Open File") {
      const doc = await vscode.workspace.openTextDocument(outputPath);
      await vscode.window.showTextDocument(doc);
    }
  });
}

async function generateSuggestions(): Promise<void> {
  const registry = await scanWorkspaceComponents();
  const registryPath = await writeRegistryArtifact(registry);
  const suggestions = generateScenarioSuggestions(registry);
  const suggestionsPath = await writeSuggestionsArtifact(suggestions);

  void vscode.window.showInformationMessage(
    `Scenario suggestions generated for ${suggestions.suggestions.length} components.`,
    "Open Suggestions",
    "Open Registry",
  ).then(async (choice) => {
    if (choice === "Open Suggestions") {
      const doc = await vscode.workspace.openTextDocument(suggestionsPath);
      await vscode.window.showTextDocument(doc);
    }

    if (choice === "Open Registry") {
      const doc = await vscode.workspace.openTextDocument(registryPath);
      await vscode.window.showTextDocument(doc);
    }
  });
}

async function generateStarterSidecars(): Promise<void> {
  const registry = await scanWorkspaceComponents();
  const writtenPaths: string[] = [];

  for (const entry of registry.components) {
    if (Object.keys(entry.propSchema).length === 0) {
      continue;
    }

    const sidecar = generateStarterSidecar(entry);
    const outputPath = await writeGeneratedSidecar(
      registry.workspaceRoot,
      `${entry.componentId}.scenario.json`,
      sidecar,
    );
    writtenPaths.push(outputPath);
  }

  void vscode.window.showInformationMessage(
    `Generated ${writtenPaths.length} starter sidecar file(s).`,
    "Open Folder",
    "Open First File",
  ).then(async (choice) => {
    if (choice === "Open First File" && writtenPaths[0]) {
      const doc = await vscode.workspace.openTextDocument(writtenPaths[0]);
      await vscode.window.showTextDocument(doc);
    }

    if (choice === "Open Folder" && writtenPaths[0]) {
      await vscode.commands.executeCommand(
        "revealFileInOS",
        vscode.Uri.file(writtenPaths[0]),
      );
    }
  });
}

async function generateRenderSchema(): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();

  const sidecarUris = await vscode.workspace.findFiles(
    ".scenario/sidecars/*.scenario.json",
    "**/{node_modules,dist,build,.git}/**",
  );

  if (sidecarUris.length === 0) {
    void vscode.window.showErrorMessage(
      "No sidecar files found in .scenario/sidecars. Generate starter sidecars first or add a real .scenario.json file.",
    );
    return;
  }

  const sidecarPick = await vscode.window.showQuickPick(
    sidecarUris
      .map((uri) => ({
        label: path.basename(uri.fsPath),
        description: path.relative(workspaceRoot, uri.fsPath),
        uri,
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    {
      title: "Select a scenario sidecar",
    },
  );

  if (!sidecarPick) {
    return;
  }

  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPick.uri.fsPath);
  const scenarioPick = await vscode.window.showQuickPick(
    sidecar.scenarios.map((scenario) => ({
      label: scenario.scenarioName,
      description: scenario.description,
    })),
    {
      title: `Select a scenario for ${sidecar.componentId}`,
    },
  );

  if (!scenarioPick) {
    return;
  }

  try {
    const renderSchema = await generateRenderSchemaFromSidecar({
      workspaceRoot,
      sidecarPath: sidecarPick.uri.fsPath,
      scenarioName: scenarioPick.label,
    });

    const outputPath = await writeRenderSchemaArtifact(
      workspaceRoot,
      `${renderSchema.componentId}.${renderSchema.scenarioName}.render-schema.json`,
      renderSchema,
    );

    void vscode.window.showInformationMessage(
      `Render schema generated for ${sidecar.componentId} / ${scenarioPick.label}.`,
      "Open Schema",
      "Open Canvas",
    ).then(async (choice) => {
      if (choice === "Open Schema") {
        const doc = await vscode.workspace.openTextDocument(outputPath);
        await vscode.window.showTextDocument(doc);
      }

      if (choice === "Open Canvas") {
        const doc = await vscode.workspace.openTextDocument(outputPath);
        await vscode.window.showTextDocument(doc);
        await vscode.commands.executeCommand("scenarioTools.openRenderSchemaCanvas");
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Failed to generate render schema: ${message}`);
  }
}

async function auditRepoReliability(): Promise<void> {
  try {
    const { report, jsonPath, markdownPath } = await auditWorkspaceReliability();
    void vscode.window.showInformationMessage(
      `Reliability audit finished: ${report.summary.green} green, ${report.summary.yellow} yellow, ${report.summary.red} red.`,
      "Open Report",
      "Open JSON",
    ).then(async (choice) => {
      if (choice === "Open Report") {
        const doc = await vscode.workspace.openTextDocument(markdownPath);
        await vscode.window.showTextDocument(doc);
      }
      if (choice === "Open JSON") {
        const doc = await vscode.workspace.openTextDocument(jsonPath);
        await vscode.window.showTextDocument(doc);
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Failed to audit repo reliability: ${message}`);
  }
}

async function pickComponentSidecarFromRegistry(): Promise<string | undefined> {
  if (!cachedRegistry) {
    return undefined;
  }

  const picks = cachedRegistry.modules.flatMap((module) =>
    module.components.map((component) => ({
      label: component.componentId,
      description: module.moduleLabel,
      detail: component.filePath,
      sidecarPath: component.sidecarPath,
    })),
  );

  if (picks.length === 0) {
    return undefined;
  }

  const selection = await vscode.window.showQuickPick(
    picks.sort((left, right) => left.label.localeCompare(right.label)),
    {
      title: "Select a component",
      matchOnDescription: true,
      matchOnDetail: true,
    },
  );

  return selection?.sidecarPath;
}

async function openScenarioSchemaFromTarget(
  target: string | ScenarioExplorerCommandTarget | TreeItem,
): Promise<void> {
  // For string targets (direct schema path), open single-schema canvas
  if (typeof target === "string") {
    await openRenderSchemaCanvas(target);
    return;
  }

  const sidecarPath = (target as ScenarioExplorerCommandTarget)?.component?.sidecarPath;

  if (!sidecarPath) {
    const existingSchemaPath = (target as ScenarioExplorerCommandTarget)?.scenario?.schemaPath;
    if (existingSchemaPath) {
      await openRenderSchemaCanvas(existingSchemaPath);
      return;
    }
    void vscode.window.showErrorMessage("No render schema is available for this scenario yet. Ensure the sidecar and scenario exist.");
    return;
  }

  // Open the component canvas (Figma-like: all scenarios rendered as pages)
  markComponentViewed(sidecarPath);
  return openComponentCanvas(sidecarPath, cachedRegistry);
}

async function reviewCapturedProps(): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();

  const sidecarUris = await vscode.workspace.findFiles(
    ".scenario/sidecars/*.scenario.json",
    "**/{node_modules,dist,build,.git}/**",
  );

  if (sidecarUris.length === 0) {
    void vscode.window.showErrorMessage(
      "No sidecar files found. Run the scenario explorer first to generate sidecars.",
    );
    return;
  }

  const sidecarPick = await vscode.window.showQuickPick(
    sidecarUris
      .map((uri) => ({
        label: path.basename(uri.fsPath),
        description: path.relative(workspaceRoot, uri.fsPath),
        uri,
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    { title: "Select a sidecar to review captured props" },
  );

  if (!sidecarPick) return;

  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPick.uri.fsPath);

  const scenarioPick = await vscode.window.showQuickPick(
    sidecar.scenarios.map((s) => ({
      label: s.scenarioName,
      description: s.description,
    })),
    { title: `Select a scenario for ${sidecar.componentId}` },
  );

  if (!scenarioPick) return;

  const manualInput = await vscode.window.showInputBox({
    title: "Paste captured props JSON",
    prompt: [
      "In the browser console run:",
      '  copy(JSON.stringify(window.__SCENARIO_CAPTURED_PROPS__.getComponent("' + sidecar.componentId + '")))',
      "Then paste here.",
    ].join("\n"),
    ignoreFocusOut: true,
  });

  if (!manualInput) {
    void vscode.window.showWarningMessage("No captured data provided.");
    return;
  }

  let capturedEntries: Array<{ props: Record<string, unknown> }>;
  try {
    const parsed = JSON.parse(manualInput);
    capturedEntries = Array.isArray(parsed) ? parsed : [{ props: parsed }];
  } catch {
    void vscode.window.showErrorMessage("Invalid JSON. Try again.");
    return;
  }

  const capturedProps: Record<string, unknown> =
    capturedEntries.length > 0 ? capturedEntries[0].props ?? capturedEntries[0] : {};

  const review = buildCaptureReview(sidecar, scenarioPick.label, capturedProps);

  if (review.diff.length === 0) {
    void vscode.window.showInformationMessage("No prop differences found.");
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    "scenarioCaptureReview",
    `Capture Review: ${sidecar.componentId}`,
    vscode.ViewColumn.One,
    { enableScripts: true },
  );

  panel.webview.html = buildCaptureReviewHtml(review);

  panel.webview.onDidReceiveMessage(async (message: { type: string; props?: string[] }) => {
    if (message.type !== "apply-selected" || !message.props) return;

    const filtered = {
      ...review,
      diff: review.diff.map((d) =>
        message.props!.includes(d.propName) && d.action !== "keep"
          ? d
          : { ...d, action: "keep" as const },
      ),
    };

    const updated = applyCaptureReview(sidecar, scenarioPick.label, filtered);

    await writeGeneratedSidecar(
      workspaceRoot,
      `${sidecar.componentId}.scenario.json`,
      updated,
    );

    void vscode.window.showInformationMessage(
      `Applied ${message.props.length} captured prop(s) to ${sidecar.componentId}.`,
    );
    void vscode.commands.executeCommand("scenarioTools.refreshExplorer");
    panel.dispose();
  });
}

async function editMockData(): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();

  const sidecarUris = await vscode.workspace.findFiles(
    ".scenario/sidecars/*.scenario.json",
    "**/{node_modules,dist,build,.git}/**",
  );

  if (sidecarUris.length === 0) {
    void vscode.window.showErrorMessage("No sidecar files found.");
    return;
  }

  const sidecarPick = await vscode.window.showQuickPick(
    sidecarUris
      .map((uri) => ({
        label: path.basename(uri.fsPath),
        description: path.relative(workspaceRoot, uri.fsPath),
        uri,
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    { title: "Select a sidecar to edit mock data" },
  );

  if (!sidecarPick) return;

  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPick.uri.fsPath);

  const scenarioPick = await vscode.window.showQuickPick(
    sidecar.scenarios.map((s) => ({
      label: s.scenarioName,
      description: s.description,
    })),
    { title: `Select a scenario for ${sidecar.componentId}` },
  );

  if (!scenarioPick) return;

  const scenario = sidecar.scenarios.find((s) => s.scenarioName === scenarioPick.label);
  if (!scenario) return;

  const currentMock = JSON.stringify(scenario.mockData ?? {}, null, 2);

  const doc = await vscode.workspace.openTextDocument({
    content: currentMock,
    language: "json",
  });

  await vscode.window.showTextDocument(doc);

  void vscode.window.showInformationMessage(
    "Edit the mock data, then copy the contents and save via the command palette.",
  );
}

export function activate(context: vscode.ExtensionContext): void {
  markStart("extension.activate");
  const provider = new ScenarioExplorerProvider();
  const legacyTreeView = vscode.window.createTreeView("scenarioExplorer", {
    treeDataProvider: provider,
    showCollapseAll: true,
  });
  const treeView = vscode.window.createTreeView("scenarioModuleExplorer", {
    treeDataProvider: provider,
    showCollapseAll: true,
  });

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("scenarioExplorer", provider),
    vscode.window.registerTreeDataProvider("scenarioModuleExplorer", provider),
    legacyTreeView,
    treeView,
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
    vscode.commands.registerCommand("scenarioTools.refreshExplorer", () => initializeWorkspace(provider)),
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
      markComponentViewed(sidecarPath);
      return openComponentCanvas(sidecarPath, cachedRegistry, {
        onOpenLivePreview: () => openLivePreview(context),
        onEditMockData: (componentId) => {
          void vscode.commands.executeCommand("scenarioTools.editMockData");
        },
        onGenerateBrief: async (componentId) => {
          const workspaceRoot = await getWorkspaceRoot();
          const schemaUris = await vscode.workspace.findFiles(
            `.scenario/render-schema/${componentId}.*.render-schema.json`,
            "**/{node_modules,dist,build,.git}/**",
            1,
          );
          if (schemaUris.length > 0) {
            await generateImplementationBriefFromFile(schemaUris[0].fsPath);
          } else {
            void vscode.window.showWarningMessage(
              `No render schema found for ${componentId}. Open the component canvas first to generate schemas.`,
            );
          }
        },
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

  // Set up file watchers for incremental rebuilds
  initFileWatchers(() => void initializeWorkspace(provider, true));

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

  void initializeWorkspace(provider);

  // Prompt user to initialize if no config exists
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
