import path from "node:path";
import * as vscode from "vscode";
import type { ComponentScenarioFile, InteractionState } from "scenario-core";
import {
  createVariantFromScenario,
  createInteractionVariant,
  duplicateScenario,
  deleteScenario,
  renameVariant,
  updateScenario,
} from "scenario-core";
import { normalizeSchema } from "ui-schema";
import { computeVariantConfidence, deriveAxisConfig } from "../canvas-utils.js";
import { classifyFidelity } from "../fidelity-contract.js";
import { getComponentCanvasHtml } from "../component-canvas-html.js";
import { generateRenderSchemaFromSidecar } from "../render-schema.js";
import {
  loadRuntimeCaptureArtifact,
  loadRuntimeCaptureErrorArtifact,
  mapRuntimeCaptureToUISchema,
  saveRuntimeCaptureErrorArtifact,
} from "../runtime-capture.js";
import { generateIsolatedPreviewHarness, PREVIEW_GENERATOR_VERSION } from "../preview-harness.js";
import { buildScenarioPreviewUrl, ensurePreviewBaseUrl } from "../preview/config.js";
import { getPreviewUrlPlaceholder } from "../preview/resolve-url.js";
import { sanitizeSidecarProps } from "../mock-inference.js";
import { scanWorkspaceTokens } from "../token-scanner.js";
import {
  applyDesignOverridesToSchema,
  computeDesignOverrides,
} from "../variant-overrides.js";
import { generatePatchIntent } from "../writeback.js";
import { generateWritebackBrief } from "../writeback-brief.js";
import { applyDeterministicChanges } from "../writeback-codemod.js";
import {
  getWorkspaceRoot,
  loadJsonFile,
  writePatchIntentArtifact,
  writeWritebackBriefArtifact,
  writeRenderSchemaArtifact,
} from "../scanner.js";
import type {
  ComponentCanvasDocument,
  ComponentCanvasVariant,
  PatchIntentFile,
  PreviewRegistryFile,
  WritebackChange,
  WritebackReviewState,
  WritebackStatus,
  UISchemaDocument,
} from "../types.js";

type ComponentWebviewMessage =
  | { type: "ready" }
  | { type: "preview-scenario-changed"; scenarioName: string }
  | { type: "preview-bridge-ready"; scenarioName?: string; requestId?: string }
  | {
    type: "runtime-pipeline-event";
    scenarioName?: string;
    requestId?: string;
    runtimeState: ComponentCanvasVariant["runtimeState"];
    failure?: "bridge-not-ready" | "capture-timeout" | "preview-load-failed" | "bridge-error";
    message?: string;
  }
  | { type: "switch-page"; componentId: string; sidecarPath: string }
  | { type: "open-external"; url: string }
  | {
    type: "captured-props";
    captured: Record<string, unknown>;
    runtimeCapture?: Record<string, unknown>;
    scenarioName?: string | null;
    requestId?: string;
  }
  | { type: "capture-error"; message: string }
  | { type: "open-live-preview" }
  | { type: "edit-mock-data"; componentId: string }
  | { type: "generate-brief"; componentId: string }
  | { type: "add-variant"; source: string | null }
  | { type: "duplicate-variant"; scenarioName: string }
  | { type: "delete-variant"; scenarioName: string }
  | { type: "rename-variant"; scenarioName: string; newLabel: string }
  | { type: "add-interaction-variant"; scenarioName: string; state: string }
  | { type: "save-variant"; scenarioName: string; schema: UISchemaDocument }
  | { type: "save-as-new-variant"; sourceScenarioName: string; newLabel: string; schema: UISchemaDocument }
  | { type: "export-change-brief"; scenarioName: string; schema: UISchemaDocument }
  | { type: "apply-safe-changes"; scenarioName: string; schema: UISchemaDocument }
  | { type: "sync-to-code"; scenarioName: string; schema: UISchemaDocument }
  | { type: "send-to-ai"; scenarioName: string }
  | { type: "copy-ai-brief"; scenarioName: string }
  | { type: "open-change-brief"; scenarioName: string }
  | { type: "open-patch-intent"; scenarioName: string };

interface VariantBuildResult {
  variants: ComponentCanvasVariant[];
  generationWarnings: string[];
}

interface ComponentCanvasSession {
  sidecarPath: string;
  componentId: string;
  variants: ComponentCanvasVariant[];
  previewScenarioName?: string;
  previewBaseUrl: string;
}

interface ComponentCanvasCallbacks {
  onOpenLivePreview?: () => void;
  onEditMockData?: (componentId: string) => void;
  onGenerateBrief?: (componentId: string) => void;
}

async function reloadCanvasDocument(
  panel: vscode.WebviewPanel,
  session: ComponentCanvasSession,
  workspaceRoot: string,
  selectVariant?: string,
): Promise<void> {
  const sidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
  const propSchema = sidecar.propSchema;
  const result = await buildComponentCanvasVariants(workspaceRoot, session.sidecarPath, sidecar, true);
  const tokenCollection = await scanWorkspaceTokens(workspaceRoot);
  const axisConfig = deriveAxisConfig(propSchema, sidecar.scenarios);
  const variantDrivers = Object.entries(propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);

  session.variants = result.variants;
  session.componentId = sidecar.componentId;

  const canvasDoc: ComponentCanvasDocument = {
    componentId: sidecar.componentId,
    filePath: sidecar.filePath,
    propSchema: propSchema,
    variantDrivers,
    variants: result.variants,
    axisConfig,
    generationWarnings: result.generationWarnings,
    tokens: tokenCollection.tokens,
  };

  await panel.webview.postMessage({ type: "update-document", document: canvasDoc, selectVariant });
}

export async function buildComponentCanvasVariants(
  workspaceRoot: string,
  sidecarPath: string,
  sidecar: ComponentScenarioFile,
  writeArtifacts: boolean,
): Promise<VariantBuildResult> {
  const variants: ComponentCanvasVariant[] = [];
  const generationWarnings: string[] = [];
  const propSchema = sidecar.propSchema;

  for (const scenario of sidecar.scenarios) {
    try {
      const sourceSchema = await generateRenderSchemaFromSidecar({
        workspaceRoot,
        sidecarPath,
        scenarioName: scenario.scenarioName,
      });
      const schemaWithOverrides = applyDesignOverridesToSchema(sourceSchema, scenario.designOverrides);
      const runtimeCapture = await loadRuntimeCaptureArtifact(
        workspaceRoot,
        sidecar.componentId,
        scenario.scenarioName,
      );
      const runtimeError = await loadRuntimeCaptureErrorArtifact(
        workspaceRoot,
        sidecar.componentId,
        scenario.scenarioName,
      );
      const runtimeSchema = runtimeCapture
        ? mapRuntimeCaptureToUISchema({
          componentId: sidecar.componentId,
          sourceFile: sidecar.filePath,
          scenarioName: scenario.scenarioName,
          artifact: runtimeCapture,
        })
        : undefined;
      const activeSchema = runtimeSchema ?? schemaWithOverrides;
      if (writeArtifacts) {
        await writeRenderSchemaArtifact(
          workspaceRoot,
          `${sidecar.componentId}.${scenario.scenarioName}.render-schema.json`,
          activeSchema,
        );
      }
      const designSchema = normalizeSchema(activeSchema);
      const fidelity = classifyFidelity({
        schemaSource: activeSchema.meta?.schemaSource,
        fidelityScore: activeSchema.meta?.fidelityScore,
        propSchemaStale: activeSchema.meta?.propSchemaStale ?? false,
      });
      variants.push({
        scenarioName: scenario.scenarioName,
        description: scenario.description,
        mergedProps: sanitizeSidecarProps({ ...scenario.conditions, ...scenario.props }, propSchema),
        schema: activeSchema,
        baseSchema: runtimeSchema ?? sourceSchema,
        designSchema,
        confidence: computeVariantConfidence({
          scenarioName: scenario.scenarioName,
          description: scenario.description,
          mergedProps: sanitizeSidecarProps({ ...scenario.conditions, ...scenario.props }, propSchema),
          schema: activeSchema,
          designSchema,
          confidence: "unknown",
        }),
        schemaSource: activeSchema.meta?.schemaSource ?? (runtimeSchema ? "runtime" : "source-fallback"),
        fidelityScore: activeSchema.meta?.fidelityScore,
        fidelityWarnings: activeSchema.meta?.fidelityWarnings,
        trustLevel: fidelity.trustLevel,
        trustLabel: fidelity.label,
        runtimeState: runtimeCapture ? "capture-saved" : (runtimeError ? "failed" : "idle"),
        captureError: runtimeError?.message,
        lastCaptureAt: runtimeCapture?.generatedAt ?? runtimeError?.generatedAt,
        runtimeArtifactPath: runtimeCapture
          ? path.join(
            workspaceRoot,
            ".scenario",
            "runtime-capture",
            `${sidecar.componentId.replace(/[^a-zA-Z0-9._-]+/g, "_")}.${scenario.scenarioName.replace(/[^a-zA-Z0-9._-]+/g, "_")}.runtime-capture.json`,
          )
          : undefined,
        variantLabel: scenario.variantLabel,
        variantGroup: scenario.variantGroup,
        interactionState: scenario.interactionState,
        linkedBaseVariant: scenario.linkedBaseVariant,
        breakpoint: scenario.breakpoint,
        variantSource: scenario.variantSource,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      generationWarnings.push(
        `${scenario.scenarioName}: ${message || "Failed to generate render schema."}`,
      );
    }
  }

  return { variants, generationWarnings };
}

export function buildVariantGenerationMessage(
  componentId: string,
  variantsGenerated: number,
  totalScenarios: number,
  generationWarnings: string[],
): string | undefined {
  if (generationWarnings.length === 0) {
    return undefined;
  }

  const summary =
    `Generated ${variantsGenerated}/${totalScenarios} variants for ${componentId}. ` +
    `${generationWarnings.length} scenario(s) failed.`;
  const details = generationWarnings.slice(0, 3).join(" ");
  return details ? `${summary} ${details}` : summary;
}

async function mutateSidecarAndReload(
  panel: vscode.WebviewPanel,
  session: ComponentCanvasSession,
  workspaceRoot: string,
  previewUrl: string,
  mutate: (file: ComponentScenarioFile) => ComponentScenarioFile,
  selectVariantFn?: (before: ComponentScenarioFile, after: ComponentScenarioFile) => string | undefined,
): Promise<void> {
  const sidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
  const updated = mutate(sidecar);
  const selectVariant = selectVariantFn?.(sidecar, updated);

  await vscode.workspace.fs.writeFile(
    vscode.Uri.file(session.sidecarPath),
    Buffer.from(`${JSON.stringify(updated, null, 2)}\n`, "utf8"),
  );

  const result = await buildComponentCanvasVariants(workspaceRoot, session.sidecarPath, updated, true);
  const tokenCollection = await scanWorkspaceTokens(workspaceRoot);
  const axisConfig = deriveAxisConfig(updated.propSchema, updated.scenarios);
  const variantDrivers = Object.entries(updated.propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);

  const canvasDoc: ComponentCanvasDocument = {
    componentId: updated.componentId,
    filePath: updated.filePath,
    propSchema: updated.propSchema,
    variantDrivers,
    variants: result.variants,
    axisConfig,
    generationWarnings: result.generationWarnings,
    tokens: tokenCollection.tokens,
  };

  session.variants = result.variants;
  session.componentId = updated.componentId;

  await panel.webview.postMessage({ type: "update-document", document: canvasDoc, selectVariant });
}

async function buildPreviewUrlForScenario(
  previewBaseUrl: string,
  workspaceRoot: string,
  sidecarPath: string,
  scenarioName: string,
): Promise<string> {
  await generateIsolatedPreviewHarness({
    workspaceRoot,
    sidecarPath,
    scenarioName,
  });
  return buildScenarioPreviewUrl(previewBaseUrl, PREVIEW_GENERATOR_VERSION, scenarioName);
}

function findNewScenarioName(
  before: ComponentScenarioFile,
  after: ComponentScenarioFile,
): string | undefined {
  const beforeNames = new Set(before.scenarios.map((scenario) => scenario.scenarioName));
  return after.scenarios.find((scenario) => !beforeNames.has(scenario.scenarioName))?.scenarioName;
}

function toDesignerLabel(changeKind: string): string {
  const map: Record<string, string> = {
    text: "Text change",
    style: "Color/style change",
    layout: "Spacing/layout change",
    token: "Token change",
    asset: "Image/asset change",
    "variant-meta": "Variant data change",
    data: "Data change",
  };
  return map[changeKind] || "Change";
}

function toWritebackStatus(strategy: string): WritebackStatus {
  switch (strategy) {
    case "deterministic": return "applied-to-code";
    case "llm-recommended": return "needs-ai-help";
    case "manual-review": return "needs-manual-review";
    default: return "saved-in-variant";
  }
}

async function handleSwitchPage(
  panel: vscode.WebviewPanel,
  session: ComponentCanvasSession,
  workspaceRoot: string,
  pages: Array<{ componentId: string; sidecarPath: string }>,
  message: Extract<ComponentWebviewMessage, { type: "switch-page" }>,
): Promise<void> {
  const newSidecar = await loadJsonFile<ComponentScenarioFile>(message.sidecarPath);
  const result = await buildComponentCanvasVariants(
    workspaceRoot,
    message.sidecarPath,
    newSidecar,
    false,
  );
  const newAxisConfig = deriveAxisConfig(newSidecar.propSchema, newSidecar.scenarios);
  const newDrivers = Object.entries(newSidecar.propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);

  if (result.variants.length === 0) {
    throw new Error(
      `No render schemas could be generated.${result.generationWarnings.length > 0 ? ` ${result.generationWarnings[0]}` : ""}`,
    );
  }

  const newDoc: ComponentCanvasDocument = {
    componentId: newSidecar.componentId,
    filePath: newSidecar.filePath,
    propSchema: newSidecar.propSchema,
    variantDrivers: newDrivers,
    variants: result.variants,
    axisConfig: newAxisConfig,
    generationWarnings: result.generationWarnings,
    tokens: (await scanWorkspaceTokens(workspaceRoot)).tokens,
  };

  const warningMessage = buildVariantGenerationMessage(
    newSidecar.componentId,
    result.variants.length,
    newSidecar.scenarios.length,
    result.generationWarnings,
  );
  if (warningMessage) {
    void vscode.window.showWarningMessage(warningMessage);
  }

  const nextScenarioName = newSidecar.scenarios[0]?.scenarioName;
  const nextPreviewUrl = nextScenarioName
    ? await buildPreviewUrlForScenario(session.previewBaseUrl, workspaceRoot, message.sidecarPath, nextScenarioName)
    : buildScenarioPreviewUrl(session.previewBaseUrl, PREVIEW_GENERATOR_VERSION);

  panel.title = `Component: ${newSidecar.componentId}`;
  panel.webview.html = getComponentCanvasHtml(newDoc, pages, nextPreviewUrl);

  session.sidecarPath = message.sidecarPath;
  session.componentId = newSidecar.componentId;
  session.variants = result.variants;
  session.previewScenarioName = nextScenarioName;
}

async function handleWritebackAction(
  panel: vscode.WebviewPanel,
  session: ComponentCanvasSession,
  workspaceRoot: string,
  previewUrl: string,
  message: Extract<ComponentWebviewMessage, { type: "apply-safe-changes" | "sync-to-code" }>,
): Promise<void> {
  const variant = session.variants.find((v) => v.scenarioName === message.scenarioName);
  if (!variant?.baseSchema) {
    void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
    return;
  }

  if (message.type === "sync-to-code") {
    const designOverrides = computeDesignOverrides(variant.baseSchema, message.schema);
    if (designOverrides && Object.keys(designOverrides).length > 0) {
      await mutateSidecarAndReload(panel, session, workspaceRoot, previewUrl, (file) =>
        updateScenario(file, message.scenarioName, {
          designOverrides: structuredClone(designOverrides) as unknown as Record<string, unknown>,
          variantSource: "manual",
        }),
        () => message.scenarioName,
      );
    }
  }

  const intent = generatePatchIntent(variant.baseSchema, message.schema, session.sidecarPath);
  if (!intent || intent.changeSet.length === 0) {
    if (message.type === "sync-to-code") {
      const state: WritebackReviewState = {
        componentId: session.componentId,
        scenarioName: message.scenarioName,
        changes: [],
        appliedCount: 0,
        skippedCount: 0,
        briefAvailable: false,
        overallStatus: "saved-in-variant",
      };
      await panel.webview.postMessage({ type: "writeback-result", state });
    } else {
      void vscode.window.showInformationMessage(`No changes to apply for ${message.scenarioName}.`);
    }
    return;
  }

  const baseName = `${intent.componentId}.${intent.scenarioName}`;
  await writePatchIntentArtifact(workspaceRoot, `${baseName}.patch-intent.json`, intent);

  const currentSidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
  const result = await applyDeterministicChanges(intent, currentSidecar, session.sidecarPath);

  if (message.type === "apply-safe-changes") {
    const appliedCount = result.applied.length;
    const skippedCount = result.skipped.length;
    const total = intent.changeSet.length;

    if (appliedCount === 0) {
      const brief = generateWritebackBrief(intent);
      const briefPath = await writeWritebackBriefArtifact(workspaceRoot, `${baseName}.change-brief.md`, brief);
      await vscode.env.clipboard.writeText(brief);
      const briefDoc = await vscode.workspace.openTextDocument(briefPath);
      await vscode.window.showTextDocument(briefDoc);
      void vscode.window.showInformationMessage(
        "No changes could be applied deterministically. Change brief copied to clipboard for Codex/Claude.",
      );
    } else {
      if (skippedCount > 0) {
        const remainingIntent: PatchIntentFile = {
          ...intent,
          changeSet: result.skipped.map((s) => s.entry),
        };
        const brief = generateWritebackBrief(remainingIntent);
        const briefPath = await writeWritebackBriefArtifact(workspaceRoot, `${baseName}.remaining-brief.md`, brief);
        await vscode.env.clipboard.writeText(brief);
        const briefDoc = await vscode.workspace.openTextDocument(briefPath);
        await vscode.window.showTextDocument(briefDoc);
      }
      void vscode.window.showInformationMessage(
        `Applied ${appliedCount}/${total} changes deterministically.` +
        (skippedCount > 0 ? " " + `${skippedCount} skipped — brief copied to clipboard.` : ""),
      );

      await mutateSidecarAndReload(panel, session, workspaceRoot, previewUrl, (file) => file, () => message.scenarioName);
    }
    return;
  }

  let briefAvailable = false;
  if (result.skipped.length > 0) {
    const remainingIntent: PatchIntentFile = {
      ...intent,
      changeSet: result.skipped.map((s) => s.entry),
    };
    const brief = generateWritebackBrief(remainingIntent);
    await writeWritebackBriefArtifact(workspaceRoot, `${baseName}.change-brief.md`, brief);
    briefAvailable = true;
  }

  const changes: WritebackChange[] = [];
  for (const entry of result.applied) {
    changes.push({
      nodeId: entry.nodeId,
      label: toDesignerLabel(entry.changeKind),
      field: entry.field,
      before: entry.before,
      after: entry.after,
      status: "applied-to-code",
      canAutoApply: true,
      reason: "Applied automatically",
    });
  }
  for (const { entry, reason } of result.skipped) {
    changes.push({
      nodeId: entry.nodeId,
      label: toDesignerLabel(entry.changeKind),
      field: entry.field,
      before: entry.before,
      after: entry.after,
      status: toWritebackStatus(entry.suggestedStrategy),
      canAutoApply: false,
      reason,
    });
  }

  const appliedCount = result.applied.length;
  const skippedCount = result.skipped.length;
  let overallStatus: WritebackStatus;
  if (appliedCount > 0 && skippedCount === 0) overallStatus = "applied-to-code";
  else if (appliedCount > 0) overallStatus = "partially-applied";
  else if (changes.some((c) => c.status === "needs-ai-help")) overallStatus = "needs-ai-help";
  else overallStatus = "needs-manual-review";

  const state: WritebackReviewState = {
    componentId: intent.componentId,
    scenarioName: message.scenarioName,
    changes,
    appliedCount,
    skippedCount,
    briefAvailable,
    overallStatus,
  };

  await panel.webview.postMessage({ type: "writeback-result", state });
}

async function handleComponentCanvasMessage(
  panel: vscode.WebviewPanel,
  session: ComponentCanvasSession,
  workspaceRoot: string,
  previewUrl: string,
  pages: Array<{ componentId: string; sidecarPath: string }>,
  callbacks: ComponentCanvasCallbacks | undefined,
  message: ComponentWebviewMessage,
): Promise<void> {
  if (message.type === "ready") return;

  if (message.type === "preview-scenario-changed") {
    if (!message.scenarioName || session.previewScenarioName === message.scenarioName) return;
    session.previewScenarioName = message.scenarioName;
    const nextPreviewUrl = await buildPreviewUrlForScenario(
      session.previewBaseUrl,
      workspaceRoot,
      session.sidecarPath,
      message.scenarioName,
    );
    await panel.webview.postMessage({ type: "update-preview-url", url: nextPreviewUrl, scenarioName: message.scenarioName });
    await panel.webview.postMessage({
      type: "update-runtime-status",
      scenarioName: message.scenarioName,
      runtimeState: "preview-loading",
    });
    return;
  }

  if (message.type === "preview-bridge-ready") {
    await panel.webview.postMessage({
      type: "update-runtime-status",
      scenarioName: message.scenarioName ?? session.previewScenarioName,
      runtimeState: "bridge-ready",
      requestId: message.requestId,
    });
    return;
  }

  if (message.type === "runtime-pipeline-event") {
    const scenarioName = message.scenarioName ?? session.previewScenarioName;
    if (!scenarioName) return;
    if (message.runtimeState === "failed" && message.failure) {
      await saveRuntimeCaptureErrorArtifact(workspaceRoot, {
        generatedAt: new Date().toISOString(),
        componentId: session.componentId,
        scenarioName,
        failure: message.failure,
        message: message.message ?? "Runtime capture failed.",
        requestId: message.requestId,
      });
      await reloadCanvasDocument(panel, session, workspaceRoot, scenarioName);
      return;
    }
    await panel.webview.postMessage({
      type: "update-runtime-status",
      scenarioName,
      runtimeState: message.runtimeState,
      requestId: message.requestId,
      message: message.message,
    });
    return;
  }

  if (message.type === "open-external" && message.url) {
    await vscode.env.openExternal(vscode.Uri.parse(message.url));
    return;
  }
  if (message.type === "captured-props" && message.captured) {
    const { applyCapturedDataFromMessage, saveRuntimeCaptureFromMessage } = await import("../capture-bridge.js");
    const count = await applyCapturedDataFromMessage(
      message.captured as Record<string, Array<{ props: Record<string, unknown>; capturedAt: string }>>,
    );
    if (message.runtimeCapture) {
      await panel.webview.postMessage({
        type: "update-runtime-status",
        scenarioName: message.scenarioName ?? session.previewScenarioName,
        runtimeState: "capture-requested",
        requestId: message.requestId,
      });
      const saveResult = await saveRuntimeCaptureFromMessage(
        message.runtimeCapture as never,
        {
          sidecarPath: session.sidecarPath,
          scenarioName: message.scenarioName ?? undefined,
          componentId: session.componentId,
        },
        message.requestId,
      );
      if (saveResult.ok) {
        await panel.webview.postMessage({
          type: "update-runtime-status",
          scenarioName: message.scenarioName ?? session.previewScenarioName,
          runtimeState: "capture-saved",
          requestId: message.requestId,
          path: saveResult.path,
        });
      } else {
        await panel.webview.postMessage({
          type: "update-runtime-status",
          scenarioName: message.scenarioName ?? session.previewScenarioName,
          runtimeState: "failed",
          requestId: message.requestId,
          message: saveResult.message,
        });
      }
      await reloadCanvasDocument(panel, session, workspaceRoot, message.scenarioName ?? undefined);
    }
      void vscode.window.showInformationMessage(
        count > 0
        ? `Captured real props into ${count} sidecar(s). Runtime snapshot saved for this variant.`
        : "No matching component props found. Runtime snapshot was still saved if the preview bridge was loaded.",
      );
      return;
    }
  if (message.type === "capture-error") {
    void vscode.window.showWarningMessage(message.message ?? "Capture failed.");
    return;
  }
  if (message.type === "open-live-preview") {
    callbacks?.onOpenLivePreview?.();
    return;
  }
  if (message.type === "edit-mock-data") {
    callbacks?.onEditMockData?.(message.componentId);
    return;
  }
  if (message.type === "generate-brief") {
    callbacks?.onGenerateBrief?.(message.componentId);
    return;
  }
  if (message.type === "add-variant") {
    const currentSidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
    const sourceScenario = message.source || currentSidecar.scenarios[0]?.scenarioName;
    if (!sourceScenario) return;
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => createVariantFromScenario(file, sourceScenario, {}),
      (before, after) => findNewScenarioName(before, after),
    );
    return;
  }
  if (message.type === "duplicate-variant") {
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => {
        const existingNames = new Set(file.scenarios.map((s) => s.scenarioName));
        let copyName = `${message.scenarioName}_copy`;
        let counter = 2;
        while (existingNames.has(copyName)) {
          copyName = `${message.scenarioName}_copy_${counter}`;
          counter++;
        }
        return duplicateScenario(file, message.scenarioName, copyName);
      },
      (before, after) => findNewScenarioName(before, after),
    );
    return;
  }
  if (message.type === "delete-variant") {
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => deleteScenario(file, message.scenarioName),
      (before, after) => {
        const deletedIndex = before.scenarios.findIndex((s) => s.scenarioName === message.scenarioName);
        const selectIndex = Math.min(deletedIndex, after.scenarios.length - 1);
        return selectIndex >= 0 ? after.scenarios[selectIndex]?.scenarioName : undefined;
      },
    );
    return;
  }
  if (message.type === "rename-variant") {
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => renameVariant(file, message.scenarioName, message.newLabel),
      () => message.scenarioName,
    );
    return;
  }
  if (message.type === "add-interaction-variant") {
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => createInteractionVariant(file, message.scenarioName, message.state as InteractionState),
      (before, after) => findNewScenarioName(before, after),
    );
    return;
  }
  if (message.type === "save-variant") {
    const variant = session.variants.find((item) => item.scenarioName === message.scenarioName);
    if (!variant?.baseSchema) {
      void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
      return;
    }
    const designOverrides = computeDesignOverrides(variant.baseSchema, message.schema);
    const hasChanges = designOverrides && Object.keys(designOverrides).length > 0;
    if (!hasChanges) {
      void vscode.window.showInformationMessage(`No changes to save for ${message.scenarioName}.`);
      return;
    }
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) =>
        updateScenario(file, message.scenarioName, {
          designOverrides: structuredClone(designOverrides) as unknown as Record<string, unknown>,
          variantSource: "manual",
        }),
      () => message.scenarioName,
    );
    void vscode.window.showInformationMessage(`Saved variant overrides for ${message.scenarioName}.`);
    return;
  }
  if (message.type === "save-as-new-variant") {
    const sourceVariant = session.variants.find((item) => item.scenarioName === message.sourceScenarioName);
    if (!sourceVariant?.baseSchema) {
      void vscode.window.showErrorMessage(`Original schema for "${message.sourceScenarioName}" is unavailable.`);
      return;
    }
    const designOverrides = computeDesignOverrides(sourceVariant.baseSchema, message.schema);
    await mutateSidecarAndReload(
      panel,
      session,
      workspaceRoot,
      previewUrl,
      (file) => {
        const created = createVariantFromScenario(file, message.sourceScenarioName, {
          variantLabel: message.newLabel.trim() || undefined,
        });
        const newScenarioName = findNewScenarioName(file, created);
        if (!newScenarioName) {
          throw new Error("Could not resolve the new variant name after creation.");
        }
        return updateScenario(created, newScenarioName, {
          designOverrides: designOverrides
            ? (structuredClone(designOverrides) as unknown as Record<string, unknown>)
            : undefined,
          variantSource: "manual",
        });
      },
      (before, after) => findNewScenarioName(before, after),
    );
    void vscode.window.showInformationMessage(`Created new variant from ${message.sourceScenarioName}.`);
    return;
  }
  if (message.type === "export-change-brief") {
    const variant = session.variants.find((v) => v.scenarioName === message.scenarioName);
    if (!variant?.baseSchema) {
      void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
      return;
    }
    const intent = generatePatchIntent(variant.baseSchema, message.schema, session.sidecarPath);
    if (!intent || intent.changeSet.length === 0) {
      void vscode.window.showInformationMessage(`No changes to export for ${message.scenarioName}.`);
      return;
    }
    const baseName = `${intent.componentId}.${intent.scenarioName}`;
    const intentPath = await writePatchIntentArtifact(workspaceRoot, `${baseName}.patch-intent.json`, intent);
    const brief = generateWritebackBrief(intent);
    const briefPath = await writeWritebackBriefArtifact(workspaceRoot, `${baseName}.change-brief.md`, brief);

    await vscode.env.clipboard.writeText(brief);
    const briefDoc = await vscode.workspace.openTextDocument(briefPath);
    await vscode.window.showTextDocument(briefDoc);
    const intentDoc = await vscode.workspace.openTextDocument(intentPath);
    await vscode.window.showTextDocument(intentDoc, vscode.ViewColumn.Beside);

    void vscode.window.showInformationMessage(
      `Exported change brief (copied to clipboard) and patch intent for ${message.scenarioName}.`,
    );
    return;
  }
  if (message.type === "apply-safe-changes" || message.type === "sync-to-code") {
    await handleWritebackAction(panel, session, workspaceRoot, previewUrl, message);
    return;
  }
  if (message.type === "send-to-ai" || message.type === "copy-ai-brief") {
    try {
      const baseName = `${session.componentId}.${message.scenarioName}`;
      const briefDir = path.join(workspaceRoot, ".scenario", "writeback-briefs");
      const briefPath = path.join(briefDir, `${baseName}.change-brief.md`);
      const brief = await import("node:fs/promises").then((fs) => fs.readFile(briefPath, "utf8"));
      if (message.type === "copy-ai-brief") {
        await vscode.env.clipboard.writeText(brief);
        void vscode.window.showInformationMessage("Change brief copied to clipboard.");
      } else {
        await vscode.env.clipboard.writeText(brief);
        void vscode.window.showInformationMessage(
          "Change brief copied. Paste into Codex or Claude to apply the remaining changes.",
        );
      }
    } catch {
      void vscode.window.showErrorMessage("No change brief found. Run Sync to Code first.");
    }
    return;
  }
  if (message.type === "open-change-brief") {
    try {
      const baseName = `${session.componentId}.${message.scenarioName}`;
      const briefPath = path.join(workspaceRoot, ".scenario", "writeback-briefs", `${baseName}.change-brief.md`);
      const doc = await vscode.workspace.openTextDocument(briefPath);
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    } catch {
      void vscode.window.showErrorMessage("No change brief found. Run Sync to Code first.");
    }
    return;
  }
  if (message.type === "open-patch-intent") {
    try {
      const baseName = `${session.componentId}.${message.scenarioName}`;
      const intentPath = path.join(workspaceRoot, ".scenario", "patch-intents", `${baseName}.patch-intent.json`);
      const doc = await vscode.workspace.openTextDocument(intentPath);
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    } catch {
      void vscode.window.showErrorMessage("No patch intent found. Run Sync to Code first.");
    }
    return;
  }
  if (message.type === "switch-page") {
    await handleSwitchPage(panel, session, workspaceRoot, pages, message);
  }
}

export async function openComponentCanvas(
  sidecarPathArg: string,
  registryOrNull?: PreviewRegistryFile | null,
  callbacks?: ComponentCanvasCallbacks,
): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();
  const previewBaseUrl = await ensurePreviewBaseUrl(workspaceRoot, {
    title: "Connect local app preview",
    prompt: "Run the project locally, then enter the full URL where it is available. Scenario Tools will use this URL for runtime preview and capture.",
    placeHolder: getPreviewUrlPlaceholder(),
  });
  if (!previewBaseUrl) {
    void vscode.window.showWarningMessage("Component canvas needs a running local app URL before preview capture can start.");
    return;
  }
  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPathArg);
  const propSchema = sidecar.propSchema;

  const { variants, generationWarnings } = await buildComponentCanvasVariants(
    workspaceRoot,
    sidecarPathArg,
    sidecar,
    true,
  );
  const tokenCollection = await scanWorkspaceTokens(workspaceRoot);

  if (variants.length === 0) {
    void vscode.window.showErrorMessage(
      `No render schemas could be generated for ${sidecar.componentId}.${generationWarnings.length > 0 ? ` ${generationWarnings[0]}` : ""}`,
    );
    return;
  }

  if (generationWarnings.length > 0) {
    void vscode.window.showWarningMessage(
      buildVariantGenerationMessage(
        sidecar.componentId,
        variants.length,
        sidecar.scenarios.length,
        generationWarnings,
      ) ?? "",
    );
  }

  const axisConfig = deriveAxisConfig(propSchema, sidecar.scenarios);
  const variantDrivers = Object.entries(propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);

  const canvasDoc: ComponentCanvasDocument = {
    componentId: sidecar.componentId,
    filePath: sidecar.filePath,
    propSchema: propSchema,
    variantDrivers,
    variants,
    axisConfig,
    generationWarnings,
    tokens: tokenCollection.tokens,
  };

  const pages: Array<{ componentId: string; sidecarPath: string }> = [];
  if (registryOrNull) {
    for (const mod of registryOrNull.modules) {
      for (const comp of mod.components) {
        pages.push({ componentId: comp.componentId, sidecarPath: comp.sidecarPath });
      }
    }
  }
  if (!pages.some((p) => p.componentId === sidecar.componentId)) {
    pages.unshift({ componentId: sidecar.componentId, sidecarPath: sidecarPathArg });
  }

  const initialScenarioName = sidecar.scenarios[0]?.scenarioName;
  const previewUrl = initialScenarioName
    ? await buildPreviewUrlForScenario(previewBaseUrl, workspaceRoot, sidecarPathArg, initialScenarioName)
    : buildScenarioPreviewUrl(previewBaseUrl, PREVIEW_GENERATOR_VERSION);

  const panel = vscode.window.createWebviewPanel(
    "scenarioComponentCanvas",
    `Component: ${sidecar.componentId}`,
    vscode.ViewColumn.One,
    { enableScripts: true },
  );

  const session: ComponentCanvasSession = {
    sidecarPath: sidecarPathArg,
    componentId: sidecar.componentId,
    variants,
    previewScenarioName: initialScenarioName,
    previewBaseUrl,
  };

  panel.webview.onDidReceiveMessage(async (message: ComponentWebviewMessage) => {
    try {
      await handleComponentCanvasMessage(
        panel,
        session,
        workspaceRoot,
        previewUrl,
        pages,
        callbacks,
        message,
      );
    } catch (error) {
      const label = "scenarioName" in message
        ? message.scenarioName
        : ("type" in message ? message.type : "action");
      const msg = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Failed to handle ${label}: ${msg}`);
    }
  });

  panel.webview.html = getComponentCanvasHtml(canvasDoc, pages, previewUrl);
}
