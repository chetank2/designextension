import path from "node:path";
import * as vscode from "vscode";
import { normalizeSchema } from "ui-schema";
import { generateImplementationBrief } from "../brief.js";
import { getCanvasHtml } from "../canvas-html.js";
import { computeRenderSchemaEdits } from "../canvas-utils.js";
import {
  getWorkspaceRoot,
  loadJsonFile,
  writeImplementationBriefArtifact,
  writeRenderEditsArtifact,
} from "../scanner.js";
import type { RenderSchemaEditsFile, UISchemaDocument } from "../types.js";

type WebviewMessage =
  | { type: "ready" }
  | { type: "save-schema"; document: UISchemaDocument }
  | { type: "generate-brief"; document: UISchemaDocument }
  | { type: "copy-brief"; document: UISchemaDocument }
  | { type: "normalize-document"; document: UISchemaDocument };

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
      panel.webview.postMessage({
        type: "load-document",
        document: currentDocument,
        designDocument: designDoc,
      });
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
