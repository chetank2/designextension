import { getIconsScript } from "./canvas-icons.js";
import { getRendererScript } from "./canvas-renderer.js";
import { getPanelsScript } from "./canvas-panels.js";
import { getInteractionsScript } from "./canvas-interactions.js";

export function getCanvasScript(
  canvasDocJson: string,
  pagesJson: string,
  previewUrlJson: string,
  nonce: string,
): string {
  // ── 1. State variables & shared helpers ──────────────────────────
  const stateAndHelpers = `
        // RENDERER SUPPORT MATRIX
        // Supported: fills, strokes, opacity, padding, gap, border-radius, shadows,
        //   font-family, font-weight, font-size, line-height, letter-spacing,
        //   text-align, text-decoration, text-transform, flexbox, grid (basic),
        //   wrap, alignment, position offsets, rotation, scale, clip, margin,
        //   blur, backdrop-blur, inner-shadow, min/max width/height
        // Degraded: advanced grid (gridAutoFlow, gridAutoAreas), complex paint stacks (>2 fills)
        // Unsupported: masks, blend modes, advanced filters, path/vector rendering

        const vscode = acquireVsCodeApi();

        const canvasDoc = ${canvasDocJson};
        const pages = ${pagesJson};

        let selectedVariantIndex = canvasDoc.variants.length > 0 ? 0 : null;
        let selectedNodeId = null;
        let zoomPercent = 100;
        let panX = 0;
        let panY = 0;
        var isPanning = false;
        var panStartX = 0;
        var panStartY = 0;
        var spaceHeld = false;
        var isDraggingNode = false;
        var dragNodeEl = null;
        var dragNodeData = null;
        var dragStartMouseX = 0;
        var dragStartMouseY = 0;
        var dragStartNodeX = 0;
        var dragStartNodeY = 0;
        let showWarnings = true;
        let showPlaceholders = true;
        let showRawLabels = false;
        const dirtyVariants = new Set();
        let currentPreviewScenarioName = canvasDoc.variants.length > 0 ? canvasDoc.variants[0].scenarioName : null;
        let previewBridgeReady = false;
        let pendingCaptureRequestId = null;
        let pendingCaptureTimeout = null;
        var writebackState = null; // WritebackReviewState from host
        var activityLog = []; // WritebackActivityEntry[]
        var syncInProgress = false;

        // ---- Undo/Redo history ----
        // Entries have either per-variant schema (scenarioName is a real name)
        // or full variants-array snapshots (scenarioName === "__variant-action__").
        var undoStack = []; // {scenarioName, label, beforeSchema, afterSchema, selectionNodeId, beforeVariantIndex?, afterVariantIndex?}[]
        var redoStack = [];
        var HISTORY_MAX = 100;

        // Pending variant action — set before postMessage, consumed in update-document handler
        var pendingVariantAction = null; // { label: string, beforeVariants: array, beforeVariantIndex: number|null }

        function cloneSchema(schema) {
          return JSON.parse(JSON.stringify(schema));
        }

        function cloneVariants(variants) {
          return JSON.parse(JSON.stringify(variants));
        }

        function pushUndoEntry(label, beforeSchema, afterSchema, scenarioName) {
          undoStack.push({
            scenarioName: scenarioName,
            label: label,
            beforeSchema: beforeSchema,
            afterSchema: afterSchema,
            selectionNodeId: selectedNodeId
          });
          if (undoStack.length > HISTORY_MAX) undoStack.shift();
          redoStack.length = 0; // new edit clears redo
          updateUndoRedoButtons();
        }

        function pushVariantUndoEntry(label, beforeVariants, afterVariants, beforeVariantIndex, afterVariantIndex) {
          undoStack.push({
            scenarioName: "__variant-action__",
            label: label,
            beforeSchema: beforeVariants,
            afterSchema: afterVariants,
            selectionNodeId: null,
            beforeVariantIndex: beforeVariantIndex,
            afterVariantIndex: afterVariantIndex
          });
          if (undoStack.length > HISTORY_MAX) undoStack.shift();
          redoStack.length = 0;
          updateUndoRedoButtons();
        }

        function canUndo() {
          if (undoStack.length === 0) return false;
          var top = undoStack[undoStack.length - 1];
          if (top.scenarioName === "__variant-action__") return true;
          var variant = getSelectedVariant();
          if (!variant) return false;
          return top.scenarioName === variant.scenarioName;
        }

        function canRedo() {
          if (redoStack.length === 0) return false;
          var top = redoStack[redoStack.length - 1];
          if (top.scenarioName === "__variant-action__") return true;
          var variant = getSelectedVariant();
          if (!variant) return false;
          return top.scenarioName === variant.scenarioName;
        }

        function undoCanvasAction() {
          if (!canUndo()) return;
          var entry = undoStack.pop();

          // Variant-level undo: restore entire variants array
          if (entry.scenarioName === "__variant-action__") {
            var redoVariants = cloneVariants(canvasDoc.variants);
            var redoVariantIndex = selectedVariantIndex;
            redoStack.push({
              scenarioName: "__variant-action__",
              label: entry.label,
              beforeSchema: entry.beforeSchema,
              afterSchema: redoVariants,
              selectionNodeId: null,
              beforeVariantIndex: entry.beforeVariantIndex,
              afterVariantIndex: redoVariantIndex
            });
            canvasDoc.variants = cloneVariants(entry.beforeSchema);
            selectedVariantIndex = entry.beforeVariantIndex;
            selectedNodeId = null;
            dirtyVariants.clear();
            renderAll();
            updateUndoRedoButtons();
            return;
          }

          var variant = getSelectedVariant();
          if (!variant || variant.scenarioName !== entry.scenarioName) {
            undoStack.push(entry); // put it back
            return;
          }
          redoStack.push({
            scenarioName: entry.scenarioName,
            label: entry.label,
            beforeSchema: entry.beforeSchema,
            afterSchema: cloneSchema(variant.schema),
            selectionNodeId: selectedNodeId
          });
          variant.schema = cloneSchema(entry.beforeSchema);
          selectedNodeId = entry.selectionNodeId;
          markSelectedVariantDirty();
          renderAll();
        }

        function redoCanvasAction() {
          if (!canRedo()) return;
          var entry = redoStack.pop();

          // Variant-level redo: restore entire variants array
          if (entry.scenarioName === "__variant-action__") {
            var undoVariants = cloneVariants(canvasDoc.variants);
            var undoVariantIndex = selectedVariantIndex;
            undoStack.push({
              scenarioName: "__variant-action__",
              label: entry.label,
              beforeSchema: undoVariants,
              afterSchema: entry.afterSchema,
              selectionNodeId: null,
              beforeVariantIndex: undoVariantIndex,
              afterVariantIndex: entry.afterVariantIndex
            });
            canvasDoc.variants = cloneVariants(entry.afterSchema);
            selectedVariantIndex = entry.afterVariantIndex;
            selectedNodeId = null;
            dirtyVariants.clear();
            renderAll();
            updateUndoRedoButtons();
            return;
          }

          var variant = getSelectedVariant();
          if (!variant || variant.scenarioName !== entry.scenarioName) {
            redoStack.push(entry);
            return;
          }
          undoStack.push({
            scenarioName: entry.scenarioName,
            label: entry.label,
            beforeSchema: cloneSchema(variant.schema),
            afterSchema: entry.afterSchema,
            selectionNodeId: selectedNodeId
          });
          variant.schema = cloneSchema(entry.afterSchema);
          selectedNodeId = entry.selectionNodeId;
          markSelectedVariantDirty();
          renderAll();
        }

        function updateUndoRedoButtons() {
          var undoBtn = document.getElementById("undo-btn");
          var redoBtn = document.getElementById("redo-btn");
          if (undoBtn) {
            if (canUndo()) { undoBtn.removeAttribute("disabled"); } else { undoBtn.setAttribute("disabled", "disabled"); }
          }
          if (redoBtn) {
            if (canRedo()) { redoBtn.removeAttribute("disabled"); } else { redoBtn.setAttribute("disabled", "disabled"); }
          }
        }

        // Helper: snapshot variants before posting a variant-level mutation to the host
        function postVariantAction(label, message) {
          pendingVariantAction = {
            label: label,
            beforeVariants: cloneVariants(canvasDoc.variants),
            beforeVariantIndex: selectedVariantIndex
          };
          vscode.postMessage(message);
        }

        // View mode: "matrix" | "strip" | "detail"
        function getDefaultViewMode() {
          if (canvasDoc.variants.length === 0) return "strip";
          if (canvasDoc.variants.length === 1) return "detail";
          if (canvasDoc.axisConfig.xAxis || canvasDoc.axisConfig.yAxis) return "matrix";
          return "strip";
        }
        let viewMode = getDefaultViewMode();
        let detailIndex = 0;

        function confidenceBadgeHtml(level) {
          var labels = { defined: "Defined", partial: "Partial", inferred: "Inferred", unknown: "Unknown" };
          return '<span class="confidence-badge confidence-badge-' + level + '">' +
            '<span class="confidence-badge-dot"></span>' +
            (labels[level] || level) + '</span>';
        }

        function getSelectedVariant() {
          return selectedVariantIndex === null ? null : canvasDoc.variants[selectedVariantIndex];
        }

        function ensureVariantSelection() {
          if (canvasDoc.variants.length === 0) {
            selectedVariantIndex = null;
            return;
          }
          if (selectedVariantIndex === null || selectedVariantIndex < 0 || selectedVariantIndex >= canvasDoc.variants.length) {
            selectedVariantIndex = 0;
          }
        }

        function getCaptureTargetVariant() {
          ensureVariantSelection();
          if (selectedVariantIndex !== null && canvasDoc.variants[selectedVariantIndex]) return canvasDoc.variants[selectedVariantIndex];
          if (viewMode === "detail" && canvasDoc.variants[detailIndex]) return canvasDoc.variants[detailIndex];
          return canvasDoc.variants[0] || null;
        }

        function syncPreviewScenarioFromSelection(force) {
          const variant = getCaptureTargetVariant();
          const nextScenarioName = variant ? variant.scenarioName : null;
          if (!nextScenarioName) return;
          if (!force && currentPreviewScenarioName === nextScenarioName) return;
          currentPreviewScenarioName = nextScenarioName;
          vscode.postMessage({ type: "preview-scenario-changed", scenarioName: nextScenarioName });
        }

        function variantNeedsRuntimeCapture(variant) {
          if (!variant) return false;
          return variant.schemaSource !== "runtime";
        }

        function updateVariantRuntimeStatus(scenarioName, runtimeState, extras) {
          if (!scenarioName) return;
          for (var i = 0; i < canvasDoc.variants.length; i++) {
            var variant = canvasDoc.variants[i];
            if (variant.scenarioName !== scenarioName) continue;
            variant.runtimeState = runtimeState;
            if (extras && Object.prototype.hasOwnProperty.call(extras, "message")) {
              variant.captureError = extras.message || undefined;
            }
            if (extras && Object.prototype.hasOwnProperty.call(extras, "path")) {
              variant.runtimeArtifactPath = extras.path || undefined;
            }
            if (runtimeState === "capture-saved") {
              variant.lastCaptureAt = new Date().toISOString();
              variant.captureError = undefined;
            }
            break;
          }
        }

        const autoCaptureRequested = new Set();

        function requestRuntimeCapture(reason) {
          const variant = getCaptureTargetVariant();
          const isManual = reason && reason.startsWith("manual");
          if (!variant || !previewFrame || !previewFrame.contentWindow) return false;
          // For auto-capture, require bridge-ready handshake; for manual clicks, try anyway
          if (!isManual && !previewBridgeReady) return false;
          if (pendingCaptureTimeout) {
            clearTimeout(pendingCaptureTimeout);
            pendingCaptureTimeout = null;
          }
          pendingCaptureRequestId = "capture-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
          updateVariantRuntimeStatus(variant.scenarioName, "capture-requested");
          vscode.postMessage({
            type: "runtime-pipeline-event",
            scenarioName: variant.scenarioName,
            runtimeState: "capture-requested",
            requestId: pendingCaptureRequestId,
          });
          try {
            previewFrame.contentWindow.postMessage({
              type: "scenario-capture-request",
              reason: reason || "canvas-runtime-sync",
              requestId: pendingCaptureRequestId
            }, "*");
            pendingCaptureTimeout = setTimeout(function() {
              var activeVariant = getCaptureTargetVariant();
              vscode.postMessage({
                type: "runtime-pipeline-event",
                scenarioName: activeVariant ? activeVariant.scenarioName : null,
                runtimeState: "failed",
                failure: "capture-timeout",
                requestId: pendingCaptureRequestId,
                message: "Runtime capture timed out waiting for the preview bridge response."
              });
              pendingCaptureRequestId = null;
              pendingCaptureTimeout = null;
            }, 4000);
            return true;
          } catch (err) {
            vscode.postMessage({
              type: "runtime-pipeline-event",
              scenarioName: variant.scenarioName,
              runtimeState: "failed",
              failure: "bridge-error",
              requestId: pendingCaptureRequestId,
              message: "Failed to post a runtime capture request to the preview iframe."
            });
            pendingCaptureRequestId = null;
            return false;
          }
        }

        let autoCaptureQueueRunning = false;
        let autoCaptureQueueIndex = 0;

        function scheduleAutoRuntimeCapture(reason) {
          const variant = getCaptureTargetVariant();
          if (!variant || !variantNeedsRuntimeCapture(variant)) return;
          const key = variant.scenarioName + "::" + (variant.schemaSource || "unknown");
          if (autoCaptureRequested.has(key)) return;
          setTimeout(function() {
            if (requestRuntimeCapture(reason || "auto-runtime-capture")) {
              autoCaptureRequested.add(key);
            }
          }, 300);
        }

        /** Auto-capture pipeline: cycles through all variants that need runtime capture.
         *  The iframe is always rendered (never display:none) so captures work
         *  without switching tabs. */
        function startAutoCaptureQueue() {
          if (autoCaptureQueueRunning) return;
          autoCaptureQueueRunning = true;
          autoCaptureQueueIndex = 0;
          advanceAutoCaptureQueue();
        }

        function stopAutoCaptureQueue() {
          autoCaptureQueueRunning = false;
        }

        var autoCaptureAdvanceTimer = null;

        function advanceAutoCaptureQueue() {
          if (!autoCaptureQueueRunning) return;
          if (autoCaptureAdvanceTimer) { clearTimeout(autoCaptureAdvanceTimer); autoCaptureAdvanceTimer = null; }
          // Find next variant that needs capture
          while (autoCaptureQueueIndex < canvasDoc.variants.length) {
            const variant = canvasDoc.variants[autoCaptureQueueIndex];
            if (variant && variantNeedsRuntimeCapture(variant)) {
              const key = variant.scenarioName + "::auto-queue";
              if (!autoCaptureRequested.has(key)) {
                // Switch to this variant and wait for preview to load
                selectedVariantIndex = autoCaptureQueueIndex;
                selectedNodeId = null;
                syncPreviewScenarioFromSelection(true);
                // After the preview loads, trigger capture
                setTimeout(function() {
                  scheduleAutoRuntimeCapture("auto-queue-variant-" + variant.scenarioName);
                }, 3000);
                // Safety timeout: if capture-saved doesn't come within 8s, skip this variant
                autoCaptureAdvanceTimer = setTimeout(function() {
                  autoCaptureRequested.add(key);
                  autoCaptureQueueIndex++;
                  advanceAutoCaptureQueue();
                }, 8000);
                return; // Will continue when capture-saved comes back (or timeout)
              }
            }
            autoCaptureQueueIndex++;
          }
          // All done
          stopAutoCaptureQueue();
          // Restore selection to first variant
          if (canvasDoc.variants.length > 0) {
            selectedVariantIndex = 0;
            selectedNodeId = null;
            renderAll();
          }
        }

        function markSelectedVariantDirty() {
          const variant = getSelectedVariant();
          if (!variant) return;
          dirtyVariants.add(variant.scenarioName);
          updateToolbarContext();
        }

        /* ---- Axis grouping helper ---- */
        function groupByAxes() {
          var xAxis = canvasDoc.axisConfig.xAxis;
          var yAxis = canvasDoc.axisConfig.yAxis;
          if (!xAxis && !yAxis) {
            return { gridVariants: [], ungroupedVariants: canvasDoc.variants.map(function(v, i) { return { variant: v, index: i }; }) };
          }
          var xValues = xAxis ? xAxis.values : [null];
          var yValues = yAxis ? yAxis.values : [null];
          var grid = [];
          var placed = {};
          yValues.forEach(function(yVal) {
            xValues.forEach(function(xVal) {
              for (var i = 0; i < canvasDoc.variants.length; i++) {
                if (placed[i]) continue;
                var v = canvasDoc.variants[i];
                var props = v.mergedProps || {};
                var xMatch = !xAxis || xVal === null || String(props[xAxis.property] || "") === xVal;
                var yMatch = !yAxis || yVal === null || String(props[yAxis.property] || "") === yVal;
                if (xMatch && yMatch) {
                  grid.push({ variant: v, index: i, xValue: xVal, yValue: yVal });
                  placed[i] = true;
                  break;
                }
              }
            });
          });
          var ungrouped = [];
          canvasDoc.variants.forEach(function(v, i) {
            if (!placed[i]) ungrouped.push({ variant: v, index: i });
          });
          return { gridVariants: grid, ungroupedVariants: ungrouped };
        }

        const ROLE_ICONS = {
          "layout-container": canvasIcon("layers", 12),
          "content-block": canvasIcon("detail", 12),
          "control": canvasIcon("radius", 12),
          "decoration": canvasIcon("opacity", 12),
          "placeholder": canvasIcon("placeholder", 12),
          "text": "T",
          "image": canvasIcon("preview", 12)
        };

        const canvasTokenList = Array.isArray(canvasDoc.tokens) ? canvasDoc.tokens : [];
        const canvasTokens = {};
        canvasTokenList.forEach(function(token) {
          if (token && token.name) {
            canvasTokens[token.name] = token.value;
          }
        });

        /* ---- Node helpers ---- */
        function findNode(node, nodeId) {
          if (node.id === nodeId) return node;
          if (node.type === "frame" && node.children) {
            for (const child of node.children) {
              const found = findNode(child, nodeId);
              if (found) return found;
            }
          }
          return null;
        }

        function findDesignNode(node, nodeId) {
          if (!node) return null;
          if (node.id === nodeId) return node;
          if (node.children) {
            for (const child of node.children) {
              const found = findDesignNode(child, nodeId);
              if (found) return found;
            }
          }
          return null;
        }

        function resolveTokenString(value) {
          if (typeof value !== "string") return value;
          if (value.startsWith("$")) {
            return canvasTokens[value] || value;
          }
          if (value.startsWith("var($")) {
            const token = value.slice(4, -1);
            return canvasTokens[token] || value;
          }
          return value.replace(/var\\((--[^)]+)\\)/g, function(_, token) {
            return canvasTokens[token] || value;
          });
        }
`;

  // ── 1b. Icon library (canvasIcon helper, must precede renderer/panels) ──
  const iconsScript = getIconsScript();

  // ── 2. Renderer (cssSize, applyGenericStyles, renderCanvasNode, etc.) ──
  const rendererScript = getRendererScript(nonce);

  // ── 3. Panels (properties panel helpers + renderNodeProperties + applyPropChange) ──
  const panelsScript = getPanelsScript(nonce);

  // ── 4. Orchestrator (renderPages, renderLayers, renderCanvas, renderAll, etc.) ──
  const orchestrator = `
        /* ---- Pages list ---- */
        function renderPages() {
          const container = document.getElementById("pages-list");
          container.innerHTML = "";
          pages.forEach((page) => {
            const div = document.createElement("div");
            div.className = "page-item" + (page.componentId === canvasDoc.componentId ? " active" : "");
            div.innerHTML = '<span class="page-icon"></span>' + page.componentId;
            div.addEventListener("click", () => {
              if (page.componentId !== canvasDoc.componentId) {
                vscode.postMessage({ type: "switch-page", componentId: page.componentId, sidecarPath: page.sidecarPath });
              }
            });
            container.appendChild(div);
          });
        }

        /* ---- Layers tree ---- */
        const collapsedNodes = new Set();
        const CHEVRON_SVG = '<svg viewBox="0 0 8 8"><path d="M1.5 1L6.5 4L1.5 7z"/></svg>';

        function renderLayers() {
          const container = document.getElementById("layer-tree");
          container.innerHTML = "";

          // Component set root
          const rootNode = document.createElement("div");
          rootNode.className = "tree-node" + (!selectedVariantIndex && !selectedNodeId ? " active" : "");
          rootNode.style.setProperty("--depth", "0");
          const rootRow = document.createElement("div");
          rootRow.className = "tree-row";

          const rootChevron = document.createElement("span");
          rootChevron.className = "tree-chevron has-children";
          rootChevron.innerHTML = CHEVRON_SVG;
          rootRow.appendChild(rootChevron);

          const rootDiamond = document.createElement("span");
          rootDiamond.className = "diamond diamond-set";
          rootRow.appendChild(rootDiamond);

          const rootLabel = document.createElement("span");
          rootLabel.className = "tree-label";
          rootLabel.textContent = canvasDoc.componentId;
          rootRow.appendChild(rootLabel);

          rootRow.addEventListener("click", () => { selectedVariantIndex = null; selectedNodeId = null; renderAll(); });
          rootNode.appendChild(rootRow);

          // Children: variants
          const rootChildren = document.createElement("div");
          rootChildren.className = "tree-children";

          canvasDoc.variants.forEach((variant, idx) => {
            const hasInnerTree = variant.designSchema || (variant.schema && variant.schema.root);
            const isExpanded = selectedVariantIndex === idx;
            const variantCollapsed = !isExpanded;

            const vNode = document.createElement("div");
            vNode.className = "tree-node" + (selectedVariantIndex === idx && !selectedNodeId ? " active" : "") + (variantCollapsed ? " collapsed" : "");
            vNode.style.setProperty("--depth", "1");
            vNode.id = "layer-variant-" + idx;

            const vRow = document.createElement("div");
            vRow.className = "tree-row";

            const vChevron = document.createElement("span");
            vChevron.className = "tree-chevron" + (hasInnerTree ? " has-children" : "");
            if (hasInnerTree) {
              vChevron.innerHTML = CHEVRON_SVG;
              vChevron.addEventListener("click", (e) => {
                e.stopPropagation();
                if (selectedVariantIndex === idx) {
                  selectedVariantIndex = null;
                  selectedNodeId = null;
                } else {
                  selectedVariantIndex = idx;
                  selectedNodeId = null;
                }
                renderAll();
              });
            }
            vRow.appendChild(vChevron);

            const diamondSpan = document.createElement("span");
            diamondSpan.className = "diamond diamond-single";
            vRow.appendChild(diamondSpan);

            const vLabel = document.createElement("span");
            vLabel.className = "tree-label";
            vLabel.textContent = variant.scenarioName;
            vRow.appendChild(vLabel);

            const variantDesign = variant.designSchema;
            if (variantDesign) {
              const overallConf = variantDesign.root ? variantDesign.root.confidence : "inferred";
              const dot = document.createElement("span");
              dot.className = "confidence-dot confidence-" + overallConf;
              vRow.appendChild(dot);
            }

            vRow.addEventListener("click", () => {
              selectedVariantIndex = idx;
              selectedNodeId = null;
              renderAll();
              document.getElementById("variant-cell-" + idx)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            });
            vNode.appendChild(vRow);

            // Internal nodes (collapsible children)
            if (hasInnerTree) {
              const vChildren = document.createElement("div");
              vChildren.className = "tree-children";
              if (variantDesign) {
                renderDesignLayerNodes(variantDesign.root, 2, vChildren);
              } else {
                renderLayerNodes(variant.schema.root, 2, vChildren);
              }
              vNode.appendChild(vChildren);
            }

            rootChildren.appendChild(vNode);
          });

          rootNode.appendChild(rootChildren);
          container.appendChild(rootNode);
        }

        function renderDesignLayerNodes(designNode, depth, parentEl) {
          if (!designNode) return;
          const hasChildren = designNode.children && designNode.children.length > 0;
          const isCollapsed = collapsedNodes.has(designNode.id);

          const nodeEl = document.createElement("div");
          nodeEl.className = "tree-node" + (designNode.id === selectedNodeId ? " active" : "") + (isCollapsed ? " collapsed" : "");
          nodeEl.style.setProperty("--depth", String(depth));

          const row = document.createElement("div");
          row.className = "tree-row";

          const chevron = document.createElement("span");
          chevron.className = "tree-chevron" + (hasChildren ? " has-children" : "");
          if (hasChildren) {
            chevron.innerHTML = CHEVRON_SVG;
            chevron.addEventListener("click", (e) => {
              e.stopPropagation();
              if (collapsedNodes.has(designNode.id)) collapsedNodes.delete(designNode.id);
              else collapsedNodes.add(designNode.id);
              renderAll();
            });
          }
          row.appendChild(chevron);

          const roleIcon = document.createElement("span");
          roleIcon.className = "role-icon";
          roleIcon.innerHTML = ROLE_ICONS[designNode.role] || "";
          row.appendChild(roleIcon);

          const labelSpan = document.createElement("span");
          labelSpan.className = "tree-label";
          labelSpan.textContent = showRawLabels
            ? ((designNode.rawName || designNode.semanticName) + " \\u00b7 " + designNode.type)
            : designNode.semanticName;
          row.appendChild(labelSpan);

          const dot = document.createElement("span");
          dot.className = "confidence-dot confidence-" + designNode.confidence;
          row.appendChild(dot);

          row.title = (designNode.rawName || designNode.semanticName) + " (" + designNode.type + ")";
          row.addEventListener("click", () => { selectedNodeId = designNode.id; renderAll(); });
          nodeEl.appendChild(row);

          if (hasChildren) {
            const childrenEl = document.createElement("div");
            childrenEl.className = "tree-children";
            designNode.children.forEach((child) => renderDesignLayerNodes(child, depth + 1, childrenEl));
            nodeEl.appendChild(childrenEl);
          }

          parentEl.appendChild(nodeEl);
        }

        function renderLayerNodes(node, depth, parentEl) {
          const hasChildren = node.type === "frame" && node.children && node.children.length > 0;
          const isCollapsed = collapsedNodes.has(node.id);

          const nodeEl = document.createElement("div");
          nodeEl.className = "tree-node" + (node.id === selectedNodeId ? " active" : "") + (isCollapsed ? " collapsed" : "");
          nodeEl.style.setProperty("--depth", String(depth));

          const row = document.createElement("div");
          row.className = "tree-row";

          const chevron = document.createElement("span");
          chevron.className = "tree-chevron" + (hasChildren ? " has-children" : "");
          if (hasChildren) {
            chevron.innerHTML = CHEVRON_SVG;
            chevron.addEventListener("click", (e) => {
              e.stopPropagation();
              if (collapsedNodes.has(node.id)) collapsedNodes.delete(node.id);
              else collapsedNodes.add(node.id);
              renderAll();
            });
          }
          row.appendChild(chevron);

          const label = node.label || node.name || node.id;
          const labelSpan = document.createElement("span");
          labelSpan.className = "tree-label";
          labelSpan.textContent = label + " \\u00b7 " + node.type;
          row.appendChild(labelSpan);

          row.addEventListener("click", () => { selectedNodeId = node.id; renderAll(); });
          nodeEl.appendChild(row);

          if (hasChildren) {
            const childrenEl = document.createElement("div");
            childrenEl.className = "tree-children";
            node.children.forEach((child) => renderLayerNodes(child, depth + 1, childrenEl));
            nodeEl.appendChild(childrenEl);
          }

          parentEl.appendChild(nodeEl);
        }

        /* ---- View mode switching ---- */
        function renderViewModeButtons() {
          var bar = document.getElementById("canvas-controls");
          if (!bar) return;
          var btns = bar.querySelectorAll(".view-mode-btn");
          btns.forEach(function(btn) {
            btn.classList.toggle("active", btn.getAttribute("data-mode") === viewMode);
          });
        }

        function updateToolbarContext() {
          var breadcrumb = document.getElementById("selection-breadcrumb");
          var zoomValue = document.getElementById("zoom-value");
          var confidenceValue = document.getElementById("selection-confidence");
          var saveVariantButton = document.getElementById("save-variant-btn");
          var saveAsNewButton = document.getElementById("save-as-new-variant-btn");
          if (zoomValue) zoomValue.textContent = zoomPercent + "%";
          if (!breadcrumb) return;
          if (selectedVariantIndex === null) {
            breadcrumb.textContent = "No variant";
            if (confidenceValue) confidenceValue.textContent = "Set";
            if (saveVariantButton) saveVariantButton.setAttribute("disabled", "disabled");
            if (saveAsNewButton) saveAsNewButton.setAttribute("disabled", "disabled");
            return;
          }
          var variant = canvasDoc.variants[selectedVariantIndex];
          var dirty = dirtyVariants.has(variant.scenarioName);
          if (saveVariantButton) {
            saveVariantButton.removeAttribute("disabled");
            saveVariantButton.textContent = dirty ? "Save \\u2022" : "Save";
            saveVariantButton.style.boxShadow = dirty ? "0 0 0 2px var(--confidence-inferred)" : "";
          }
          if (saveAsNewButton) {
            saveAsNewButton.removeAttribute("disabled");
          }
          var syncBtn = document.getElementById("sync-to-code-btn");
          if (syncBtn) {
            if (dirty) {
              syncBtn.removeAttribute("disabled");
              syncBtn.textContent = "Sync to Code";
            } else {
              syncBtn.setAttribute("disabled", "disabled");
              syncBtn.textContent = "Sync to Code";
            }
          }
          var syncBadge = document.getElementById("sync-status-badge");
          if (syncBadge && writebackState) {
            syncBadge.style.display = "inline-block";
            syncBadge.textContent = formatWbStatus(writebackState.overallStatus);
            syncBadge.className = "sync-status-badge sync-status-" + writebackState.overallStatus;
          } else if (syncBadge) {
            syncBadge.style.display = "none";
          }
          breadcrumb.textContent = (variant.variantLabel || variant.scenarioName) + (dirty ? " · Unsaved" : "");
          if (confidenceValue) {
            confidenceValue.textContent = variant.confidence || "Unknown";
          }
        }

        /* ---- Canvas rendering (dispatches to current view) ---- */
        function renderCanvas() {
          ensureVariantSelection();
          const root = document.getElementById("canvas-root");
          root.innerHTML = "";
          root.style.display = "";
          root.style.flexWrap = "";
          root.style.gap = "";
          root.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + (zoomPercent / 100) + ")";
          root.style.transformOrigin = "top left";

          if (showWarnings && canvasDoc.generationWarnings && canvasDoc.generationWarnings.length > 0) {
            const banner = document.createElement("div");
            banner.className = "canvas-warning-banner";
            banner.innerHTML = "<strong>Some variants could not be generated.</strong><ul>" +
              canvasDoc.generationWarnings
                .slice(0, 6)
                .map(function(warning) {
                  return "<li>" + warning.replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</li>";
                })
                .join("") +
              (canvasDoc.generationWarnings.length > 6
                ? "<li>...and " + (canvasDoc.generationWarnings.length - 6) + " more</li>"
                : "") +
              "</ul>";
            root.appendChild(banner);
          }

          if (
            showWarnings &&
            selectedVariantIndex !== null &&
            canvasDoc.variants[selectedVariantIndex] &&
            canvasDoc.variants[selectedVariantIndex].fidelityWarnings &&
            canvasDoc.variants[selectedVariantIndex].fidelityWarnings.length > 0
          ) {
            const fidelityBanner = document.createElement("div");
            fidelityBanner.className = "canvas-warning-banner";
            fidelityBanner.innerHTML = "<strong>Fidelity limits for this variant.</strong><ul>" +
              canvasDoc.variants[selectedVariantIndex].fidelityWarnings
                .slice(0, 5)
                .map(function(warning) {
                  return "<li>" + warning.replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</li>";
                })
                .join("") +
              "</ul>";
            root.appendChild(fidelityBanner);
          }

          if (
            selectedVariantIndex !== null &&
            canvasDoc.variants[selectedVariantIndex] &&
            canvasDoc.variants[selectedVariantIndex].schemaSource !== "runtime" &&
            canvasDoc.variants[selectedVariantIndex].schemaSource !== "extracted"
          ) {
            const sourceBanner = document.createElement("div");
            sourceBanner.className = "canvas-warning-banner source-warning-banner";
            const selectedVariant = canvasDoc.variants[selectedVariantIndex];
            const source = selectedVariant.schemaSource || "source-fallback";
            sourceBanner.innerHTML =
              "<strong>This variant is not using runtime capture.</strong>" +
              "<div>Current source: <code>" + source + "</code>. The canvas is still showing an approximation, not the actual rendered UI.</div>";
            root.appendChild(sourceBanner);
          }

          if (canvasDoc.variants.length === 0) {
            renderEmptyState(root);
            return;
          }

          if (viewMode === "matrix") renderMatrixView(root);
          else if (viewMode === "strip") renderStripView(root);
          else if (viewMode === "detail") renderDetailView(root);
        }

        function renderEmptyState(root) {
          root.innerHTML = '<div class="empty-state">' +
            '<div class="empty-state-icon">' + canvasIcon("add", 24) + '</div>' +
            '<div class="empty-state-title">No variants for ' + canvasDoc.componentId + '</div>' +
            '<div class="empty-state-sub">Add a scenario to your sidecar file to see variants here.</div>' +
            '<button class="empty-state-btn" id="empty-create-scenario">' + canvasIcon("add", 14) + ' Create Scenario</button>' +
            '</div>';
          var createBtn = root.querySelector("#empty-create-scenario");
          if (createBtn) {
            createBtn.addEventListener("click", function() {
              vscode.postMessage({ type: "create-scenario", componentId: canvasDoc.componentId });
            });
          }
        }

        /* ---- Matrix View ---- */
        function renderMatrixView(root) {
          const xAxis = canvasDoc.axisConfig.xAxis;
          const yAxis = canvasDoc.axisConfig.yAxis;

          if (!xAxis && !yAxis) {
            // Fallback to strip when no axes
            renderStripView(root);
            return;
          }

          const grouped = groupByAxes();
          const xValues = xAxis ? xAxis.values : [null];
          const yValues = yAxis ? yAxis.values : [null];

          // Build a lookup: "xVal|yVal" -> entry
          var cellMap = {};
          grouped.gridVariants.forEach(function(entry) {
            var key = String(entry.xValue) + "|" + String(entry.yValue);
            cellMap[key] = entry;
          });

          // Count populated columns and rows
          var populatedCols = {};
          var populatedRows = {};
          grouped.gridVariants.forEach(function(entry) {
            if (entry.xValue !== null) populatedCols[entry.xValue] = true;
            if (entry.yValue !== null) populatedRows[entry.yValue] = true;
          });

          // Only show x/y values that have at least one variant
          var visibleXValues = xAxis ? xValues.filter(function(v) { return populatedCols[v]; }) : [null];
          var visibleYValues = yAxis ? yValues.filter(function(v) { return populatedRows[v]; }) : [null];

          // If no axes produced visible values, fall back
          if (visibleXValues.length === 0 && visibleYValues.length === 0) {
            renderStripView(root);
            return;
          }
          // Ensure at least one column
          if (visibleXValues.length === 0) visibleXValues = [null];
          if (visibleYValues.length === 0) visibleYValues = [null];

          const grid = document.createElement("div");
          grid.className = "matrix-grid";
          var colCount = xAxis ? visibleXValues.length : 1;
          var colOffset = yAxis ? 1 : 0;
          grid.style.gridTemplateColumns = (yAxis ? "auto " : "") + "repeat(" + colCount + ", max-content)";

          // Column headers
          if (xAxis && visibleXValues[0] !== null) {
            if (yAxis) {
              const corner = document.createElement("div");
              corner.className = "col-header corner-label";
              corner.innerHTML = yAxis.property + " \\u2193<br/>" + xAxis.property + " \\u2192";
              corner.style.gridRow = "1";
              corner.style.gridColumn = "1";
              grid.appendChild(corner);
            }
            visibleXValues.forEach(function(val, index) {
              if (val === null) return;
              const hdr = document.createElement("div");
              hdr.className = "col-header";
              hdr.innerHTML = '<span class="axis-pill"><span class="axis-pill-prop">' +
                xAxis.property + '</span><span class="axis-pill-eq"> = </span><span class="axis-pill-val">' +
                val + '</span></span>';
              hdr.style.gridRow = "1";
              hdr.style.gridColumn = String(index + 1 + colOffset);
              grid.appendChild(hdr);
            });
          }

          // Rows
          visibleYValues.forEach(function(yVal, rowIndex) {
            var gridRow = rowIndex + (xAxis && visibleXValues[0] !== null ? 2 : 1);
            if (yAxis && yVal !== null) {
              const rowHdr = document.createElement("div");
              rowHdr.className = "row-header";
              rowHdr.innerHTML = '<span class="axis-pill"><span class="axis-pill-prop">' +
                yAxis.property + '</span><span class="axis-pill-eq"> = </span><span class="axis-pill-val">' +
                yVal + '</span></span>';
              rowHdr.style.gridRow = String(gridRow);
              rowHdr.style.gridColumn = "1";
              grid.appendChild(rowHdr);
            }

            visibleXValues.forEach(function(xVal, colIndex) {
              var key = String(xVal) + "|" + String(yVal);
              var entry = cellMap[key];
              if (entry) {
                var cell = createVariantCell(entry.variant, entry.index);
                cell.style.gridRow = String(gridRow);
                cell.style.gridColumn = String(colIndex + 1 + colOffset);
                grid.appendChild(cell);
              }
            });
          });

          root.appendChild(grid);

          // Other (ungrouped) variants
          if (grouped.ungroupedVariants.length > 0) {
            var section = document.createElement("div");
            section.className = "other-variants-section";
            section.innerHTML = '<div class="other-variants-title">Other Variants</div>';
            var row = document.createElement("div");
            row.className = "other-variants-row";
            grouped.ungroupedVariants.forEach(function(entry) {
              row.appendChild(createVariantCell(entry.variant, entry.index));
            });
            var addTile = document.createElement("div");
            addTile.className = "add-variant-tile";
            addTile.innerHTML = '<span class="plus-icon">' + canvasIcon("add", 16) + '</span><span class="add-label">Add Variant</span>';
            addTile.addEventListener("click", function() {
              postVariantAction("Add variant", { type: "add-variant", source: selectedVariantIndex !== null ? canvasDoc.variants[selectedVariantIndex].scenarioName : null });
            });
            row.appendChild(addTile);
            section.appendChild(row);
            root.appendChild(section);
          }

          // Add Variant tile in ungrouped section
          if (!grouped.ungroupedVariants || grouped.ungroupedVariants.length === 0) {
            var addSection = document.createElement("div");
            addSection.className = "other-variants-section";
            var addRow = document.createElement("div");
            addRow.className = "other-variants-row";
            var addTile = document.createElement("div");
            addTile.className = "add-variant-tile";
            addTile.innerHTML = '<span class="plus-icon">' + canvasIcon("add", 16) + '</span><span class="add-label">Add Variant</span>';
            addTile.addEventListener("click", function() {
              postVariantAction("Add variant", { type: "add-variant", source: selectedVariantIndex !== null ? canvasDoc.variants[selectedVariantIndex].scenarioName : null });
            });
            addRow.appendChild(addTile);
            addSection.appendChild(addRow);
            root.appendChild(addSection);
          }
        }

        /* ---- Strip View ---- */
        function renderStripView(root) {
          var strip = document.createElement("div");
          strip.className = "strip-container";

          // Group variants
          var groups = {};
          var ungrouped = [];
          canvasDoc.variants.forEach(function(variant, idx) {
            var group = variant.variantGroup;
            if (group) {
              if (!groups[group]) groups[group] = [];
              groups[group].push({ variant: variant, index: idx });
            } else {
              ungrouped.push({ variant: variant, index: idx });
            }
          });

          // Render grouped variants
          var groupKeys = Object.keys(groups);
          groupKeys.forEach(function(groupName) {
            var header = document.createElement("div");
            header.className = "variant-group-header";
            header.textContent = groupName;
            strip.appendChild(header);
            groups[groupName].forEach(function(entry) {
              var card = document.createElement("div");
              card.className = "strip-card";
              card.appendChild(createVariantCell(entry.variant, entry.index));
              strip.appendChild(card);
            });
          });

          // Render ungrouped variants
          if (groupKeys.length > 0 && ungrouped.length > 0) {
            var header = document.createElement("div");
            header.className = "variant-group-header";
            header.textContent = "Other";
            strip.appendChild(header);
          }
          ungrouped.forEach(function(entry) {
            var card = document.createElement("div");
            card.className = "strip-card";
            card.appendChild(createVariantCell(entry.variant, entry.index));
            strip.appendChild(card);
          });

          // Add Variant tile
          var addTile = document.createElement("div");
          addTile.className = "strip-card";
          var addBtn = document.createElement("div");
          addBtn.className = "add-variant-tile";
          addBtn.innerHTML = '<span class="plus-icon">' + canvasIcon("add", 16) + '</span><span class="add-label">Add Variant</span>';
          addBtn.addEventListener("click", function() {
            postVariantAction("Add variant", { type: "add-variant", source: selectedVariantIndex !== null ? canvasDoc.variants[selectedVariantIndex].scenarioName : null });
          });
          addTile.appendChild(addBtn);
          strip.appendChild(addTile);

          root.appendChild(strip);
        }

        /* ---- Detail View ---- */
        function renderDetailView(root) {
          if (canvasDoc.variants.length === 0) return;
          if (detailIndex >= canvasDoc.variants.length) detailIndex = canvasDoc.variants.length - 1;
          if (detailIndex < 0) detailIndex = 0;

          var container = document.createElement("div");
          container.className = "detail-container";

          // Navigation
          var nav = document.createElement("div");
          nav.className = "detail-nav";
          var prevBtn = document.createElement("button");
          prevBtn.className = "detail-nav-btn";
          prevBtn.innerHTML = canvasIcon("chevron-left", 14) + '<span>Prev</span>';
          prevBtn.disabled = detailIndex === 0;
          prevBtn.addEventListener("click", function() {
            if (detailIndex > 0) { detailIndex--; selectedVariantIndex = detailIndex; selectedNodeId = null; renderAll(); }
          });
          nav.appendChild(prevBtn);

          var counter = document.createElement("span");
          counter.className = "detail-counter";
          counter.textContent = (detailIndex + 1) + " / " + canvasDoc.variants.length;
          nav.appendChild(counter);

          var nextBtn = document.createElement("button");
          nextBtn.className = "detail-nav-btn";
          nextBtn.innerHTML = '<span>Next</span>' + canvasIcon("chevron-right", 14);
          nextBtn.disabled = detailIndex === canvasDoc.variants.length - 1;
          nextBtn.addEventListener("click", function() {
            if (detailIndex < canvasDoc.variants.length - 1) { detailIndex++; selectedVariantIndex = detailIndex; selectedNodeId = null; renderAll(); }
          });
          nav.appendChild(nextBtn);
          container.appendChild(nav);

          // Variant
          var variant = canvasDoc.variants[detailIndex];
          selectedVariantIndex = detailIndex;

          var frame = document.createElement("div");
          frame.className = "detail-variant-frame";
          frame.appendChild(createVariantCell(variant, detailIndex));
          container.appendChild(frame);

          root.appendChild(container);
        }

        // Collapsed property-panel sections (persisted across re-renders)
        var collapsedPropSections = new Set();

        function startInlineRename(variant, idx) {
          var cell = document.getElementById("variant-cell-" + idx);
          if (!cell) return;
          var nameEl = cell.querySelector(".variant-label-name");
          if (!nameEl) return;
          var currentLabel = variant.variantLabel || variant.scenarioName;
          var input = document.createElement("input");
          input.type = "text";
          input.className = "inline-rename-input";
          input.value = currentLabel;
          nameEl.textContent = "";
          nameEl.appendChild(input);
          input.focus();
          input.select();

          function commit() {
            var newLabel = input.value.trim();
            if (newLabel && newLabel !== currentLabel) {
              postVariantAction("Rename variant", { type: "rename-variant", scenarioName: variant.scenarioName, newLabel: newLabel });
            }
            // Restore text (the full re-render from the host message will update it properly)
            nameEl.textContent = newLabel || currentLabel;
          }
          function cancel() {
            nameEl.textContent = currentLabel;
          }
          input.addEventListener("keydown", function(e) {
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            if (e.key === "Escape") { e.preventDefault(); cancel(); }
            e.stopPropagation();
          });
          input.addEventListener("blur", function() { commit(); });
          input.addEventListener("click", function(e) { e.stopPropagation(); });
          input.addEventListener("mousedown", function(e) { e.stopPropagation(); });
        }

        function showStateMenu(scenarioName, anchor) {
          var existing = document.getElementById("state-menu-popup");
          if (existing) existing.remove();

          var menu = document.createElement("div");
          menu.id = "state-menu-popup";
          menu.style.cssText = "position:fixed;z-index:9999;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:4px;min-width:120px;box-shadow:0 8px 24px rgba(0,0,0,0.3);";
          var rect = anchor.getBoundingClientRect();
          menu.style.left = rect.left + "px";
          menu.style.top = (rect.bottom + 4) + "px";

          var states = ["hover", "active", "focus", "disabled"];
          states.forEach(function(state) {
            var item = document.createElement("div");
            item.textContent = state.charAt(0).toUpperCase() + state.slice(1);
            item.style.cssText = "padding:6px 12px;cursor:pointer;border-radius:6px;font-size:12px;color:var(--ink);";
            item.addEventListener("mouseenter", function() { item.style.background = "var(--accent-soft)"; });
            item.addEventListener("mouseleave", function() { item.style.background = "transparent"; });
            item.addEventListener("click", function() {
              postVariantAction("Add " + state + " state", { type: "add-interaction-variant", scenarioName: scenarioName, state: state });
              menu.remove();
            });
            menu.appendChild(item);
          });

          document.body.appendChild(menu);
          var closeMenu = function(e) {
            if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("click", closeMenu); }
          };
          setTimeout(function() { document.addEventListener("click", closeMenu); }, 0);
        }

        function showVariantContextMenu(variant, idx, x, y) {
          var existing = document.getElementById("variant-context-menu");
          if (existing) existing.remove();

          var menu = document.createElement("div");
          menu.id = "variant-context-menu";
          menu.style.cssText = "position:fixed;z-index:9999;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:4px;min-width:140px;box-shadow:0 8px 24px rgba(0,0,0,0.3);";
          menu.style.left = x + "px";
          menu.style.top = y + "px";

          var actions = [
            { label: "Duplicate", handler: function() { postVariantAction("Duplicate variant", { type: "duplicate-variant", scenarioName: variant.scenarioName }); } },
            { label: "Rename", handler: function() {
              startInlineRename(variant, idx);
            }},
            { label: "Delete", handler: function() {
              if (confirm("Delete variant '" + (variant.variantLabel || variant.scenarioName) + "'?")) {
                postVariantAction("Delete variant", { type: "delete-variant", scenarioName: variant.scenarioName });
              }
            }, danger: true },
            { label: "Add State", handler: function() {
              var anchor = document.getElementById("variant-cell-" + idx);
              if (anchor) showStateMenu(variant.scenarioName, anchor);
            }}
          ];

          actions.forEach(function(action) {
            var item = document.createElement("div");
            item.textContent = action.label;
            item.style.cssText = "padding:6px 12px;cursor:pointer;border-radius:6px;font-size:12px;color:" + (action.danger ? "var(--critical)" : "var(--ink)") + ";";
            item.addEventListener("mouseenter", function() { item.style.background = "var(--accent-soft)"; });
            item.addEventListener("mouseleave", function() { item.style.background = "transparent"; });
            item.addEventListener("click", function() {
              menu.remove();
              action.handler();
            });
            menu.appendChild(item);
          });

          document.body.appendChild(menu);
          var closeMenu = function(e) {
            if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("click", closeMenu); }
          };
          setTimeout(function() { document.addEventListener("click", closeMenu); }, 0);
        }

        function createVariantCell(variant, idx) {
          const cell = document.createElement("div");
          cell.className = "variant-cell" + (selectedVariantIndex === idx ? " selected" : "");
          cell.id = "variant-cell-" + idx;
          cell.addEventListener("click", function(e) {
            e.stopPropagation();
            selectedVariantIndex = idx;
            selectedNodeId = null;
            if (viewMode === "detail") detailIndex = idx;
            renderAll();
          });
          cell.addEventListener("contextmenu", function(e) {
            e.preventDefault();
            e.stopPropagation();
            selectedVariantIndex = idx;
            selectedNodeId = null;
            renderAll();
            showVariantContextMenu(variant, idx, e.clientX, e.clientY);
          });

          var artboard = document.createElement("div");
          artboard.className = "variant-artboard";
          var artboardStage = document.createElement("div");
          artboardStage.className = "variant-artboard-stage";
          var artboardWidth = variant.schema.width || 480;
          artboard.style.width = (typeof artboardWidth === "number" ? artboardWidth + "px" : artboardWidth);
          // In matrix/strip view, scale down large artboards to fit
          if (viewMode !== "detail" && typeof artboardWidth === "number" && artboardWidth > 360) {
            artboard.style.zoom = String(360 / artboardWidth);
          }
          var artboardBody = document.createElement("div");
          artboardBody.className = "variant-artboard-body";
          var rendered = renderCanvasNode(variant.schema.root);
          rendered.style.pointerEvents = "auto";
          artboardBody.appendChild(rendered);
          if (variant.schemaSource !== "runtime" && variant.schemaSource !== "extracted") {
            var fidelityState = document.createElement("div");
            fidelityState.className = "variant-fidelity-state variant-fidelity-" + (variant.schemaSource || "source-fallback");
            fidelityState.textContent = variant.schemaSource === "hybrid"
              ? "Hybrid approximation"
              : "Source fallback";
            artboardBody.appendChild(fidelityState);
          }
          artboard.appendChild(artboardBody);
          artboardStage.appendChild(artboard);
          cell.appendChild(artboardStage);

          // Variant label with badges
          var label = document.createElement("div");
          label.className = "variant-label";

          var nameRow = document.createElement("span");
          nameRow.className = "variant-label-name";
          nameRow.textContent = variant.variantLabel || variant.scenarioName;
          label.appendChild(nameRow);

          // Interaction state badge
          if (variant.interactionState && variant.interactionState !== "default") {
            var stateBadge = document.createElement("span");
            stateBadge.className = "variant-badge variant-badge-state";
            stateBadge.textContent = variant.interactionState;
            label.appendChild(stateBadge);
          }

          // Breakpoint badge
          if (variant.breakpoint) {
            var bpBadge = document.createElement("span");
            bpBadge.className = "variant-badge variant-badge-breakpoint";
            bpBadge.textContent = variant.breakpoint;
            label.appendChild(bpBadge);
          }

          // Source badge
          if (variant.variantSource && variant.variantSource !== "manual") {
            var srcBadge = document.createElement("span");
            srcBadge.className = "variant-badge variant-badge-source";
            srcBadge.textContent = variant.variantSource;
            label.appendChild(srcBadge);
          }

          if (variant.schemaSource) {
            var renderSrcBadge = document.createElement("span");
            renderSrcBadge.className = "variant-badge variant-badge-render-source variant-badge-render-source-" + variant.schemaSource;
            renderSrcBadge.textContent = variant.schemaSource;
            label.appendChild(renderSrcBadge);
          }

          // Confidence badge
          var conf = variant.confidence || "unknown";
          var badgeSpan = document.createElement("span");
          badgeSpan.innerHTML = confidenceBadgeHtml(conf);
          label.appendChild(badgeSpan.firstElementChild);

          // Dirty indicator dot
          if (dirtyVariants.has(variant.scenarioName)) {
            var dirtyDot = document.createElement("span");
            dirtyDot.style.cssText = "width:6px;height:6px;border-radius:50%;background:#f59e0b;display:inline-block;margin-left:4px;";
            dirtyDot.title = "Unsaved changes";
            label.appendChild(dirtyDot);
          }

          cell.appendChild(label);

          // Variant actions live on the canvas, not in the global header.
          var actions = document.createElement("div");
          actions.className = "variant-actions";

          var renameBtn = document.createElement("button");
          renameBtn.className = "variant-action-btn";
          renameBtn.innerHTML = canvasIcon("edit-data", 12) + '<span>Label</span>';
          renameBtn.addEventListener("click", function(e) {
            e.stopPropagation();
            startInlineRename(variant, idx);
          });
          actions.appendChild(renameBtn);

          var dupBtn = document.createElement("button");
          dupBtn.className = "variant-action-btn";
          dupBtn.innerHTML = canvasIcon("save-as", 12) + '<span>Duplicate</span>';
          dupBtn.addEventListener("click", function(e) {
            e.stopPropagation();
            postVariantAction("Duplicate variant", { type: "duplicate-variant", scenarioName: variant.scenarioName });
          });
          actions.appendChild(dupBtn);

          var stateBtn = document.createElement("button");
          stateBtn.className = "variant-action-btn";
          stateBtn.innerHTML = canvasIcon("add", 12) + '<span>State</span>';
          stateBtn.addEventListener("click", function(e) {
            e.stopPropagation();
            showStateMenu(variant.scenarioName, e.target);
          });
          actions.appendChild(stateBtn);

          var delBtn = document.createElement("button");
          delBtn.className = "variant-action-btn";
          delBtn.innerHTML = canvasIcon("remove", 12) + '<span>Delete</span>';
          delBtn.style.color = "var(--critical)";
          delBtn.addEventListener("click", function(e) {
            e.stopPropagation();
            if (confirm("Delete variant '" + (variant.variantLabel || variant.scenarioName) + "'?")) {
              postVariantAction("Delete variant", { type: "delete-variant", scenarioName: variant.scenarioName });
            }
          });
          actions.appendChild(delBtn);

          cell.appendChild(actions);

          return cell;
        }

        function renderWritebackPanel() {
          var panel = document.getElementById("writeback-review-panel");
          if (!panel) return;
          if (!writebackState || writebackState.changes.length === 0) {
            panel.style.display = "none";
            return;
          }
          panel.style.display = "block";
          var ws = writebackState;
          var html = '<div class="wb-header">';
          html += '<div class="wb-title">Code Sync Results</div>';
          html += '<div class="wb-status wb-status-' + ws.overallStatus + '">' + formatWbStatus(ws.overallStatus) + '</div>';
          html += '</div>';

          // Summary bar
          html += '<div class="wb-summary">';
          if (ws.appliedCount > 0) html += '<span class="wb-count wb-applied">' + ws.appliedCount + ' applied</span>';
          if (ws.skippedCount > 0) html += '<span class="wb-count wb-skipped">' + ws.skippedCount + ' need review</span>';
          html += '</div>';

          // Change list
          html += '<div class="wb-changes">';
          ws.changes.forEach(function(change) {
            var statusCls = change.status === "applied-to-code" ? "wb-change-applied" :
                            change.status === "needs-ai-help" ? "wb-change-ai" : "wb-change-review";
            html += '<div class="wb-change ' + statusCls + '">';
            html += '<div class="wb-change-label">' + esc(change.label) + '</div>';
            html += '<div class="wb-change-detail">' + esc(change.reason) + '</div>';
            html += '<div class="wb-change-status">' + formatWbStatus(change.status) + '</div>';
            html += '</div>';
          });
          html += '</div>';

          // Actions
          var hasReviewable = ws.changes.some(function(c) { return c.status !== "applied-to-code"; });
          html += '<div class="wb-actions">';
          if (hasReviewable && ws.briefAvailable) {
            html += '<button class="wb-btn wb-btn-primary" id="wb-send-to-ai">Send to AI</button>';
            html += '<button class="wb-btn wb-btn-secondary" id="wb-copy-brief">Copy Brief</button>';
          }
          html += '<button class="wb-btn wb-btn-ghost" id="wb-open-brief">View Details</button>';
          html += '<button class="wb-btn wb-btn-ghost" id="wb-dismiss">Dismiss</button>';
          html += '</div>';

          // Advanced disclosure
          html += '<details class="wb-advanced"><summary>Advanced</summary>';
          html += '<div class="wb-advanced-content">';
          html += '<button class="wb-btn wb-btn-ghost" id="wb-open-patch-json">Open Patch Intent JSON</button>';
          html += '<button class="wb-btn wb-btn-ghost" id="wb-open-full-brief">Open Full Brief</button>';
          html += '</div></details>';

          panel.innerHTML = html;

          // Bind actions
          document.getElementById("wb-send-to-ai")?.addEventListener("click", function() {
            vscode.postMessage({ type: "send-to-ai", scenarioName: ws.scenarioName });
          });
          document.getElementById("wb-copy-brief")?.addEventListener("click", function() {
            vscode.postMessage({ type: "copy-ai-brief", scenarioName: ws.scenarioName });
          });
          document.getElementById("wb-open-brief")?.addEventListener("click", function() {
            vscode.postMessage({ type: "open-change-brief", scenarioName: ws.scenarioName });
          });
          document.getElementById("wb-open-patch-json")?.addEventListener("click", function() {
            vscode.postMessage({ type: "open-patch-intent", scenarioName: ws.scenarioName });
          });
          document.getElementById("wb-open-full-brief")?.addEventListener("click", function() {
            vscode.postMessage({ type: "open-change-brief", scenarioName: ws.scenarioName });
          });
          document.getElementById("wb-dismiss")?.addEventListener("click", function() {
            writebackState = null;
            renderWritebackPanel();
          });
        }

        function renderActivityLog() {
          var panel = document.getElementById("activity-log-panel");
          var list = document.getElementById("activity-log-list");
          if (!panel || !list) return;
          if (activityLog.length === 0) {
            panel.style.display = "none";
            return;
          }
          panel.style.display = "block";
          var html = "";
          activityLog.slice(0, 10).forEach(function(entry) {
            html += '<div class="activity-entry">';
            html += '<div class="activity-entry-header">';
            html += '<span class="activity-component">' + esc(entry.componentId) + '</span>';
            html += '<span class="activity-scenario">' + esc(entry.scenarioName) + '</span>';
            html += '</div>';
            html += '<div class="activity-entry-body">';
            html += '<span class="activity-summary">' + esc(entry.summary) + '</span>';
            html += '<span class="activity-status activity-status-' + entry.status + '">' + formatWbStatus(entry.status) + '</span>';
            html += '</div>';
            html += '</div>';
          });
          list.innerHTML = html;
        }

        function formatWbStatus(status) {
          var map = {
            "saved-in-variant": "Saved in variant",
            "applied-to-code": "Applied to code",
            "partially-applied": "Partially applied",
            "needs-ai-help": "Needs AI help",
            "needs-manual-review": "Needs review"
          };
          return map[status] || status;
        }

        function renderProperties() {
          const panel = document.getElementById("properties-panel");
          const meta = document.getElementById("selected-meta");
          panel.innerHTML = "";

          if (selectedVariantIndex === null) {
            // Component set view
            meta.textContent = canvasDoc.componentId;
            var html = '<div class="prop-section"><div class="prop-section-title">Component</div>';
            html += '<div class="prop-row"><div class="prop-field"><span class="prop-field-label">ID</span><input class="prop-field-input" value="' + esc(canvasDoc.componentId) + '" readonly tabindex="-1" /></div></div>';
            html += '<div class="prop-row"><div class="prop-field" style="height:auto;"><span class="prop-field-label">File</span><input class="prop-field-input" value="' + esc(canvasDoc.filePath) + '" readonly tabindex="-1" style="font-size:11px;padding:4px 6px;" /></div></div>';
            html += '</div>';

            html += '<div class="prop-section"><div class="prop-section-title">Variant Properties</div>';
            Object.entries(canvasDoc.propSchema).forEach(function(entry) {
              var name = entry[0], field = entry[1];
              var displayVal = field.values ? field.values.join(", ") : field.type;
              html += '<div class="prop-row">';
              html += '<span class="prop-inline-label">' + name + '</span>';
              html += '<div class="prop-field"><span class="prop-field-label">' + (field.type === "enum" ? "\\u25be" : field.type.charAt(0).toUpperCase()) + '</span><input class="prop-field-input" value="' + esc(displayVal) + '" readonly tabindex="-1" /></div>';
              html += '</div>';
            });
            html += '</div>';
            panel.innerHTML = html;
            return;
          }

          const variant = canvasDoc.variants[selectedVariantIndex];

          if (selectedNodeId) {
            // Node within a variant selected
            const node = findNode(variant.schema.root, selectedNodeId);
            if (!node) return;

            const designNode = variant.designSchema ? findDesignNode(variant.designSchema.root, selectedNodeId) : null;
            const semName = designNode
              ? (showRawLabels && designNode.rawName ? designNode.rawName : designNode.semanticName)
              : (node.label || node.name || node.id);

            meta.innerHTML = '<div class="breadcrumb">' +
              canvasDoc.componentId +
              '<span class="breadcrumb-sep">\\u203a</span>' +
              variant.scenarioName +
              '<span class="breadcrumb-sep">\\u203a</span>' +
              semName +
              '</div>';

            renderNodeProperties(panel, node, designNode);
            return;
          }

          // Variant selected — Figma-style
          const scenarioLabel = variant.scenarioName;
          meta.textContent = scenarioLabel;

          var html = '<div class="prop-section"><div class="prop-section-title">Scenario</div>';
          html += '<div class="prop-row"><div class="prop-field"><span class="prop-field-label">Name</span><input class="prop-field-input" value="' + esc(scenarioLabel) + '" readonly tabindex="-1" /></div></div>';
          html += '<div class="prop-row"><div class="prop-field"><span class="prop-field-label">Comp</span><input class="prop-field-input" value="' + esc(variant.schema.componentId) + '" readonly tabindex="-1" /></div></div>';
          if (variant.description) {
            html += '<div class="prop-row"><div class="prop-field" style="height:auto;"><span class="prop-field-label">Desc</span><input class="prop-field-input" value="' + esc(variant.description) + '" readonly tabindex="-1" style="padding:4px 6px;" /></div></div>';
          }
          if (variant.confidence) {
            html += '<div class="prop-row"><span class="prop-inline-label">Confidence</span><div class="prop-field"><span class="prop-field-label">\\u2713</span><input class="prop-field-input" value="' + esc(variant.confidence) + '" readonly tabindex="-1" /></div></div>';
          }
          if (variant.schemaSource) {
            html += '<div class="prop-row"><span class="prop-inline-label">Source</span><div class="prop-field"><span class="prop-field-label">Src</span><input class="prop-field-input" value="' + esc(variant.schemaSource) + '" readonly tabindex="-1" /></div></div>';
          }
          if (variant.fidelityScore != null) {
            html += '<div class="prop-row"><span class="prop-inline-label">Fidelity</span><div class="prop-field"><span class="prop-field-label">%</span><input class="prop-field-input" value="' + esc(String(variant.fidelityScore)) + '" readonly tabindex="-1" /></div></div>';
          }
          html += '</div>';

          // Variant properties as compact Figma-style rows
          var mergedEntries = Object.entries(variant.mergedProps || {});
          if (mergedEntries.length > 0) {
            html += '<div class="prop-section"><div class="prop-section-title">Variant Properties</div>';
            mergedEntries.forEach(function(entry) {
              var name = entry[0], value = entry[1];
              var displayVal = typeof value === "object" ? JSON.stringify(value) : String(value);
              html += '<div class="prop-row">';
              html += '<span class="prop-inline-label">' + name + '</span>';
              html += '<div class="prop-field"><span class="prop-field-label">=</span><input class="prop-field-input" value="' + esc(displayVal) + '" readonly tabindex="-1" /></div>';
              html += '</div>';
            });
            html += '</div>';
          }

          panel.innerHTML = html;
          renderWritebackPanel();
          renderActivityLog();
        }

        /* ---- Master render ---- */
        function renderAll() {
          ensureVariantSelection();
          renderPages();
          renderLayers();
          renderViewModeButtons();
          renderCanvas();
          renderProperties();
          updateToolbarContext();
          syncPreviewScenarioFromSelection(false);

          // Scroll selected layer tree node into view
          if (selectedNodeId) {
            var activeTreeNode = document.querySelector("#layer-tree .tree-node.active > .tree-row");
            if (activeTreeNode) activeTreeNode.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
          // Scroll properties panel to top when selection changes
          var propsEl = document.getElementById("properties-panel");
          if (propsEl) propsEl.scrollTop = 0;
        }

        // ---- Preview overlay toggle (unified canvas) ----
        let previewOverlayVisible = false;
        const canvasArea = document.getElementById("canvas-area");
        const previewArea = document.getElementById("preview-area");
        const canvasControls = document.getElementById("canvas-controls");
        const previewControls = document.getElementById("preview-controls");
        const previewFrame = document.getElementById("preview-frame");

        function togglePreviewOverlay() {
          previewOverlayVisible = !previewOverlayVisible;
          if (previewArea) previewArea.classList.toggle("overlay-visible", previewOverlayVisible);
          document.querySelectorAll('[data-toggle="preview-overlay"]').forEach(function(btn) {
            btn.classList.toggle("active", previewOverlayVisible);
          });
          if (previewOverlayVisible) {
            syncPreviewScenarioFromSelection(false);
            scheduleAutoRuntimeCapture("preview-overlay-open");
          }
        }

        document.querySelectorAll('[data-toggle="preview-overlay"]').forEach(function(btn) {
          btn.addEventListener("click", function() { togglePreviewOverlay(); });
        });
        document.getElementById("preview-close")?.addEventListener("click", function() {
          if (previewOverlayVisible) togglePreviewOverlay();
        });

        // Preview controls
        document.getElementById("preview-reload")?.addEventListener("click", function() {
          if (previewFrame) previewFrame.src = previewFrame.src;
        });
        document.getElementById("open-preview-tab")?.addEventListener("click", function() {
          if (!previewOverlayVisible) togglePreviewOverlay();
        });
        document.getElementById("preview-capture-inline")?.addEventListener("click", function() {
          try {
            requestRuntimeCapture("manual-inline-capture");
          } catch (err) {
            vscode.postMessage({ type: "capture-error", message: "Cannot reach preview iframe." });
          }
        });
        document.getElementById("preview-open-external")?.addEventListener("click", function() {
          vscode.postMessage({ type: "open-external", url: previewFrame?.src || "" });
        });
        document.getElementById("preview-capture")?.addEventListener("click", function() {
          try {
            requestRuntimeCapture("manual-preview-capture");
          } catch (err) {
            vscode.postMessage({ type: "capture-error", message: "Cannot reach preview iframe." });
          }
        });
        previewFrame?.addEventListener("load", function() {
          previewBridgeReady = false;
          var activeVariant = getCaptureTargetVariant();
          updateVariantRuntimeStatus(activeVariant ? activeVariant.scenarioName : null, "preview-loading");
          // Re-probe for bridge readiness after iframe settles
          setTimeout(function() {
            if (!previewBridgeReady && previewFrame && previewFrame.contentWindow) {
              try {
                previewFrame.contentWindow.postMessage({ type: "scenario-bridge-ping" }, "*");
              } catch (e) {}
            }
          }, 2000);
          scheduleAutoRuntimeCapture("preview-frame-load");
        });
        document.getElementById("open-live-preview")?.addEventListener("click", function() {
          vscode.postMessage({ type: "open-live-preview" });
        });
        document.getElementById("save-variant-btn")?.addEventListener("click", function() {
          var variant = getSelectedVariant();
          if (!variant) return;
          vscode.postMessage({ type: "save-variant", scenarioName: variant.scenarioName, schema: variant.schema });
          // Flash save button to confirm
          var btn = document.getElementById("save-variant-btn");
          if (btn) {
            var origText = btn.textContent;
            var origBg = btn.style.background;
            btn.textContent = "Saved";
            btn.style.background = "var(--vscode-testing-runAction, var(--confidence-exact))";
            btn.style.boxShadow = "";
            dirtyVariants.delete(variant.scenarioName);
            setTimeout(function() {
              btn.textContent = "Save";
              btn.style.background = origBg;
              updateToolbarContext();
              renderCanvas();
            }, 1200);
          }
        });
        document.getElementById("save-as-new-variant-btn")?.addEventListener("click", function() {
          var variant = getSelectedVariant();
          if (!variant) return;
          var defaultLabel = (variant.variantLabel || variant.scenarioName) + " Copy";
          var newLabel = prompt("New variant label:", defaultLabel);
          if (!newLabel) return;
          vscode.postMessage({
            type: "save-as-new-variant",
            sourceScenarioName: variant.scenarioName,
            newLabel: newLabel,
            schema: variant.schema,
          });
        });
        document.getElementById("edit-mock-data")?.addEventListener("click", function() {
          vscode.postMessage({ type: "edit-mock-data", componentId: canvasDoc.componentId });
        });
        document.getElementById("generate-brief")?.addEventListener("click", function() {
          vscode.postMessage({ type: "generate-brief", componentId: canvasDoc.componentId });
        });
        document.getElementById("sync-to-code-btn")?.addEventListener("click", function() {
          var variant = getSelectedVariant();
          if (!variant) return;
          syncInProgress = true;
          var btn = document.getElementById("sync-to-code-btn");
          if (btn) { btn.textContent = "Syncing..."; btn.setAttribute("disabled", "disabled"); }
          vscode.postMessage({ type: "sync-to-code", scenarioName: variant.scenarioName, schema: variant.schema });
        });
        window.addEventListener("message", function(event) {
          if (event.data && event.data.type === "scenario-bridge-ready") {
            previewBridgeReady = true;
            var bridgeVariant = getCaptureTargetVariant();
            updateVariantRuntimeStatus(bridgeVariant ? bridgeVariant.scenarioName : null, "bridge-ready");
            vscode.postMessage({
              type: "preview-bridge-ready",
              scenarioName: bridgeVariant ? bridgeVariant.scenarioName : null,
              requestId: pendingCaptureRequestId
            });
            scheduleAutoRuntimeCapture("bridge-ready");
            // Bridge is ready — if auto-queue is waiting, kick it
            if (!autoCaptureQueueRunning) {
              var anyUncaptured = canvasDoc.variants.some(function(v) { return variantNeedsRuntimeCapture(v); });
              if (anyUncaptured) startAutoCaptureQueue();
            }
          }
          if (event.data && event.data.type === "scenario-capture-response" && event.data.captured) {
            if (pendingCaptureTimeout) {
              clearTimeout(pendingCaptureTimeout);
              pendingCaptureTimeout = null;
            }
            var activeVariant = getCaptureTargetVariant();
            vscode.postMessage({
              type: "captured-props",
              captured: event.data.captured,
              runtimeCapture: event.data.runtimeCapture,
              scenarioName: activeVariant ? activeVariant.scenarioName : null,
              requestId: event.data.requestId || pendingCaptureRequestId
            });
            pendingCaptureRequestId = null;
          }
          if (event.data && event.data.type === "update-preview-url" && event.data.url) {
            currentPreviewScenarioName = event.data.scenarioName || currentPreviewScenarioName;
            previewBridgeReady = false;
            if (previewFrame) {
              previewFrame.src = event.data.url;
            }
          }
          if (event.data && event.data.type === "update-runtime-status" && event.data.scenarioName) {
            updateVariantRuntimeStatus(event.data.scenarioName, event.data.runtimeState, event.data);
            renderAll();
            // Advance auto-capture queue when a variant capture completes
            if (event.data.runtimeState === "capture-saved" && autoCaptureQueueRunning) {
              var queueKey = event.data.scenarioName + "::auto-queue";
              autoCaptureRequested.add(queueKey);
              autoCaptureQueueIndex++;
              setTimeout(function() { advanceAutoCaptureQueue(); }, 500);
            }
          }
          // Handle full document reload from the extension controller
          if (event.data && event.data.type === "update-document" && event.data.document) {
            var newDoc = event.data.document;
            canvasDoc.variants = newDoc.variants;
            canvasDoc.propSchema = newDoc.propSchema;
            canvasDoc.tokens = newDoc.tokens;
            canvasDoc.axisConfig = newDoc.axisConfig;
            canvasDoc.generationWarnings = newDoc.generationWarnings;
            if (event.data.selectVariant) {
              var idx = canvasDoc.variants.findIndex(function(v) { return v.scenarioName === event.data.selectVariant; });
              if (idx >= 0) { selectedVariantIndex = idx; selectedNodeId = null; }
            }
            renderAll();
          }
        });
`;

  // ── 5. Interactions (zoom, pan, keyboard, property editing) ──────
  const interactionsScript = getInteractionsScript(nonce);

  // ── 6. Boot ──────────────────────────────────────────────────────
  const boot = `
        ensureVariantSelection();
        vscode.postMessage({ type: "ready" });
        if (previewFrame) {
          previewFrame.src = ${previewUrlJson};
        }
        renderAll();
        syncPreviewScenarioFromSelection(true);
        var initialVariant = getCaptureTargetVariant();
        updateVariantRuntimeStatus(initialVariant ? initialVariant.scenarioName : null, "preview-loading");
        scheduleAutoRuntimeCapture("canvas-boot");
        // Start auto-capture pipeline for all variants that lack runtime capture
        var hasUncapturedVariants = canvasDoc.variants.some(function(v) { return variantNeedsRuntimeCapture(v); });
        if (hasUncapturedVariants) {
          setTimeout(function() { startAutoCaptureQueue(); }, 2000);
        }
`;

  // Concatenate all parts into one <script> block
  return `<script nonce="${nonce}">` +
    iconsScript +
    stateAndHelpers +
    rendererScript +
    panelsScript +
    orchestrator +
    interactionsScript +
    boot +
    `      </script>`;
}
