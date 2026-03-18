import * as vscode from "vscode";
import type { PreviewRegistryFile } from "./types.js";
import { buildWorkspaceArtifacts } from "./explorer.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildCatalogHtml(registry: PreviewRegistryFile): string {
  const nonce = String(Date.now());
  const moduleMarkup = registry.modules.map((module) => `
    <section class="module">
      <div class="module-header">
        <div>
          <div class="eyebrow">Module</div>
          <h2>${escapeHtml(module.moduleLabel)}</h2>
          <p>${escapeHtml(module.sourceRoot)}</p>
        </div>
        <div class="badge">${module.components.length} components</div>
      </div>
      <div class="component-grid">
        ${module.components.map((component) => `
          <article class="component-card">
            <div class="component-meta">
              <div>
                <h3>${escapeHtml(component.componentId)}</h3>
                <p>${escapeHtml(component.filePath)}</p>
              </div>
              <div class="component-count">
                <span>${component.previewStates.length}</span>
                <small>states</small>
              </div>
            </div>
            <div class="component-status-row">
              <span class="status-chip ${component.previewStates.some((state) => state.previewStatus === "ready") ? "status-ready" : "status-broken"}">
                ${component.previewStates.some((state) => state.previewStatus === "ready") ? "preview available" : "preview blocked"}
              </span>
              ${component.warnings.length ? `<span class="status-chip status-warn">${component.warnings.length} index warnings</span>` : ""}
            </div>
            <div class="states">
              ${component.previewStates.map((state) => `
                <div class="state-row">
                  <div class="state-copy">
                    <div class="state-row-top">
                      <div class="state-name">${escapeHtml(state.scenarioName)}</div>
                      <div class="state-badges">
                        <span class="status-chip ${state.previewStatus === "ready" ? "status-ready" : "status-broken"}">
                          ${state.previewStatus === "ready" ? "preview ready" : "preview blocked"}
                        </span>
                        ${state.schemaStatus === "schema-error" ? '<span class="status-chip status-broken">schema issue</span>' : ''}
                        ${state.warnings > 0 ? `<span class="status-chip status-warn">${state.warnings} warnings</span>` : ""}
                        ${/baseline generated|suggested from/i.test(state.description) ? '<span class="status-chip status-suggested">suggested</span>' : '<span class="status-chip status-validated">defined</span>'}
                      </div>
                    </div>
                    <div class="state-desc">${escapeHtml(state.previewMessage || state.description || "No description")}</div>
                  </div>
                  <div class="state-actions">
                    <button data-action="preview"
                      data-sidecar="${escapeHtml(state.sidecarPath)}"
                      data-scenario="${escapeHtml(state.scenarioName)}">
                      Preview
                    </button>
                    <button
                      ${state.schemaPath ? "" : "disabled"}
                      data-action="schema"
                      data-schema="${escapeHtml(state.schemaPath || "")}"
                      data-sidecar="${escapeHtml(state.sidecarPath)}"
                      data-scenario="${escapeHtml(state.scenarioName)}">
                      Schema
                    </button>
                  </div>
                </div>
              `).join("")}
            </div>
          </article>
        `).join("")}
      </div>
    </section>
  `).join("");

  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Scenario Catalog</title>
      <style>
        :root {
          color-scheme: var(--vscode-color-scheme, dark);
          --bg: var(--vscode-editor-background, #091326);
          --panel: var(--vscode-sideBar-background, #0f1d36);
          --panel-soft: var(--vscode-list-hoverBackground, #122341);
          --line: var(--vscode-panel-border, #25395c);
          --ink: var(--vscode-editor-foreground, #e9f0fb);
          --muted: var(--vscode-descriptionForeground, #8aa0c2);
          --accent: var(--vscode-focusBorder, #4f8cff);
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: radial-gradient(circle at top left, #13264a 0%, var(--bg) 58%); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
        .shell { padding: 28px; display: grid; gap: 24px; }
        .hero { display: flex; align-items: end; justify-content: space-between; gap: 16px; padding: 24px; border: 1px solid rgba(255,255,255,0.08); background: linear-gradient(135deg, #17376f 0%, #091326 72%); border-radius: 24px; }
        .hero h1 { margin: 0; font-size: 36px; }
        .hero p { margin: 8px 0 0; color: var(--muted); max-width: 780px; line-height: 1.6; }
        .hero-actions { display: flex; gap: 10px; }
        button { border: 1px solid var(--line); background: var(--panel-soft); color: var(--ink); border-radius: 12px; padding: 10px 14px; cursor: pointer; }
        button.primary { background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); border-color: #1d4ed8; }
        button:disabled { opacity: 0.45; cursor: not-allowed; }
        .module { display: grid; gap: 14px; }
        .module-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .module-header h2 { margin: 4px 0 6px; font-size: 24px; }
        .module-header p, .component-meta p, .state-desc { margin: 0; color: var(--muted); line-height: 1.5; }
        .eyebrow { text-transform: uppercase; letter-spacing: 0.08em; color: #a6b7d4; font-size: 12px; }
        .badge { display: inline-flex; align-items: center; padding: 8px 12px; border-radius: 999px; background: rgba(79, 140, 255, 0.14); color: #dbe8ff; border: 1px solid rgba(79, 140, 255, 0.3); }
        .badge.subtle { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.08); color: var(--muted); }
        .component-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; }
        .component-card { display: grid; gap: 14px; padding: 20px; border: 1px solid rgba(255,255,255,0.08); background: rgba(15, 29, 54, 0.9); border-radius: 22px; min-height: 320px; }
        .component-meta { display: flex; justify-content: space-between; gap: 16px; align-items: start; }
        .component-meta h3 { margin: 0 0 6px; font-size: 20px; }
        .component-count {
          min-width: 92px;
          min-height: 92px;
          display: grid;
          place-items: center;
          text-align: center;
          border-radius: 26px;
          background: linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02));
          border: 1px solid rgba(255,255,255,0.08);
          color: var(--muted);
        }
        .component-count span { display: block; font-size: 34px; font-weight: 700; color: var(--ink); line-height: 1; }
        .component-count small { display: block; margin-top: 6px; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; }
        .component-status-row { display: flex; flex-wrap: wrap; gap: 8px; }
        .states { display: grid; gap: 12px; }
        .state-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; padding: 14px; border-radius: 16px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); }
        .state-copy { min-width: 0; display: grid; gap: 8px; }
        .state-row-top { display: flex; justify-content: space-between; gap: 12px; align-items: start; }
        .state-name { font-weight: 700; font-size: 16px; }
        .state-badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: end; }
        .status-chip {
          display: inline-flex;
          align-items: center;
          padding: 6px 10px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 700;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.04);
          color: var(--muted);
          white-space: nowrap;
        }
        .status-ready { background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.22); color: #bbf7d0; }
        .status-broken { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.24); color: #fecaca; }
        .status-warn { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.24); color: #fde68a; }
        .status-suggested { background: rgba(79,140,255,0.14); border-color: rgba(79,140,255,0.3); color: #dbe8ff; }
        .status-validated { background: rgba(168,85,247,0.12); border-color: rgba(168,85,247,0.24); color: #e9d5ff; }
        .state-actions { display: flex; gap: 8px; align-items: start; }
        .state-actions button { min-width: 92px; }
        @media (max-width: 860px) {
          .hero { align-items: start; flex-direction: column; }
          .component-grid { grid-template-columns: 1fr; }
          .state-row { grid-template-columns: 1fr; }
          .state-actions { justify-content: stretch; }
          .state-actions button { flex: 1; }
          .state-row-top { flex-direction: column; }
          .state-badges { justify-content: start; }
        }
      </style>
    </head>
    <body>
      <div class="shell">
        <section class="hero">
          <div>
            <div class="eyebrow">UI Module Catalog</div>
            <h1>Code-backed module previews</h1>
            <p>Browse every discovered UI module, inspect exposed component states, and open either the live isolated preview or the extracted schema. This is the designer-facing surface over the modular repo.</p>
          </div>
          <div class="hero-actions">
            <button class="primary" id="refresh">Refresh Catalog</button>
          </div>
        </section>
        ${moduleMarkup || '<p>No previewable UI modules were discovered in this workspace.</p>'}
      </div>
      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        document.getElementById("refresh")?.addEventListener("click", () => {
          vscode.postMessage({ type: "refresh" });
        });
        document.querySelectorAll("[data-action='preview']").forEach((button) => {
          button.addEventListener("click", () => {
            vscode.postMessage({
              type: "preview",
              sidecarPath: button.getAttribute("data-sidecar"),
              scenarioName: button.getAttribute("data-scenario"),
            });
          });
        });
        document.querySelectorAll("[data-action='schema']").forEach((button) => {
          button.addEventListener("click", () => {
            const schemaPath = button.getAttribute("data-schema");
            const sidecarPath = button.getAttribute("data-sidecar");
            const scenarioName = button.getAttribute("data-scenario");
            if (!sidecarPath || !scenarioName) return;
            vscode.postMessage({ type: "schema", schemaPath, sidecarPath, scenarioName });
          });
        });
      </script>
    </body>
  </html>`;
}

export async function openModuleCatalog(
  onPreview: (sidecarPath: string, scenarioName: string) => Thenable<unknown> | unknown,
  onSchema: (sidecarPath: string, scenarioName: string, schemaPath?: string) => Thenable<unknown> | unknown,
): Promise<void> {
  let registry = await buildWorkspaceArtifacts();

  const panel = vscode.window.createWebviewPanel(
    "scenarioModuleCatalog",
    "Scenario Catalog",
    vscode.ViewColumn.One,
    { enableScripts: true },
  );

  const render = () => {
    panel.webview.html = buildCatalogHtml(registry);
  };

  panel.webview.onDidReceiveMessage(async (message: {
    type: "refresh" | "preview" | "schema";
    sidecarPath?: string;
    scenarioName?: string;
    schemaPath?: string;
  }) => {
    if (message.type === "refresh") {
      registry = await buildWorkspaceArtifacts();
      render();
      return;
    }

    if (message.type === "preview" && message.sidecarPath && message.scenarioName) {
      await onPreview(message.sidecarPath, message.scenarioName);
      return;
    }

    if (message.type === "schema" && message.sidecarPath && message.scenarioName) {
      await onSchema(message.sidecarPath, message.scenarioName, message.schemaPath);
    }
  });

  render();
}
