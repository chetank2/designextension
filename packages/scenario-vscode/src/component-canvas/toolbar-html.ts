import type { ComponentCanvasDocument } from "../types.js";
import { renderCanvasIcon } from "./canvas-icons.js";

export function getToolbarHtml(
  canvasDoc: ComponentCanvasDocument,
  previewUrl?: string,
): string {
  return `
            <div class="toolbar-shell">
              <div class="toolbar-row">
                <span class="toolbar-badge">${canvasDoc.componentId}</span>
                <span class="toolbar-badge" id="selection-breadcrumb">No variant</span>
                <span class="toolbar-badge" id="selection-confidence">Unknown</span>
                <div class="toolbar-spacer"></div>
                <button id="save-variant-btn" class="toolbar-btn-sm toolbar-btn-primary" disabled title="Save changes to this variant's sidecar file">${renderCanvasIcon("save", 14, "btn-icon")}<span>Save</span></button>
                <button id="save-as-new-variant-btn" class="toolbar-btn-sm" disabled title="Create a new variant from current edits">${renderCanvasIcon("save-as", 14, "btn-icon")}<span>Save as New</span></button>
                <button id="sync-to-code-btn" class="toolbar-btn-sm toolbar-btn-accent" disabled title="Apply visual changes back to source code">${renderCanvasIcon("sync", 14, "btn-icon")}<span>Sync to Code</span></button>
                <span id="sync-status-badge" class="sync-status-badge" style="display:none;"></span>
                <details class="toolbar-menu">
                  <summary class="toolbar-btn-sm toolbar-menu-trigger">${renderCanvasIcon("more", 14, "btn-icon")}<span>More</span></summary>
                  <div class="toolbar-menu-panel">
                    <button id="open-preview-tab" class="toolbar-menu-item">${renderCanvasIcon("preview", 14, "btn-icon")}<span>Open Preview</span></button>
                    <button id="open-live-preview" class="toolbar-menu-item">${renderCanvasIcon("preview", 14, "btn-icon")}<span>Live Preview</span></button>
                    <button id="preview-capture-inline" class="toolbar-menu-item">${renderCanvasIcon("capture", 14, "btn-icon")}<span>Capture Props</span></button>
                    <button id="edit-mock-data" class="toolbar-menu-item">${renderCanvasIcon("edit-data", 14, "btn-icon")}<span>Edit Data</span></button>
                    <button id="generate-brief" class="toolbar-menu-item">${renderCanvasIcon("brief", 14, "btn-icon")}<span>Generate Brief</span></button>
                  </div>
                </details>
              </div>
              <div class="toolbar-row">
                <button class="toolbar-toggle" data-toggle="preview-overlay">${renderCanvasIcon("preview", 14, "btn-icon")}<span>Preview Overlay</span></button>
                <button id="zoom-out" class="toolbar-btn-sm">${renderCanvasIcon("zoom-out", 14, "btn-icon")}</button>
                <span class="toolbar-badge" id="zoom-value">100%</span>
                <button id="zoom-in" class="toolbar-btn-sm">${renderCanvasIcon("zoom-in", 14, "btn-icon")}</button>
                <button id="zoom-fit" class="toolbar-btn-sm">${renderCanvasIcon("zoom-fit", 14, "btn-icon")}<span>Fit</span></button>
                <button id="undo-btn" class="toolbar-btn-sm" disabled title="Undo (Cmd/Ctrl+Z)">${renderCanvasIcon("undo", 14, "btn-icon")}</button>
                <button id="redo-btn" class="toolbar-btn-sm" disabled title="Redo (Cmd/Ctrl+Shift+Z)">${renderCanvasIcon("redo", 14, "btn-icon")}</button>
                <div class="toolbar-group" id="canvas-controls">
                  <button class="view-mode-btn" data-mode="matrix" title="View all variants in a grid">${renderCanvasIcon("matrix", 14, "btn-icon")}<span>Matrix</span></button>
                  <button class="view-mode-btn" data-mode="strip" title="View variants in a scrollable list">${renderCanvasIcon("strip", 14, "btn-icon")}<span>Strip</span></button>
                  <button class="view-mode-btn" data-mode="detail" title="Focus on one variant at a time">${renderCanvasIcon("detail", 14, "btn-icon")}<span>Detail</span></button>
                </div>
                <div class="toolbar-spacer"></div>
                <button class="toolbar-toggle active" data-toggle="warnings">${renderCanvasIcon("warning", 14, "btn-icon")}<span>Warnings</span></button>
                <button class="toolbar-toggle active" data-toggle="placeholders">${renderCanvasIcon("placeholder", 14, "btn-icon")}<span>Placeholders</span></button>
                <button class="toolbar-toggle" data-toggle="raw-labels">${renderCanvasIcon("layers", 14, "btn-icon")}<span>Raw Labels</span></button>
                <div class="toolbar-group preview-toolbar" id="preview-controls">
                  <button id="preview-reload" class="toolbar-btn-sm" title="Reload preview iframe">${renderCanvasIcon("sync", 14, "btn-icon")}<span>Reload</span></button>
                  <button id="preview-open-external" class="toolbar-btn-sm" title="Open preview in external browser">${renderCanvasIcon("preview", 14, "btn-icon")}<span>Open External</span></button>
                  <button id="preview-capture" class="toolbar-btn-sm" title="Capture props from live preview">${renderCanvasIcon("capture", 14, "btn-icon")}<span>Capture Props</span></button>
                </div>
              </div>
            </div>
  `;
}
