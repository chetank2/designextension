import path from "node:path";
import * as vscode from "vscode";
import type { ComponentScenarioFile } from "scenario-core";
import { buildCaptureReview, applyCaptureReview } from "../capture-review.js";
import { buildCaptureReviewHtml } from "../capture-review-html.js";
import { getWorkspaceRoot, loadJsonFile, writeGeneratedSidecar } from "../scanner.js";

export async function reviewCapturedProps(): Promise<void> {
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

export async function editMockData(): Promise<void> {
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
