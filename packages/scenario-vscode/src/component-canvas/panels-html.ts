import type { ComponentCanvasDocument } from "../types.js";

export function getLeftPanelHtml(canvasDoc: ComponentCanvasDocument): string {
  return `
        <!-- LEFT PANEL: Pages + Layers -->
        <aside class="panel">
          <div class="header">
            <div class="title">${canvasDoc.componentId}</div>
            <div class="sub">${canvasDoc.variants.length} variant${canvasDoc.variants.length !== 1 ? "s" : ""}</div>
          </div>
          <div class="pages-section" id="pages-section">
            <div class="section-title">Pages</div>
            <div id="pages-list"></div>
          </div>
          <div class="layers-section" id="layers-section">
            <div class="section-title">Layers</div>
            <div id="layer-tree"></div>
          </div>
        </aside>
  `;
}

export function getRightPanelHtml(): string {
  return `
        <!-- RIGHT PANEL: Properties + Writeback -->
        <aside class="panel">
          <div class="header">
            <div class="title">Properties</div>
            <div class="sub" id="selected-meta">Select a variant or node</div>
          </div>
          <div class="prop-panel" id="properties-panel"></div>
          <div id="writeback-review-panel" class="writeback-review" style="display:none;"></div>
          <div id="activity-log-panel" class="activity-log" style="display:none;">
            <div class="section-title activity-log-header">Recent Changes</div>
            <div id="activity-log-list"></div>
          </div>
        </aside>
  `;
}
