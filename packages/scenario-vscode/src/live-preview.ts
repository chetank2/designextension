import * as vscode from "vscode";
import type { ComponentScenarioFile } from "scenario-core";
import { applyCapturedDataFromMessage, saveRuntimeCaptureFromMessage } from "./capture-bridge.js";
import { loadJsonFile } from "./scanner.js";
import { ensurePreviewBaseUrl } from "./preview/config.js";
import { getPreviewUrlPlaceholder } from "./preview/resolve-url.js";

const LAST_PREVIEW_URL_KEY = "scenarioTools.lastLivePreviewUrl";

function buildLivePreviewHtml(url: string, schemaPath?: string, sidecarPath?: string, scenarioName?: string): string {
  const nonce = String(Date.now());
  const escapedUrl = url
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-src http: https:;">
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Live Preview</title>
      <style>
        :root {
          color-scheme: var(--vscode-color-scheme, dark);
          --bg: var(--vscode-editor-background, #0f172a);
          --panel: var(--vscode-sideBar-background, #111827);
          --line: var(--vscode-panel-border, #263247);
          --ink: var(--vscode-editor-foreground, #e5eefc);
          --muted: var(--vscode-descriptionForeground, #8ba0c2);
          --accent: var(--vscode-focusBorder, #4f8cff);
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
        .shell { height: 100vh; display: grid; grid-template-rows: auto 1fr; }
        .header {
          display: grid;
          gap: 10px;
          padding: 16px;
          border-bottom: 1px solid var(--line);
          background: var(--panel);
        }
        .title { font-size: 18px; font-weight: 700; }
        .sub { color: var(--muted); font-size: 12px; line-height: 1.5; }
        .toolbar {
          display: grid;
          gap: 8px;
          align-items: stretch;
        }
        .toolbar-row {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto;
          gap: 8px;
          align-items: center;
        }
        .toolbar-group {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          min-width: 0;
        }
        .toolbar-label {
          font-size: 10px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--muted);
          font-weight: 700;
        }
        .badge {
          padding: 6px 10px;
          border-radius: 999px;
          border: 1px solid var(--line);
          background: rgba(255,255,255,0.03);
          color: var(--ink);
          font-size: 11px;
        }
        .url {
          min-width: 0;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid var(--line);
          background: var(--vscode-input-background, #0b1220);
          color: var(--ink);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        button {
          border: 1px solid var(--line);
          background: var(--vscode-button-secondaryBackground, #172033);
          color: var(--ink);
          border-radius: 10px;
          padding: 10px 12px;
          cursor: pointer;
          white-space: nowrap;
        }
        button.primary {
          background: var(--vscode-button-background, #2563eb);
          border-color: var(--vscode-button-background, #1d4ed8);
          color: var(--vscode-button-foreground, #fff);
        }
        iframe {
          width: 100%;
          height: 100%;
          border: 0;
          background: white;
        }
        .status {
          position: absolute;
          inset: 0;
          display: none;
          align-items: center;
          justify-content: center;
          padding: 24px;
          text-align: center;
          color: var(--muted);
          background: linear-gradient(180deg, rgba(15,23,42,0.02), rgba(15,23,42,0.08));
        }
        .frame-wrap {
          position: relative;
          min-height: 0;
        }
        .status.show {
          display: flex;
        }
        @media (max-width: 1120px) {
          .toolbar-row { grid-template-columns: 1fr; }
        }
        @media (max-width: 760px) {
          .toolbar {
            grid-template-columns: 1fr;
          }
          .toolbar button,
          .url {
            width: 100%;
          }
        }
      </style>
    </head>
    <body>
      <div class="shell">
        <div class="header">
          <div class="title">Live Preview</div>
          <div class="sub">This panel renders the real running app URL. Use it for exact runtime visuals; use the schema canvas for editable extracted structure.</div>
          <div class="toolbar">
            <div class="toolbar-row">
              <div class="toolbar-group">
                <span class="toolbar-label">Context</span>
                <span class="badge">Live Preview</span>
                <span class="badge">${scenarioName ? scenarioName.replace(/&/g, "&amp;").replace(/</g, "&lt;") : "Runtime"}</span>
              </div>
              <div class="toolbar-group">
                <div class="url" id="url-value">${escapedUrl}</div>
              </div>
              <div class="toolbar-group">
                <span class="toolbar-label">Actions</span>
                <button class="primary" id="reload" title="Reload the preview iframe">Reload</button>
                <button id="open-external" title="Open the live preview in your browser">Open External</button>
                <button id="capture-props" title="Capture rendered component props from the running preview and write them into matching sidecars">Capture Props</button>
                <button id="open-schema" title="Open the extracted schema editor for the selected scenario">Open Schema</button>
                <button id="open-component-canvas" title="Open the component canvas for this component">Open Component Canvas</button>
              </div>
            </div>
          </div>
        </div>
        <div class="frame-wrap">
          <iframe id="preview-frame" src="${escapedUrl}" allow="clipboard-read; clipboard-write"></iframe>
          <div id="status" class="status">Loading preview…</div>
        </div>
      </div>
      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const frame = document.getElementById("preview-frame");
        const status = document.getElementById("status");
        let settled = false;

        function showStatus(message) {
          status.textContent = message;
          status.classList.add("show");
        }

        function hideStatus() {
          status.classList.remove("show");
        }

        showStatus("Loading preview…");
        const timeout = setTimeout(() => {
          if (!settled) {
            showStatus("The preview did not render inside the editor. This usually means the target page blocks iframe embedding or crashed during load. Use Open External to inspect the real page.");
          }
        }, 3000);

        frame.addEventListener("load", () => {
          settled = true;
          clearTimeout(timeout);
          hideStatus();
        });

        frame.addEventListener("error", () => {
          settled = true;
          clearTimeout(timeout);
          showStatus("The preview failed to load in the editor. Use Open External to inspect the page directly.");
        });

        document.getElementById("reload").addEventListener("click", () => {
          settled = false;
          showStatus("Reloading preview…");
          frame.src = frame.src;
        });
        document.getElementById("open-external").addEventListener("click", () => {
          vscode.postMessage({ type: "open-external", url: frame.src });
        });
        document.getElementById("open-schema").addEventListener("click", () => {
          vscode.postMessage({ type: "open-schema", schemaPath: ${JSON.stringify(schemaPath ?? null)}, sidecarPath: ${JSON.stringify(sidecarPath ?? null)}, scenarioName: ${JSON.stringify(scenarioName ?? null)} });
        });
        document.getElementById("open-component-canvas").addEventListener("click", () => {
          vscode.postMessage({ type: "open-component-canvas", sidecarPath: ${JSON.stringify(sidecarPath ?? null)} });
        });
        document.getElementById("capture-props").addEventListener("click", () => {
          try {
            frame.contentWindow.postMessage({ type: "scenario-capture-request" }, "*");
          } catch (e) {
            vscode.postMessage({ type: "capture-error", message: "Cannot reach preview iframe. The bridge may not be loaded." });
          }
        });
        window.addEventListener("message", (event) => {
          if (event.data && event.data.type === "scenario-capture-response" && event.data.captured) {
            vscode.postMessage({
              type: "captured-props",
              captured: event.data.captured,
              runtimeCapture: event.data.runtimeCapture,
              sidecarPath: ${JSON.stringify(sidecarPath ?? null)},
              scenarioName: ${JSON.stringify(scenarioName ?? null)},
            });
          }
        });
      </script>
    </body>
  </html>`;
}

export async function openLivePreview(
  context: vscode.ExtensionContext,
  url?: string,
  schemaPath?: string,
  sidecarPath?: string,
  scenarioName?: string,
): Promise<void> {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const resolvedUrl = url
    ?? (workspaceRoot ? await ensurePreviewBaseUrl(workspaceRoot, {
      title: "Set live app URL",
      prompt: "Start your app locally, then enter the base URL where the app is running.",
      placeHolder: getPreviewUrlPlaceholder(),
    }) : undefined)
    ?? context.workspaceState.get<string>(LAST_PREVIEW_URL_KEY);

  if (!resolvedUrl) {
    return;
  }

  await context.workspaceState.update(LAST_PREVIEW_URL_KEY, resolvedUrl);

  const panel = vscode.window.createWebviewPanel(
    "scenarioLivePreview",
    `Live Preview: ${resolvedUrl}`,
    vscode.ViewColumn.Beside,
    { enableScripts: true },
  );

  panel.webview.html = buildLivePreviewHtml(resolvedUrl, schemaPath, sidecarPath, scenarioName);

  panel.webview.onDidReceiveMessage(async (message: {
    type: string;
    url?: string;
    captured?: Record<string, unknown>;
    runtimeCapture?: Record<string, unknown>;
    message?: string;
    schemaPath?: string | null;
    sidecarPath?: string | null;
    scenarioName?: string | null;
  }) => {
    if (message.type === "open-external" && message.url) {
      await vscode.env.openExternal(vscode.Uri.parse(message.url));
    }
    if (message.type === "captured-props" && message.captured) {
      const count = await applyCapturedDataFromMessage(
        message.captured as Record<string, Array<{ props: Record<string, unknown>; capturedAt: string }>>,
        { sidecarPath: message.sidecarPath ?? undefined, scenarioName: message.scenarioName ?? undefined },
      );
      if (message.runtimeCapture && sidecarPath && scenarioName) {
        await saveRuntimeCaptureFromMessage(
          message.runtimeCapture as never,
          {
            sidecarPath,
            scenarioName,
            componentId: (await loadJsonFile<ComponentScenarioFile>(sidecarPath)).componentId,
          },
        );
      }
      void vscode.window.showInformationMessage(
        count > 0
          ? `Captured real props into ${count} sidecar(s). Runtime snapshot saved for this scenario.`
          : "No matching component props found in this preview. Runtime snapshot was still saved if the bridge was loaded.",
      );
    }
    if (message.type === "open-schema") {
      if (message.sidecarPath && message.scenarioName) {
        await vscode.commands.executeCommand("scenarioTools.openScenarioSchema", {
          component: { sidecarPath: message.sidecarPath },
          scenario: { scenarioName: message.scenarioName, schemaPath: message.schemaPath },
        });
        return;
      }
      if (schemaPath) {
        await vscode.commands.executeCommand("scenarioTools.openRenderSchemaCanvas", schemaPath);
        return;
      }
      void vscode.window.showWarningMessage("No render schema is associated with this preview.");
    }
    if (message.type === "open-component-canvas" && message.sidecarPath) {
      await vscode.commands.executeCommand("scenarioTools.openComponentCanvas", message.sidecarPath);
    }
    if (message.type === "capture-error") {
      void vscode.window.showWarningMessage(message.message ?? "Capture failed.");
    }
  });
}
