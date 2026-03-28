import type { ComponentCanvasDocument } from "./types.js";
import { getCanvasStyles } from "./component-canvas/styles.js";
import { getToolbarHtml } from "./component-canvas/toolbar-html.js";
import { getLeftPanelHtml, getRightPanelHtml } from "./component-canvas/panels-html.js";
import { getCanvasScript } from "./component-canvas/canvas-script.js";

export function getComponentCanvasHtml(
  canvasDoc: ComponentCanvasDocument,
  pages: Array<{ componentId: string; sidecarPath: string }>,
  previewUrl?: string,
): string {
  const nonce = String(Date.now());
  const canvasDocJson = JSON.stringify(canvasDoc);
  const pagesJson = JSON.stringify(pages);
  const previewUrlJson = JSON.stringify(previewUrl || "");

  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-src http: https:;">
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Component Canvas: ${canvasDoc.componentId}</title>
      <style>${getCanvasStyles()}</style>
    </head>
    <body>
      <div class="shell">
        ${getLeftPanelHtml(canvasDoc)}

        <!-- CENTER: Canvas + Preview -->
        <main class="canvas-panel panel">
          <div class="header">
            ${getToolbarHtml(canvasDoc, previewUrl)}
          </div>
          <div class="canvas-wrap" id="canvas-area">
            <div class="component-set-frame" id="canvas-root"></div>
          </div>
          <div class="preview-backdrop" id="preview-area">
            <button class="preview-close-btn" id="preview-close" title="Close preview overlay">&times;</button>
            <iframe id="preview-frame" src="${previewUrl ? previewUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;") : ""}" allow="clipboard-read; clipboard-write"></iframe>
          </div>
        </main>

        ${getRightPanelHtml()}
      </div>

      ${getCanvasScript(canvasDocJson, pagesJson, previewUrlJson, nonce)}
    </body>
  </html>`;
}
