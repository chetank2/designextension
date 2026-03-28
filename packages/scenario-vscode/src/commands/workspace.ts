import path from "node:path";
import * as vscode from "vscode";
import { generateImplementationBriefFromFile } from "../canvas.js";
import { buildWorkspaceArtifacts, drainPendingChangedFiles, incrementalRefresh, setLatestRegistry } from "../explorer.js";
import { generateScenarioSuggestions, generateStarterSidecar } from "../generator.js";
import { generateRenderSchemaFromSidecar } from "../render-schema.js";
import {
  getWorkspaceRoot,
  loadJsonFile,
  scanWorkspaceComponents,
  writeGeneratedSidecar,
  writeRegistryArtifact,
  writeRenderSchemaArtifact,
  writeSuggestionsArtifact,
} from "../scanner.js";
import { auditWorkspaceReliability } from "../reliability.js";
import { markEnd, markStart } from "../perf.js";
import { setCachedRegistry, getCachedRegistry } from "../extension/state.js";
import type { ComponentScenarioFile } from "scenario-core";
import type { PreviewRegistryFile } from "../types.js";
import type { ScenarioExplorerProvider } from "../explorer.js";

export async function initializeWorkspace(
  provider: ScenarioExplorerProvider,
  useIncremental = false,
): Promise<void> {
  try {
    markStart("initializeWorkspace");
    let registry: PreviewRegistryFile;

    if (useIncremental && getCachedRegistry()) {
      const changedFiles = drainPendingChangedFiles();
      registry = await incrementalRefresh(changedFiles, getCachedRegistry()!);
    } else {
      registry = await buildWorkspaceArtifacts();
    }

    setCachedRegistry(registry);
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

export async function buildRegistry(): Promise<void> {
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

export async function generateSuggestions(): Promise<void> {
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

export async function generateStarterSidecars(): Promise<void> {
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
      await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(writtenPaths[0]));
    }
  });
}

export async function generateRenderSchema(): Promise<void> {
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

  if (!sidecarPick) return;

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

  if (!scenarioPick) return;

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

export async function auditRepoReliability(): Promise<void> {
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

export async function generateBriefForFirstSchema(componentId: string): Promise<void> {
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
}
