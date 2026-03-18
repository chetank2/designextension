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
import { generateImplementationBrief } from "./brief.js";
import { getCanvasHtml } from "./canvas-html.js";
import {
  computeRenderSchemaEdits,
  computeVariantConfidence,
  deriveAxisConfig,
} from "./canvas-utils.js";
import { getComponentCanvasHtml } from "./component-canvas-html.js";
import { generateRenderSchemaFromSidecar } from "./render-schema.js";
import { scanWorkspaceTokens } from "./token-scanner.js";
import {
  applyDesignOverridesToSchema,
  computeDesignOverrides,
} from "./variant-overrides.js";
import { generatePatchIntent } from "./writeback.js";
import { generateWritebackBrief } from "./writeback-brief.js";
import { applyDeterministicChanges } from "./writeback-codemod.js";
import {
  getWorkspaceRoot,
  loadJsonFile,
  writeImplementationBriefArtifact,
  writePatchIntentArtifact,
  writeWritebackBriefArtifact,
  writeRenderEditsArtifact,
  writeRenderSchemaArtifact,
} from "./scanner.js";
import type {
  ComponentCanvasDocument,
  ComponentCanvasVariant,
  PatchIntentFile,
  PreviewRegistryFile,
  RenderSchemaEditsFile,
  UISchemaDocument,
  WritebackChange,
  WritebackReviewState,
  WritebackStatus,
} from "./types.js";

type WebviewMessage =
  | { type: "ready" }
  | { type: "save-schema"; document: UISchemaDocument }
  | { type: "generate-brief"; document: UISchemaDocument }
  | { type: "copy-brief"; document: UISchemaDocument }
  | { type: "normalize-document"; document: UISchemaDocument };

type ComponentWebviewMessage =
  | { type: "ready" }
  | { type: "switch-page"; componentId: string; sidecarPath: string }
  | { type: "open-external"; url: string }
  | { type: "captured-props"; captured: Record<string, unknown> }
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

export async function buildComponentCanvasVariants(
  workspaceRoot: string,
  sidecarPath: string,
  sidecar: ComponentScenarioFile,
  writeArtifacts: boolean,
): Promise<VariantBuildResult> {
  const variants: ComponentCanvasVariant[] = [];
  const generationWarnings: string[] = [];

  for (const scenario of sidecar.scenarios) {
    try {
      const schema = await generateRenderSchemaFromSidecar({
        workspaceRoot,
        sidecarPath,
        scenarioName: scenario.scenarioName,
      });
      const schemaWithOverrides = applyDesignOverridesToSchema(schema, scenario.designOverrides);
      if (writeArtifacts) {
        await writeRenderSchemaArtifact(
          workspaceRoot,
          `${sidecar.componentId}.${scenario.scenarioName}.render-schema.json`,
          schemaWithOverrides,
        );
      }
      const designSchema = normalizeSchema(schemaWithOverrides);
      variants.push({
        scenarioName: scenario.scenarioName,
        description: scenario.description,
        mergedProps: { ...scenario.conditions, ...scenario.props },
        schema: schemaWithOverrides,
        baseSchema: schema,
        designSchema,
        confidence: computeVariantConfidence({
          scenarioName: scenario.scenarioName,
          description: scenario.description,
          mergedProps: { ...scenario.conditions, ...scenario.props },
          schema: schemaWithOverrides,
          designSchema,
          confidence: "unknown",
        }),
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

function buildEditsFile(
  schemaPath: string,
  original: UISchemaDocument,
  current: UISchemaDocument,
): RenderSchemaEditsFile {
  return {
    generatedAt: new Date().toISOString(),
    componentId: current.componentId,
    sourceFile: current.sourceFile,
    scenarioName: current.scenarioName,
    schemaPath,
    changes: computeRenderSchemaEdits(original, current),
  };
}

async function pickSchemaFile(): Promise<string | undefined> {
  const uri = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { JSON: ["json"] },
    openLabel: "Open render schema",
  });

  return uri?.[0]?.fsPath;
}

export async function openRenderSchemaCanvas(schemaPathArg?: string): Promise<void> {
  const schemaPath = schemaPathArg ?? await pickSchemaFile();
  if (!schemaPath) {
    return;
  }

  const originalDocument = await loadJsonFile<UISchemaDocument>(schemaPath);
  let currentDocument = structuredClone(originalDocument);
  const designDoc = normalizeSchema(originalDocument);

  const panel = vscode.window.createWebviewPanel(
    "scenarioRenderSchemaCanvas",
    `Render Schema: ${originalDocument.componentId}`,
    vscode.ViewColumn.One,
    { enableScripts: true },
  );

  panel.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
    if (message.type === "ready") {
      panel.webview.postMessage({ type: "load-document", document: currentDocument, designDocument: designDoc });
      return;
    }

    if (message.type === "normalize-document") {
      currentDocument = message.document;
      panel.webview.postMessage({
        type: "load-design-document",
        designDocument: normalizeSchema(currentDocument),
      });
      return;
    }

    if (message.type === "save-schema") {
      currentDocument = message.document;
      await vscode.workspace.fs.writeFile(
        vscode.Uri.file(schemaPath),
        Buffer.from(`${JSON.stringify(currentDocument, null, 2)}\n`, "utf8"),
      );
      void vscode.window.showInformationMessage(`Saved render schema: ${path.basename(schemaPath)}`);
      return;
    }

    if (message.type === "generate-brief" || message.type === "copy-brief") {
      currentDocument = message.document;
      const workspaceRoot = await getWorkspaceRoot();
      const editsFile = buildEditsFile(schemaPath, originalDocument, currentDocument);
      const schemaBaseName = path.basename(schemaPath, ".json");
      const editsPath = await writeRenderEditsArtifact(
        workspaceRoot,
        `${schemaBaseName}.edits.json`,
        editsFile,
      );
      const brief = generateImplementationBrief({
        ...editsFile,
        schemaPath,
      });
      const briefPath = await writeImplementationBriefArtifact(
        workspaceRoot,
        `${schemaBaseName}.implementation-brief.md`,
        brief,
      );

      if (message.type === "copy-brief") {
        await vscode.env.clipboard.writeText(brief);
        void vscode.window.showInformationMessage(
          `Copied implementation brief. Saved edits to ${path.basename(editsPath)}.`,
        );
      } else {
        const doc = await vscode.workspace.openTextDocument(briefPath);
        await vscode.window.showTextDocument(doc);
      }
    }
  });

  panel.webview.html = getCanvasHtml();
}

/* ── Variant mutation helpers ── */

async function mutateSidecarAndReload(
  panel: vscode.WebviewPanel,
  session: { sidecarPath: string; componentId: string; variants: ComponentCanvasVariant[] },
  workspaceRoot: string,
  pages: Array<{ componentId: string; sidecarPath: string }>,
  previewUrl: string,
  mutate: (file: ComponentScenarioFile) => ComponentScenarioFile,
  selectVariantFn?: (before: ComponentScenarioFile, after: ComponentScenarioFile) => string | undefined,
): Promise<void> {
  const sidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
  const updated = mutate(sidecar);
  const selectVariant = selectVariantFn?.(sidecar, updated);

  // Write updated sidecar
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

  // Update session with fresh variants
  session.variants = result.variants;
  session.componentId = updated.componentId;

  await panel.webview.postMessage({ type: "update-document", document: canvasDoc, selectVariant });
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

/* ── Component Canvas (variant matrix editor) ── */

export async function openComponentCanvas(
  sidecarPathArg: string,
  registryOrNull?: PreviewRegistryFile | null,
  callbacks?: {
    onOpenLivePreview?: () => void;
    onEditMockData?: (componentId: string) => void;
    onGenerateBrief?: (componentId: string) => void;
  },
): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();
  const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPathArg);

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

  const axisConfig = deriveAxisConfig(sidecar.propSchema, sidecar.scenarios);
  const variantDrivers = Object.entries(sidecar.propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);

  const canvasDoc: ComponentCanvasDocument = {
    componentId: sidecar.componentId,
    filePath: sidecar.filePath,
    propSchema: sidecar.propSchema,
    variantDrivers,
    variants,
    axisConfig,
    generationWarnings,
    tokens: tokenCollection.tokens,
  };

  // Build pages list from registry if available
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

  // Resolve preview URL from preview config or default
  const previewUrl = `http://localhost:5173/scenario-preview.html?scenarioToolsVersion=0.2.25&t=${Date.now()}`;

  const panel = vscode.window.createWebviewPanel(
    "scenarioComponentCanvas",
    `Component: ${sidecar.componentId}`,
    vscode.ViewColumn.One,
    { enableScripts: true },
  );

  // Mutable session state — updated on switch-page, used by all handlers
  const session = {
    sidecarPath: sidecarPathArg,
    componentId: sidecar.componentId,
    variants: variants,
  };

  panel.webview.onDidReceiveMessage(async (message: ComponentWebviewMessage) => {
    if (message.type === "ready") {
      // HTML already has the initial data inlined
      return;
    }
    if (message.type === "open-external" && message.url) {
      await vscode.env.openExternal(vscode.Uri.parse(message.url));
      return;
    }
    if (message.type === "captured-props" && message.captured) {
      const { applyCapturedDataFromMessage } = await import("./capture-bridge.js");
      const count = await applyCapturedDataFromMessage(
        message.captured as Record<string, Array<{ props: Record<string, unknown>; capturedAt: string }>>,
      );
      void vscode.window.showInformationMessage(
        count > 0
          ? `Captured real props into ${count} sidecar(s).`
          : "No matching component props found.",
      );
      return;
    }
    if (message.type === "capture-error") {
      void vscode.window.showWarningMessage((message as { message: string }).message ?? "Capture failed.");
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
      try {
        const currentSidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
        const sourceScenario = message.source || currentSidecar.scenarios[0]?.scenarioName;
        if (!sourceScenario) return;
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
          createVariantFromScenario(file, sourceScenario, {}),
          (before, after) => findNewScenarioName(before, after),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to add variant: ${msg}`);
      }
      return;
    }
    if (message.type === "duplicate-variant") {
      try {
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) => {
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
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to duplicate variant: ${msg}`);
      }
      return;
    }
    if (message.type === "delete-variant") {
      try {
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
          deleteScenario(file, message.scenarioName),
          (before, after) => {
            const deletedIndex = before.scenarios.findIndex((s) => s.scenarioName === message.scenarioName);
            const selectIndex = Math.min(deletedIndex, after.scenarios.length - 1);
            return selectIndex >= 0 ? after.scenarios[selectIndex]?.scenarioName : undefined;
          },
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to delete variant: ${msg}`);
      }
      return;
    }
    if (message.type === "rename-variant") {
      try {
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
          renameVariant(file, message.scenarioName, message.newLabel),
          () => message.scenarioName,
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to rename variant: ${msg}`);
      }
      return;
    }
    if (message.type === "add-interaction-variant") {
      try {
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
          createInteractionVariant(file, message.scenarioName, message.state as InteractionState),
          (before, after) => findNewScenarioName(before, after),
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to add state variant: ${msg}`);
      }
      return;
    }
    if (message.type === "save-variant") {
      try {
        const variant = session.variants.find((item) => item.scenarioName === message.scenarioName);
        if (!variant?.baseSchema) {
          void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
          return;
        }
        // variant.baseSchema = the un-overridden schema from the last rebuild
        // message.schema = the user's edited version from the webview
        // The diff captures what the user changed since the last save/rebuild
        const designOverrides = computeDesignOverrides(variant.baseSchema, message.schema);
        const hasChanges = designOverrides && Object.keys(designOverrides).length > 0;
        if (!hasChanges) {
          void vscode.window.showInformationMessage(`No changes to save for ${message.scenarioName}.`);
          return;
        }
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
          updateScenario(file, message.scenarioName, {
            designOverrides: structuredClone(designOverrides) as unknown as Record<string, unknown>,
            variantSource: "manual",
          }),
          () => message.scenarioName,
        );
        void vscode.window.showInformationMessage(`Saved variant overrides for ${message.scenarioName}.`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to save variant: ${msg}`);
      }
      return;
    }
    if (message.type === "save-as-new-variant") {
      try {
        const sourceVariant = session.variants.find((item) => item.scenarioName === message.sourceScenarioName);
        if (!sourceVariant?.baseSchema) {
          void vscode.window.showErrorMessage(`Original schema for "${message.sourceScenarioName}" is unavailable.`);
          return;
        }
        const designOverrides = computeDesignOverrides(sourceVariant.baseSchema, message.schema);
        await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) => {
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
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to save new variant: ${msg}`);
      }
      return;
    }
    if (message.type === "export-change-brief") {
      try {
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

        // Copy brief to clipboard and open both files
        await vscode.env.clipboard.writeText(brief);
        const briefDoc = await vscode.workspace.openTextDocument(briefPath);
        await vscode.window.showTextDocument(briefDoc);
        const intentDoc = await vscode.workspace.openTextDocument(intentPath);
        await vscode.window.showTextDocument(intentDoc, vscode.ViewColumn.Beside);

        void vscode.window.showInformationMessage(
          `Exported change brief (copied to clipboard) and patch intent for ${message.scenarioName}.`,
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to export change brief: ${msg}`);
      }
      return;
    }
    if (message.type === "apply-safe-changes") {
      try {
        const variant = session.variants.find((v) => v.scenarioName === message.scenarioName);
        if (!variant?.baseSchema) {
          void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
          return;
        }
        const intent = generatePatchIntent(variant.baseSchema, message.schema, session.sidecarPath);
        if (!intent || intent.changeSet.length === 0) {
          void vscode.window.showInformationMessage(`No changes to apply for ${message.scenarioName}.`);
          return;
        }

        // Save patch intent as artifact
        const baseName = `${intent.componentId}.${intent.scenarioName}`;
        await writePatchIntentArtifact(workspaceRoot, `${baseName}.patch-intent.json`, intent);

        // Apply deterministic changes
        const sidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
        const result = await applyDeterministicChanges(intent, sidecar, session.sidecarPath);

        const appliedCount = result.applied.length;
        const skippedCount = result.skipped.length;
        const total = intent.changeSet.length;

        if (appliedCount === 0) {
          // Generate brief for remaining items
          const brief = generateWritebackBrief(intent);
          const briefPath = await writeWritebackBriefArtifact(workspaceRoot, `${baseName}.change-brief.md`, brief);
          await vscode.env.clipboard.writeText(brief);
          const briefDoc = await vscode.workspace.openTextDocument(briefPath);
          await vscode.window.showTextDocument(briefDoc);
          void vscode.window.showInformationMessage(
            `No changes could be applied deterministically. Change brief copied to clipboard for Codex/Claude.`,
          );
        } else {
          // Build brief for remaining skipped items if any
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
            (skippedCount > 0 ? ` ${skippedCount} skipped — brief copied to clipboard.` : ""),
          );

          // Reload canvas to reflect sidecar changes
          await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl,
            (file) => file, // sidecar already updated by codemod
            () => message.scenarioName,
          );
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to apply safe changes: ${msg}`);
      }
      return;
    }
    if (message.type === "sync-to-code") {
      try {
        const variant = session.variants.find((v) => v.scenarioName === message.scenarioName);
        if (!variant?.baseSchema) {
          void vscode.window.showErrorMessage(`Original schema for "${message.scenarioName}" is unavailable.`);
          return;
        }

        // First save the variant (sidecar persistence)
        const designOverrides = computeDesignOverrides(variant.baseSchema, message.schema);
        if (designOverrides && Object.keys(designOverrides).length > 0) {
          await mutateSidecarAndReload(panel, session, workspaceRoot, pages, previewUrl, (file) =>
            updateScenario(file, message.scenarioName, {
              designOverrides: structuredClone(designOverrides) as unknown as Record<string, unknown>,
              variantSource: "manual",
            }),
            () => message.scenarioName,
          );
        }

        // Generate patch intent
        const intent = generatePatchIntent(variant.baseSchema, message.schema, session.sidecarPath);
        if (!intent || intent.changeSet.length === 0) {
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
          return;
        }

        // Save artifacts
        const baseName = `${intent.componentId}.${intent.scenarioName}`;
        await writePatchIntentArtifact(workspaceRoot, `${baseName}.patch-intent.json`, intent);

        // Apply deterministic changes
        const currentSidecar = await loadJsonFile<ComponentScenarioFile>(session.sidecarPath);
        const result = await applyDeterministicChanges(intent, currentSidecar, session.sidecarPath);

        // Generate brief for remaining items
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

        // Build designer-friendly change list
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
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Sync to code failed: ${msg}`);
      }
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
          // Send to AI — copy to clipboard and show instruction
          await vscode.env.clipboard.writeText(brief);
          void vscode.window.showInformationMessage(
            "Change brief copied. Paste into Codex or Claude to apply the remaining changes.",
          );
        }
      } catch (error) {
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
      // Load a different component
      try {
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

        panel.title = `Component: ${newSidecar.componentId}`;
        // Re-generate the HTML with new data
        panel.webview.html = getComponentCanvasHtml(newDoc, pages, previewUrl);

        // Update session state so subsequent mutations target the new component
        session.sidecarPath = message.sidecarPath;
        session.componentId = newSidecar.componentId;
        session.variants = result.variants;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to switch page: ${msg}`);
      }
    }
  });

  panel.webview.html = getComponentCanvasHtml(canvasDoc, pages, previewUrl);
}

export async function generateImplementationBriefFromFile(schemaPathArg?: string): Promise<void> {
  const schemaPath = schemaPathArg ?? await pickSchemaFile();
  if (!schemaPath) {
    return;
  }

  const document = await loadJsonFile<UISchemaDocument>(schemaPath);
  const workspaceRoot = await getWorkspaceRoot();
  const editsFile = buildEditsFile(schemaPath, document, document);
  const schemaBaseName = path.basename(schemaPath, ".json");
  await writeRenderEditsArtifact(workspaceRoot, `${schemaBaseName}.edits.json`, editsFile);
  const brief = generateImplementationBrief(editsFile);
  const briefPath = await writeImplementationBriefArtifact(
    workspaceRoot,
    `${schemaBaseName}.implementation-brief.md`,
    brief,
  );
  const doc = await vscode.workspace.openTextDocument(briefPath);
  await vscode.window.showTextDocument(doc);
}
