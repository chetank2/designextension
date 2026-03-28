/**
 * Canvas interaction handlers — zoom, pan, keyboard shortcuts, property editing,
 * and UI event wiring.
 *
 * Returns a string of JavaScript to be concatenated into the webview <script> block.
 * All functions reference shared variables and functions declared in canvas-script.ts,
 * canvas-renderer.ts, and canvas-panels.ts.
 */
export function getInteractionsScript(_nonce: string): string {
  return `
        // View mode button handlers
        document.getElementById("canvas-controls").addEventListener("click", function(e) {
          var btn = e.target.closest(".view-mode-btn");
          if (!btn) return;
          var mode = btn.getAttribute("data-mode");
          if (mode && mode !== viewMode) {
            viewMode = mode;
            if (mode === "detail" && selectedVariantIndex !== null) detailIndex = selectedVariantIndex;
            renderAll();
          }
        });

        document.querySelectorAll(".toolbar-toggle").forEach(function(btn) {
          btn.addEventListener("click", function() {
            var toggle = btn.getAttribute("data-toggle");
            if (toggle === "warnings") {
              showWarnings = !showWarnings;
            } else if (toggle === "placeholders") {
              showPlaceholders = !showPlaceholders;
            } else if (toggle === "raw-labels") {
              showRawLabels = !showRawLabels;
              btn.textContent = showRawLabels ? "Raw Labels" : "Semantic Labels";
            }
            btn.classList.toggle("active", toggle === "warnings" ? showWarnings : toggle === "placeholders" ? showPlaceholders : showRawLabels);
            renderAll();
          });
        });
        document.getElementById("zoom-in")?.addEventListener("click", function() {
          zoomPercent = Math.min(500, zoomPercent + 10);
          renderCanvas();
          updateToolbarContext();
        });
        document.getElementById("zoom-out")?.addEventListener("click", function() {
          zoomPercent = Math.max(10, zoomPercent - 10);
          renderCanvas();
          updateToolbarContext();
        });
        document.getElementById("zoom-fit")?.addEventListener("click", function() {
          var area = document.getElementById("canvas-area");
          var root = document.getElementById("canvas-root");
          if (area && root) {
            // Temporarily reset transform to measure natural content size
            root.style.transform = "none";
            var contentRect = root.getBoundingClientRect();
            var areaRect = area.getBoundingClientRect();
            root.style.transform = "";
            var contentW = contentRect.width || 1;
            var contentH = contentRect.height || 1;
            var padding = 40; // px margin around content
            var scaleX = (areaRect.width - padding * 2) / contentW;
            var scaleY = (areaRect.height - padding * 2) / contentH;
            var fitScale = Math.min(scaleX, scaleY, 2); // cap at 200%
            fitScale = Math.max(fitScale, 0.1); // floor at 10%
            zoomPercent = Math.round(fitScale * 100);
            // Center content
            panX = (areaRect.width - contentW * fitScale) / 2;
            panY = (areaRect.height - contentH * fitScale) / 2;
          } else {
            zoomPercent = 100;
            panX = 0;
            panY = 0;
          }
          renderCanvas();
          updateToolbarContext();
        });

        // Wheel zoom (Ctrl+wheel or pinch gesture on trackpad)
        var panCanvasArea = document.getElementById("canvas-area");
        if (panCanvasArea) {
          panCanvasArea.addEventListener("wheel", function(e) {
            // Trackpad pinch fires as wheel with ctrlKey=true
            // Mouse wheel with Ctrl also zooms
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              e.stopPropagation();

              var rect = panCanvasArea.getBoundingClientRect();
              var mouseX = e.clientX - rect.left;
              var mouseY = e.clientY - rect.top;

              var oldZoom = zoomPercent / 100;
              // Pinch gives small deltaY values; mouse wheel gives larger ones
              var zoomDelta = -e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 10 ? 8 : 0.5);
              zoomPercent = Math.min(500, Math.max(10, zoomPercent + zoomDelta));
              var newZoom = zoomPercent / 100;

              // Adjust pan so zoom centers on cursor
              panX = mouseX - (mouseX - panX) * (newZoom / oldZoom);
              panY = mouseY - (mouseY - panY) * (newZoom / oldZoom);

              renderCanvas();
              updateToolbarContext();
            } else {
              // Regular scroll — pan the canvas
              // Don't preventDefault to allow native scrollbar behavior
              // But if the canvas has no scrollbar overflow, pan manually
            }
          }, { passive: false });

          // Canvas pan: middle-click, space+drag, or left-click on empty space
          panCanvasArea.addEventListener("mousedown", function(e) {
            // Middle mouse button (button 1) or space+left click
            if (e.button === 1 || (e.button === 0 && spaceHeld)) {
              e.preventDefault();
              isPanning = true;
              panStartX = e.clientX - panX;
              panStartY = e.clientY - panY;
              panCanvasArea.style.cursor = "grabbing";
              return;
            }
            // Left-click on empty canvas space (not on a node) — pan
            if (e.button === 0 && (e.target === panCanvasArea || e.target === document.getElementById("canvas-root") || (e.target && e.target.classList && e.target.classList.contains("variant-cell")))) {
              e.preventDefault();
              isPanning = true;
              panStartX = e.clientX - panX;
              panStartY = e.clientY - panY;
              panCanvasArea.style.cursor = "grabbing";
            }
          });

          window.addEventListener("mousemove", function(e) {
            if (!isPanning) return;
            panX = e.clientX - panStartX;
            panY = e.clientY - panStartY;
            var root = document.getElementById("canvas-root");
            if (root) {
              root.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + (zoomPercent / 100) + ")";
            }
          });

          window.addEventListener("mouseup", function(e) {
            if (isPanning) {
              isPanning = false;
              panCanvasArea.style.cursor = "";
            }
          });

          // Space key for pan mode
          window.addEventListener("keydown", function(e) {
            if (e.code === "Space" && !e.repeat && e.target === document.body) {
              e.preventDefault();
              spaceHeld = true;
              panCanvasArea.style.cursor = "grab";
            }
          });

          window.addEventListener("keyup", function(e) {
            if (e.code === "Space") {
              spaceHeld = false;
              if (!isPanning) panCanvasArea.style.cursor = "";
            }
          });
        }
        // (duplicate toolbar-toggle binding removed — handled above)

        window.addEventListener("message", (event) => {
          const message = event.data;
          if (message.type === "update-document") {
            // Check if this update is the result of a variant action we initiated
            var _pending = pendingVariantAction;
            pendingVariantAction = null;

            Object.assign(canvasDoc, message.document);
            // Rebuild token lookup from updated tokens
            canvasTokenList.length = 0;
            (canvasDoc.tokens || []).forEach(function(t) { canvasTokenList.push(t); });
            Object.keys(canvasTokens).forEach(function(k) { delete canvasTokens[k]; });
            canvasTokenList.forEach(function(t) { if (t && t.name) canvasTokens[t.name] = t.value; });

            dirtyVariants.clear();
            selectedNodeId = null;
            // If a selectVariant hint was provided, find and select it
            if (message.selectVariant) {
              var idx = canvasDoc.variants.findIndex(function(v) { return v.scenarioName === message.selectVariant; });
              selectedVariantIndex = idx >= 0 ? idx : (canvasDoc.variants.length > 0 ? 0 : null);
            } else {
              selectedVariantIndex = canvasDoc.variants.length > 0 ? 0 : null;
            }

            if (_pending) {
              // This update resulted from a variant-level action — push undo entry, preserve history
              var afterVariants = cloneVariants(canvasDoc.variants);
              pushVariantUndoEntry(
                _pending.label,
                _pending.beforeVariants,
                afterVariants,
                _pending.beforeVariantIndex,
                selectedVariantIndex
              );
            } else {
              // External update (e.g. switch-page) — clear undo/redo history
              undoStack.length = 0;
              redoStack.length = 0;
            }

            viewMode = getDefaultViewMode();
            if (selectedVariantIndex !== null && viewMode === "detail") detailIndex = selectedVariantIndex;
            renderAll();
            if (typeof scheduleAutoRuntimeCapture === "function") scheduleAutoRuntimeCapture("document-update");
          }
          if (message.type === "writeback-result") {
            syncInProgress = false;
            writebackState = message.state;
            // Add to activity log
            if (message.state) {
              activityLog.unshift({
                componentId: message.state.componentId,
                scenarioName: message.state.scenarioName,
                timestamp: new Date().toISOString(),
                changeCount: message.state.changes.length,
                status: message.state.overallStatus,
                summary: message.state.appliedCount + " applied, " + message.state.skippedCount + " need review"
              });
              if (activityLog.length > 20) activityLog.length = 20;
            }
            renderWritebackPanel();
            renderActivityLog();
            updateToolbarContext();
            var btn = document.getElementById("sync-to-code-btn");
            if (btn) { btn.textContent = "Sync to Code"; btn.removeAttribute("disabled"); }
          }
        });

        // ---- Property change handler: update node + re-render canvas ----
        var propsPanel = document.getElementById("properties-panel");

        propsPanel.addEventListener("change", function(e) {
          var el = e.target;
          var prop = el.getAttribute("data-prop");
          if (!prop || selectedVariantIndex === null || !selectedNodeId) return;

          var variant = canvasDoc.variants[selectedVariantIndex];
          var node = findNode(variant.schema.root, selectedNodeId);
          if (!node) return;

          var beforeSnapshot = cloneSchema(variant.schema);
          applyPropChange(node, prop, el.value);
          var afterSnapshot = cloneSchema(variant.schema);
          if (JSON.stringify(beforeSnapshot) !== JSON.stringify(afterSnapshot)) {
            pushUndoEntry("Change " + prop, beforeSnapshot, afterSnapshot, variant.scenarioName);
          }
          markSelectedVariantDirty();
          renderCanvasOnly();
        });

        // Handle flow/align toggle buttons, checkboxes, text align
        propsPanel.addEventListener("click", function(e) {
          // Section collapse toggle — handle before variant/node check
          var sectionToggle = e.target.closest("[data-section-toggle]");
          if (sectionToggle) {
            var sectionId = sectionToggle.getAttribute("data-section-toggle");
            var section = sectionToggle.closest("[data-section-id]");
            var body = section ? section.querySelector(".prop-section-body") : null;
            var chevron = sectionToggle.querySelector(".prop-section-chevron");
            if (body) {
              if (collapsedPropSections.has(sectionId)) {
                collapsedPropSections.delete(sectionId);
                body.style.display = "";
                if (chevron) chevron.classList.remove("collapsed");
              } else {
                collapsedPropSections.add(sectionId);
                body.style.display = "none";
                if (chevron) chevron.classList.add("collapsed");
              }
            }
            return;
          }

          if (selectedVariantIndex === null || !selectedNodeId) return;
          var variant = canvasDoc.variants[selectedVariantIndex];
          var node = findNode(variant.schema.root, selectedNodeId);
          if (!node) return;

          // Snapshot before any click-based mutation
          var _clickBefore = cloneSchema(variant.schema);
          function _pushClickUndo(label) {
            var _clickAfter = cloneSchema(variant.schema);
            if (JSON.stringify(_clickBefore) !== JSON.stringify(_clickAfter)) {
              pushUndoEntry(label, _clickBefore, _clickAfter, variant.scenarioName);
            }
          }

          // Flow toggle
          var toggleBtn = e.target.closest(".toggle-btn[title]");
          if (toggleBtn && !toggleBtn.hasAttribute("data-textalign")) {
            if (toggleBtn.hasAttribute("disabled")) return;
            var dirs = ["horizontal", "vertical", "wrap", "grid"];
            var group = toggleBtn.parentElement;
            var buttons = group.querySelectorAll(".toggle-btn");
            buttons.forEach(function(btn, i) {
              btn.classList.toggle("active", btn === toggleBtn);
              if (btn === toggleBtn && dirs[i]) {
                var css = (node.styleHints && node.styleHints.css) || {};
                node.styleHints = node.styleHints || {};
                node.styleHints.css = css;
                if (dirs[i] === "horizontal") {
                  node.layout = "horizontal";
                  css.display = "flex";
                  css.flexDirection = "row";
                  delete css.flexWrap;
                  delete css.gridTemplateColumns;
                  delete css.gridTemplateRows;
                  delete css.columnGap;
                  delete css.rowGap;
                } else if (dirs[i] === "vertical") {
                  node.layout = "vertical";
                  css.display = "flex";
                  css.flexDirection = "column";
                  delete css.flexWrap;
                  delete css.gridTemplateColumns;
                  delete css.gridTemplateRows;
                  delete css.columnGap;
                  delete css.rowGap;
                } else if (dirs[i] === "wrap") {
                  node.layout = "wrap";
                  css.display = "flex";
                  css.flexDirection = "row";
                  css.flexWrap = "wrap";
                } else if (dirs[i] === "grid") {
                  node.layout = "grid";
                  css.display = "grid";
                  if (!css.gridTemplateColumns) css.gridTemplateColumns = "repeat(auto-fit, minmax(180px, 1fr))";
                  if (!css.columnGap && node.gap != null) css.columnGap = cssSize(node.gap) || String(node.gap);
                  if (!css.rowGap && node.gap != null) css.rowGap = cssSize(node.gap) || String(node.gap);
                  delete css.flexWrap;
                }
              }
            });
            _pushClickUndo("Change layout");
            markSelectedVariantDirty();
            renderCanvasOnly();
            return;
          }

          // Text align toggle
          var alignBtn = e.target.closest("[data-textalign]");
          if (alignBtn) {
            node.textAlign = alignBtn.getAttribute("data-textalign");
            var group = alignBtn.parentElement;
            group.querySelectorAll(".toggle-btn").forEach(function(btn) {
              btn.classList.toggle("active", btn === alignBtn);
            });
            _pushClickUndo("Change text align");
            markSelectedVariantDirty();
            renderCanvasOnly();
            return;
          }

          // Alignment grid — update visual + node alignment properties
          var alignCell = e.target.closest(".align-cell");
          if (alignCell) {
            var grid = alignCell.parentElement;
            grid.querySelectorAll(".align-cell").forEach(function(c) { c.classList.remove("active"); c.textContent = "\\u00B7"; });
            alignCell.classList.add("active");
            var icons = { TL:"\\u2196", TC:"\\u2191", TR:"\\u2197", ML:"\\u2190", MC:"\\u2261", MR:"\\u2192", BL:"\\u2199", BC:"\\u2193", BR:"\\u2198" };
            var pos = alignCell.getAttribute("data-align");
            alignCell.textContent = icons[pos] || "\\u2261";
            // Map grid position to alignment properties
            var hMap = { L: "flex-start", C: "center", R: "flex-end" };
            var vMap = { T: "flex-start", M: "center", B: "flex-end" };
            if (pos && pos.length === 2) {
              node.alignItems = vMap[pos[0]] || "center";
              node.justifyContent = hMap[pos[1]] || "center";
              _pushClickUndo("Change alignment");
              markSelectedVariantDirty();
              renderCanvasOnly();
            }
            return;
          }

          // Checkbox toggle — update node properties
          var checkbox = e.target.closest(".prop-checkbox-box");
          if (checkbox) {
            checkbox.classList.toggle("checked");
            var label = checkbox.parentElement;
            var labelText = label ? label.textContent.trim() : "";
            if (labelText.indexOf("Clip") !== -1) {
              node.clipContent = checkbox.classList.contains("checked");
              _pushClickUndo("Toggle clip content");
              markSelectedVariantDirty();
              renderCanvasOnly();
            }
            return;
          }

          // Flip buttons
          var actionBtn = e.target.closest("[data-action]");
          if (actionBtn) {
            var action = actionBtn.getAttribute("data-action");
            if (action === "flipH") {
              node.scaleX = (node.scaleX || 1) * -1;
            } else if (action === "flipV") {
              node.scaleY = (node.scaleY || 1) * -1;
            }
            _pushClickUndo("Flip " + (action === "flipH" ? "horizontal" : "vertical"));
            markSelectedVariantDirty();
            renderCanvasOnly();
            return;
          }

          // Color picker button — open native color input positioned near button
          var pickerBtn = e.target.closest(".color-picker-btn");
          if (pickerBtn) {
            var colorRow = pickerBtn.closest(".color-row");
            if (colorRow) {
              var hexInput = colorRow.querySelector(".color-hex");
              if (hexInput) {
                var rect = pickerBtn.getBoundingClientRect();
                var tempPicker = document.createElement("input");
                tempPicker.type = "color";
                tempPicker.value = hexInput.value && hexInput.value.match(/^#[0-9a-fA-F]{3,8}$/) ? hexInput.value : "#000000";
                tempPicker.style.position = "fixed";
                tempPicker.style.left = (rect.left - 40) + "px";
                tempPicker.style.top = (rect.bottom + 4) + "px";
                tempPicker.style.width = "1px";
                tempPicker.style.height = "1px";
                tempPicker.style.opacity = "0.01";
                tempPicker.style.pointerEvents = "none";
                tempPicker.style.zIndex = "99999";
                document.body.appendChild(tempPicker);
                tempPicker.addEventListener("input", function() {
                  hexInput.value = tempPicker.value.toUpperCase();
                  var swatch = colorRow.querySelector(".color-swatch");
                  if (swatch) swatch.style.background = tempPicker.value;
                  hexInput.dispatchEvent(new Event("change", { bubbles: true }));
                });
                tempPicker.addEventListener("change", function() {
                  if (tempPicker.parentNode) document.body.removeChild(tempPicker);
                });
                tempPicker.click();
              }
            }
            return;
          }

          // Color swatch click — also open picker
          var swatch = e.target.closest(".color-swatch");
          if (swatch) {
            var swatchRow = swatch.closest(".color-row");
            var swatchPickerBtn = swatchRow ? swatchRow.querySelector(".color-picker-btn") : null;
            if (swatchPickerBtn) swatchPickerBtn.click();
            return;
          }

          // Color remove button
          var removeBtn = e.target.closest(".color-remove-btn");
          if (removeBtn) {
            var removeSection = removeBtn.closest(".prop-section");
            var titleEl = removeSection ? removeSection.querySelector(".prop-section-title") : null;
            var secName = titleEl ? titleEl.textContent.replace("+","").replace("\\u2212","").trim() : "";
            var removeRow = removeBtn.closest(".color-row");
            if (!removeRow) return;
            var allRows = removeSection.querySelectorAll(".color-row");
            var rowIdx = Array.from(allRows).indexOf(removeRow);
            if (rowIdx < 0) return;
            if (secName === "Fill" && node.fills) {
              node.fills.splice(rowIdx, 1);
            } else if (secName === "Stroke" && node.strokes) {
              node.strokes.splice(rowIdx, 1);
            }
            _pushClickUndo("Remove " + (secName || "item"));
            markSelectedVariantDirty();
            renderCanvasOnly();
            renderProperties();
            return;
          }

          // Section + button — add new fill/stroke/effect
          var addBtn = e.target.closest(".section-add-btn");
          if (addBtn) {
            var sectionTitle = addBtn.parentElement;
            var titleText = sectionTitle ? sectionTitle.textContent.replace("+","").trim() : "";
            if (titleText === "Fill") {
              if (!node.fills) node.fills = [];
              node.fills.push({ type: "solid", color: "#CCCCCC" });
            } else if (titleText === "Stroke") {
              if (!node.strokes) node.strokes = [];
              node.strokes.push({ color: "#000000", width: 1 });
            } else if (titleText === "Effects") {
              if (!node.effects) node.effects = [];
              node.effects.push({ type: "shadow", value: "0 2px 4px rgba(0,0,0,0.1)" });
            }
            _pushClickUndo("Add " + (titleText || "item"));
            markSelectedVariantDirty();
            renderCanvasOnly();
            renderProperties();
            return;
          }
        });

        // ---- Undo/Redo toolbar buttons ----
        document.getElementById("undo-btn")?.addEventListener("click", function() {
          undoCanvasAction();
        });
        document.getElementById("redo-btn")?.addEventListener("click", function() {
          redoCanvasAction();
        });

        // ---- Universal keyboard shortcuts ----
        window.addEventListener("keydown", function(e) {
          // Don't intercept when a text input/textarea/select is focused
          // (let native text editing work), unless it's Cmd/Ctrl combos
          var tag = e.target.tagName;
          var isInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
          var isMod = e.metaKey || e.ctrlKey;

          // Undo: Cmd/Ctrl+Z (without Shift)
          if (isMod && !e.shiftKey && e.key === "z") {
            if (isInput && !canUndo()) return; // let native text undo work
            e.preventDefault();
            undoCanvasAction();
            return;
          }

          // Redo: Cmd/Ctrl+Shift+Z or Cmd/Ctrl+Y
          if ((isMod && e.shiftKey && e.key === "z") || (isMod && e.key === "y")) {
            if (isInput && !canRedo()) return;
            e.preventDefault();
            redoCanvasAction();
            return;
          }

          // Save: Cmd/Ctrl+S
          if (isMod && !e.shiftKey && e.key === "s") {
            e.preventDefault();
            var saveBtn = document.getElementById("save-variant-btn");
            if (saveBtn && !saveBtn.hasAttribute("disabled")) saveBtn.click();
            return;
          }

          // Save as New: Cmd/Ctrl+Shift+S
          if (isMod && e.shiftKey && e.key === "s") {
            e.preventDefault();
            var saveAsBtn = document.getElementById("save-as-new-variant-btn");
            if (saveAsBtn && !saveAsBtn.hasAttribute("disabled")) saveAsBtn.click();
            return;
          }

          // Zoom: Cmd/Ctrl+= (zoom in) and Cmd/Ctrl+- (zoom out)
          if (isMod && (e.key === "=" || e.key === "+")) {
            e.preventDefault();
            zoomPercent = Math.min(500, zoomPercent + 10);
            renderCanvas();
            updateToolbarContext();
            return;
          }
          if (isMod && e.key === "-") {
            e.preventDefault();
            zoomPercent = Math.max(10, zoomPercent - 10);
            renderCanvas();
            updateToolbarContext();
            return;
          }

          // Fit: Cmd/Ctrl+0
          if (isMod && e.key === "0") {
            e.preventDefault();
            var fitBtn = document.getElementById("zoom-fit");
            if (fitBtn) fitBtn.click();
            return;
          }

          // Escape: close popovers, deselect node
          if (e.key === "Escape") {
            // Close any open menus
            var ctxMenu = document.getElementById("variant-context-menu");
            if (ctxMenu) { ctxMenu.remove(); return; }
            var stateMenu = document.getElementById("state-menu-popup");
            if (stateMenu) { stateMenu.remove(); return; }
            // Deselect node (keep variant selected)
            if (selectedNodeId) {
              selectedNodeId = null;
              renderAll();
              return;
            }
          }
        }, true);
`;
}
