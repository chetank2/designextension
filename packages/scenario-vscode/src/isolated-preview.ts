import path from "node:path";
import * as vscode from "vscode";
import type { ComponentScenarioFile, PropSchema } from "scenario-core";
import { sourceCache } from "./source-cache.js";
import { classifyProp, inferPropValueFromSource, inferPropWithMetadata } from "./mock-inference.js";
import type { PropCategory } from "./mock-inference.js";
import {
  buildPreviewDiagnosticsHtml,
  generateIsolatedPreviewHarness,
  PREVIEW_GENERATOR_VERSION,
} from "./preview-harness.js";
import { buildScenarioPreviewUrl, ensurePreviewBaseUrl } from "./preview/config.js";
import { getPreviewUrlPlaceholder } from "./preview/resolve-url.js";
import { getWorkspaceRoot, loadJsonFile } from "./scanner.js";
import type { PreviewReadinessStatus } from "./types.js";

type PreviewReason = {
  category: "missing" | "object" | "unknown";
  message: string;
};

export interface PreviewDiagnostic {
  prop: string;
  category: PropCategory;
  status: "provided" | "inferred" | "stubbed" | "missing";
  detail: string;
}

export interface PreviewReadinessAssessment {
  status: PreviewReadinessStatus;
  reasons: PreviewReason[];
  stubbedProps: string[];
  diagnostics: PreviewDiagnostic[];
}

export function assessPreviewReadiness(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText?: string,
  propSchema?: PropSchema,
): PreviewReadinessAssessment {
  const scenario = sidecar.scenarios.find((entry) => entry.scenarioName === scenarioName);
  if (!scenario) {
    return {
      status: "blocked-invalid-data",
      reasons: [{
        category: "missing",
        message: "The selected scenario could not be found in the sidecar.",
      }],
      stubbedProps: [],
      diagnostics: [],
    };
  }

  const mergedProps = {
    ...scenario.conditions,
    ...scenario.props,
  } as Record<string, unknown>;
  const mockData = scenario.mockData ?? {};

  const reasons: PreviewReason[] = [];
  const stubbedProps: string[] = [];
  const diagnostics: PreviewDiagnostic[] = [];

  for (const [propName, field] of Object.entries(propSchema ?? sidecar.propSchema)) {
    const isCallbackLike = /^on[A-Z]/.test(propName);
    const hasExplicitValue = propName in mergedProps || propName in mockData;
    const category = classifyProp(propName, field);

    if (!field.required) {
      if (hasExplicitValue) {
        diagnostics.push({
          prop: propName,
          category,
          status: "provided",
          detail: `Optional prop "${propName}" has an explicit value.`,
        });
      }
      continue;
    }

    if (hasExplicitValue) {
      diagnostics.push({
        prop: propName,
        category,
        status: "provided",
        detail: `Required prop "${propName}" has an explicit value.`,
      });
      continue;
    }

    if (isCallbackLike) {
      stubbedProps.push(propName);
      diagnostics.push({
        prop: propName,
        category: "callback",
        status: "stubbed",
        detail: `Callback prop "${propName}" will be stubbed with a no-op function.`,
      });
      continue;
    }

    // Try rich inference
    if (sourceText) {
      const inference = inferPropWithMetadata(sourceText, propName, field);
      if (inference && inference.value !== undefined) {
        diagnostics.push({
          prop: propName,
          category,
          status: "inferred",
          detail: inference.reason,
        });
        continue;
      }
    }

    if (field.type === "object") {
      const inferredValue = sourceText ? inferPropValueFromSource(sourceText, propName, field) : undefined;
      if (inferredValue && typeof inferredValue === "object") {
        diagnostics.push({
          prop: propName,
          category,
          status: "inferred",
          detail: `Object prop "${propName}" shape inferred from source analysis.`,
        });
        continue;
      }
      reasons.push({
        category: "object",
        message: `Required object prop "${propName}" has no explicit scenario value and no inferable source shape.`,
      });
      diagnostics.push({
        prop: propName,
        category,
        status: "missing",
        detail: `Required object prop "${propName}" has no explicit scenario value and no inferable source shape.`,
      });
      continue;
    }

    if (field.type === "unknown") {
      const inferredValue = sourceText ? inferPropValueFromSource(sourceText, propName, field) : undefined;
      if (inferredValue !== undefined) {
        diagnostics.push({
          prop: propName,
          category,
          status: "inferred",
          detail: `Prop "${propName}" value inferred from source analysis.`,
        });
        continue;
      }
      reasons.push({
        category: "unknown",
        message: `Required prop "${propName}" has unknown shape and cannot be previewed safely with a stub.`,
      });
      diagnostics.push({
        prop: propName,
        category,
        status: "missing",
        detail: `Required prop "${propName}" has unknown shape and cannot be previewed safely with a stub.`,
      });
      continue;
    }

    // Other required props (string, number, boolean, enum, array) can be stubbed
    diagnostics.push({
      prop: propName,
      category,
      status: "stubbed",
      detail: `Required prop "${propName}" (type: ${field.type}) will use a safe default.`,
    });
  }

  if (reasons.length > 0) {
    return {
      status: "blocked-invalid-data",
      reasons,
      stubbedProps,
      diagnostics,
    };
  }

  return {
    status: stubbedProps.length > 0 ? "ready-with-stubs" : "ready",
    reasons: [],
    stubbedProps,
    diagnostics,
  };
}

export function assessPreviewInput(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText?: string,
): { status: "ok" } | { status: "blocked"; reasons: PreviewReason[] } {
  const assessment = assessPreviewReadiness(sidecar, scenarioName, sourceText);
  return assessment.status.startsWith("blocked")
    ? { status: "blocked", reasons: assessment.reasons }
    : { status: "ok" };
}

export async function openIsolatedPreview(
  context: vscode.ExtensionContext,
  openPanel: (
    context: vscode.ExtensionContext,
    url?: string,
    schemaPath?: string,
    sidecarPath?: string,
    scenarioName?: string,
  ) => Promise<void>,
  input?: { sidecarPath: string; scenarioName: string },
): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();
  let sidecarPath = input?.sidecarPath;
  let scenarioName = input?.scenarioName;

  if (!sidecarPath || !scenarioName) {
    const sidecarUris = await vscode.workspace.findFiles(
      ".scenario/sidecars/*.scenario.json",
      "**/{node_modules,dist,build,.git}/**",
    );

    if (sidecarUris.length === 0) {
      void vscode.window.showErrorMessage(
        "No sidecar files found in .scenario/sidecars. Generate or add a sidecar first.",
      );
      return;
    }

    const sidecarPick = await vscode.window.showQuickPick(
      sidecarUris.map((uri) => ({
        label: path.basename(uri.fsPath),
        description: path.relative(workspaceRoot, uri.fsPath),
        uri,
      })).sort((left, right) => left.label.localeCompare(right.label)),
      { title: "Select a sidecar for isolated preview" },
    );

    if (!sidecarPick) {
      return;
    }

    sidecarPath = sidecarPick.uri.fsPath;
    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    const scenarioPick = await vscode.window.showQuickPick(
      sidecar.scenarios.map((scenario) => ({
        label: scenario.scenarioName,
        description: scenario.description,
      })),
      { title: `Select a scenario for ${sidecar.componentId}` },
    );

    if (!scenarioPick) {
      return;
    }

    scenarioName = scenarioPick.label;
  }

  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
  const componentPath = path.resolve(workspaceRoot, sidecar.filePath);
  const componentSource = await sourceCache.getSource(componentPath).catch(() => "");
  const previewAssessment = assessPreviewInput(sidecar, scenarioName, componentSource);
  if (previewAssessment.status !== "ok") {
    const panel = vscode.window.createWebviewPanel(
      "scenarioPreviewDiagnostics",
      `Preview Blocked: ${sidecar.componentId}`,
      vscode.ViewColumn.Beside,
      { enableScripts: true },
    );

    const fullAssessment = assessPreviewReadiness(sidecar, scenarioName, componentSource);
    panel.webview.html = buildPreviewDiagnosticsHtml({
      componentId: sidecar.componentId,
      scenarioName,
      reasons: previewAssessment.reasons.map((reason) => reason.message),
      sidecarPath,
      diagnostics: fullAssessment.diagnostics,
    });
    return;
  }

  await generateIsolatedPreviewHarness({
    workspaceRoot,
    sidecarPath,
    scenarioName,
  });
  const previewBaseUrl = await ensurePreviewBaseUrl(workspaceRoot, {
    title: "Connect local app preview",
    prompt: "Run the project locally, then enter the full URL where it is available. Scenario Tools will load the isolated preview shell from this app host.",
    placeHolder: getPreviewUrlPlaceholder(),
  });
  if (!previewBaseUrl) {
    return;
  }

  const schemaPath = path.join(
    workspaceRoot,
    ".scenario",
    "render-schema",
    `${sidecar.componentId}.${scenarioName}.render-schema.json`,
  );

  await openPanel(
    context,
    buildScenarioPreviewUrl(previewBaseUrl, PREVIEW_GENERATOR_VERSION, scenarioName),
    schemaPath,
    sidecarPath,
    scenarioName,
  );
}
