/**
 * Property panel rendering and editing logic.
 *
 * Returns a string of JavaScript to be concatenated into the webview <script> block.
 * All functions reference shared variables declared in canvas-script.ts (e.g. selectedNodeId,
 * canvasDoc, canvasTokenList, canvasTokens, etc.) and renderer helpers from canvas-renderer.ts.
 */
export function getPanelsScript(_nonce: string): string {
  return `
        /* ---- Properties panel ---- */
        function confidenceTag(confidence) {
          if (!confidence || confidence === "exact") return "";
          const cls = confidence === "inferred" ? "confidence-tag-inferred" : "confidence-tag-placeholder";
          return '<span class="confidence-tag ' + cls + '">' + confidence + '</span>';
        }

        function isToken(val) {
          return typeof val === "string" && (val.startsWith("var(") || val.startsWith("$") || val.startsWith("--"));
        }

        function tokenName(val) {
          if (typeof val !== "string") return null;
          if (val.startsWith("var(--")) return val.slice(4, -1);
          if (val.startsWith("var(")) return val.slice(4, -1);
          if (val.startsWith("$")) return val;
          if (val.startsWith("--")) return val;
          return null;
        }

        function esc(val) { return String(val != null ? val : "").replace(/"/g, "&quot;"); }

        function tokensByCategory(category) {
          return canvasTokenList.filter(function(token) { return token.category === category; });
        }

        function tokenValue(name) {
          return canvasTokens[name] || "";
        }

        function tokenToCssValue(name) {
          if (!name) return "";
          if (name.startsWith("--")) return "var(" + name + ")";
          return name;
        }

        function collectFonts() {
          var fonts = new Set(["Inter", "System UI", "Arial", "Helvetica", "Georgia", "Times New Roman", "Courier New", "monospace", "sans-serif", "serif"]);
          tokensByCategory("typography").forEach(function(token) {
            if (token && typeof token.value === "string") fonts.add(token.value);
            if (token && token.name && typeof token.name === "string" && /font/i.test(token.name)) {
              fonts.add(token.name);
            }
          });
          canvasDoc.tokens?.forEach(function(token) {
            if (token && token.category === "typography" && typeof token.value === "string") {
              fonts.add(token.value);
            }
          });
          canvasDoc.variants.forEach(function(variant) {
            function walk(node) {
              if (!node) return;
              if (node.type === "text" && node.fontFamily) fonts.add(node.fontFamily);
              if (node.children) node.children.forEach(walk);
            }
            if (variant.schema && variant.schema.root) walk(variant.schema.root);
          });
          return Array.from(fonts);
        }

        function tokenSelectOptions(category, currentValue, includeNoneLabel) {
          var options = [];
          if (includeNoneLabel) options.push({ value: "", label: includeNoneLabel === "Custom" ? "Custom \\u2014 or select a token" : includeNoneLabel });
          tokensByCategory(category).forEach(function(token) {
            var label = token.name + (token.value ? " \\u00b7 " + token.value : "");
            options.push({ value: token.name, label: label });
          });
          if (currentValue && !options.some(function(option) { return option.value === currentValue; })) {
            options.unshift({ value: currentValue, label: currentValue + (tokenValue(currentValue) ? " \\u00b7 " + tokenValue(currentValue) : "") });
          }
          return options;
        }

        // prop: dot-path like "x", "width", "padding.left", "fills.0.color"
        function makePropField(label, value, unit, hasChevron, prop) {
          var raw = value != null ? value : "";
          var escaped = esc(raw);
          var unitHtml = unit ? '<span class="prop-field-unit">' + unit + '</span>' : '';
          var chevronHtml = hasChevron ? '<span class="prop-field-chevron">' + canvasIcon("chevron-down", 10) + '</span>' : '';
          var dataProp = prop ? ' data-prop="' + prop + '"' : '';
          var tok = tokenName(raw);
          if (tok) {
            return '<div class="prop-field has-token" title="Token: ' + tok + '"><span class="prop-field-label">' + label + '</span><input class="prop-field-input token-value" value="' + escaped + '" spellcheck="false"' + dataProp + ' /><span class="prop-field-token-badge">\\u25C6</span>' + unitHtml + chevronHtml + '</div>';
          }
          return '<div class="prop-field"><span class="prop-field-label">' + label + '</span><input class="prop-field-input" value="' + escaped + '" spellcheck="false"' + dataProp + ' />' + unitHtml + chevronHtml + '</div>';
        }

        function makeDropdown(value, options, prop) {
          var dataProp = prop ? ' data-prop="' + prop + '"' : '';
          var optsHtml = '';
          if (options && options.length) {
            options.forEach(function(opt) {
              var optValue = typeof opt === "object" && opt !== null ? opt.value : opt;
              var optLabel = typeof opt === "object" && opt !== null ? opt.label : opt;
              var optStr = String(optValue);
              if (optStr.indexOf("\u2500\u2500\u2500") !== -1) {
                optsHtml += '<option disabled>\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500</option>';
              } else {
                var selected = optStr === String(value) ? ' selected' : '';
                optsHtml += '<option value="' + esc(optValue) + '"' + selected + '>' + esc(optLabel) + '</option>';
              }
            });
          } else {
            optsHtml = '<option value="' + esc(value) + '" selected>' + esc(value) + '</option>';
          }
          return '<select class="prop-select"' + dataProp + '>' + optsHtml + '</select>';
        }

        function makeColorField(color, opacity, name, propPrefix) {
          var resolved = resolveTokenString(color || "#000000");
          var swatchColor = applyColorOpacity(resolved, opacity != null ? opacity : 1);
          var opVal = opacity != null ? Math.round(opacity * 100) : 100;
          var colorProp = propPrefix ? ' data-prop="' + propPrefix + '.color"' : '';
          var opacityProp = propPrefix ? ' data-prop="' + propPrefix + '.opacity"' : '';
          return '<div class="color-row">' +
            '<div class="color-swatch" style="background:' + swatchColor + '"></div>' +
            '<input class="color-hex" value="' + esc((resolved || "#000000").toUpperCase()) + '" spellcheck="false"' + colorProp + ' />' +
            '<input class="color-opacity" value="' + opVal + '" spellcheck="false"' + opacityProp + ' />' +
            '<span class="color-opacity-unit">%</span>' +
            '<button class="color-picker-btn" title="Pick color">' + canvasIcon("color-pick", 14) + '</button>' +
            '</div>';
        }

        function makeColorRow(color, opacity, name, propPrefix) {
          var hex = color || "#000000";
          var tok = tokenName(hex) || tokenName(name);
          var h = '';
          var fillTypes = tokenSelectOptions("color", tok, "Custom");
          if (tok) {
            h += makeDropdown(tok, fillTypes, propPrefix ? propPrefix + ".token" : null);
          } else {
            h += makeDropdown("", fillTypes, propPrefix ? propPrefix + ".token" : null);
          }
          h += makeColorField(hex, opacity, name, propPrefix);
          h += '<button class="color-remove-btn" title="Remove">' + canvasIcon("remove", 14) + '</button>';
          return h;
        }

        // Extract CSS-derived properties from styleHints
        function extractCssProps(node) {
          var css = (node.styleHints && node.styleHints.css) || {};
          var result = { fills: [], strokes: [], effects: [], radius: null, opacity: null };
          var bg = css.background || css.backgroundColor || css["background-color"];
          if (bg) result.fills.push({ type: "solid", color: bg, name: tokenName(bg) });
          var bc = css.borderColor || css["border-color"];
          var bw = css.borderWidth || css["border-width"];
          if (bc || bw) result.strokes.push({ color: bc || "#000000", width: bw || 1, name: tokenName(bc) });
          var shadow = css.boxShadow || css["box-shadow"];
          if (shadow) result.effects.push({ type: "shadow", value: shadow });
          var r = css.borderRadius || css["border-radius"];
          if (r) result.radius = r;
          if (css.opacity != null) result.opacity = css.opacity;
          return result;
        }

        function sectionOpen(sectionId, title, extras) {
          var isCollapsed = collapsedPropSections.has(sectionId);
          var chevron = '<span class="prop-section-chevron' + (isCollapsed ? ' collapsed' : '') + '">' + canvasIcon("chevron-down", 10) + '</span>';
          return '<div class="prop-section" data-section-id="' + sectionId + '"><div class="prop-section-title" data-section-toggle="' + sectionId + '">' + chevron + title + (extras || '') + '</div>' +
            '<div class="prop-section-body"' + (isCollapsed ? ' style="display:none;"' : '') + '>';
        }
        function sectionClose() {
          return '</div></div>';
        }

        function makeAlignGrid(node) {
          var positions = ["TL","TC","TR","ML","MC","MR","BL","BC","BR"];
          var activeIcons = { TL:"\\u2196", TC:"\\u2191", TR:"\\u2197", ML:"\\u2190", MC:"\\u2261", MR:"\\u2192", BL:"\\u2199", BC:"\\u2193", BR:"\\u2198" };
          var justifyMap = { "flex-start": "L", "center": "C", "flex-end": "R" };
          var alignMap = { "flex-start": "T", "center": "M", "flex-end": "B" };
          var activePos = (alignMap[node.alignItems || "center"] || "M") + (justifyMap[node.justifyContent || "center"] || "C");
          var html = '<div class="align-grid">';
          positions.forEach(function(pos, i) {
            var isActive = pos === activePos;
            html += '<div class="align-cell' + (isActive ? ' active' : '') + '" data-align="' + pos + '">' + (isActive ? activeIcons[pos] : '\\u00B7') + '</div>';
          });
          html += '</div>';
          return html;
        }

        function isWrapSupported(node) {
          return !!node && node.type === "frame";
        }

        function isGridSupported(node) {
          return !!node && node.type === "frame";
        }

        function makeFlowButtons(activeDir, node) {
          var dirs = [
            { val: "horizontal", icon: canvasIcon("row", 14), label: "Row", supported: true },
            { val: "vertical", icon: canvasIcon("column", 14), label: "Column", supported: true },
            { val: "wrap", icon: canvasIcon("wrap", 14), label: "Wrap", supported: isWrapSupported(node) },
            { val: "grid", icon: canvasIcon("grid", 14), label: "Grid", supported: isGridSupported(node) }
          ];
          var html = '<div class="toggle-btn-group">';
          dirs.forEach(function(d) {
            var isActive = d.supported && activeDir === d.val;
            var cls = 'toggle-btn' + (isActive ? ' active' : '') + (!d.supported ? ' disabled' : '');
            html += '<button class="' + cls + '" title="' + d.label + (d.supported ? '' : ' (not supported)') + '"' + (d.supported ? '' : ' disabled') + '>' + d.icon + '</button>';
          });
          html += '</div>';
          return html;
        }

        function makeCheckbox(label, checked) {
          return '<label class="prop-checkbox"><div class="prop-checkbox-box' + (checked ? ' checked' : '') + '"></div>' + label + '</label>';
        }

        function propConfidenceBadge(designNode, propName) {
          if (!designNode || !designNode.propertyConfidence) return "";
          var conf = designNode.propertyConfidence[propName];
          if (!conf || conf === "exact") return "";
          return ' <span class="confidence-tag confidence-tag-' + conf + '">' + conf + '</span>';
        }

        function tokenTooltipAttr(value) {
          var tok = tokenName(value);
          if (!tok) return "";
          var resolved = tokenValue(tok);
          return ' title="Token: ' + esc(tok) + (resolved ? ' = ' + esc(resolved) : '') + '"';
        }

        var UNSUPPORTED_PROPS = ["masks", "blendMode", "blendModes", "pathData", "vectorPaths", "filters"];
        var CONTROL_SUPPORT = {
          "layout.flow": { status: "supported", rendererParity: true, saveable: true, notes: "Row and column are exact. Wrap and grid may be approximated depending on schema complexity." },
          "layout.wrap": { status: "degraded", rendererParity: true, saveable: true, notes: "Wrap is supported for common frame layouts but can degrade for advanced constraints." },
          "layout.grid": { status: "degraded", rendererParity: true, saveable: true, notes: "Grid supports common template and gap cases; advanced grid semantics remain approximated." },
          "appearance.fill": { status: "supported", rendererParity: true, saveable: true, notes: "Direct fills override extracted fallback backgrounds." },
          "appearance.stroke": { status: "supported", rendererParity: true, saveable: true, notes: "Direct strokes override extracted fallback borders." },
          "appearance.effects": { status: "degraded", rendererParity: true, saveable: true, notes: "Shadow, blur, backdrop blur, and inner-shadow are supported. Advanced effect stacks remain degraded." },
          "appearance.opacity": { status: "supported", rendererParity: true, saveable: true, notes: "Opacity updates apply to node-level rendering." },
          "appearance.radius": { status: "supported", rendererParity: true, saveable: true, notes: "Corner radius updates override CSS fallbacks." },
          "spacing.padding": { status: "supported", rendererParity: true, saveable: true, notes: "Horizontal and vertical padding persist through designOverrides." },
          "spacing.margin": { status: "supported", rendererParity: true, saveable: true, notes: "Horizontal and vertical margin persist through designOverrides." },
          "spacing.gap": { status: "supported", rendererParity: true, saveable: true, notes: "Gap updates affect frame layout immediately." },
          "typography.font": { status: "supported", rendererParity: true, saveable: true, notes: "Font family, weight, size, line-height, letter-spacing, and alignment re-render immediately." },
          "behavior.clipContent": { status: "supported", rendererParity: true, saveable: true, notes: "Clip content maps to overflow hidden." },
          "advanced.unsupported": { status: "read-only", rendererParity: false, saveable: false, notes: "Unsupported extracted properties remain visible for inspection only." }
        };

        function controlMeta(id) {
          return CONTROL_SUPPORT[id] || { status: "supported", rendererParity: true, saveable: true, notes: "" };
        }

        function supportBadge(id) {
          var meta = controlMeta(id);
          if (!meta || meta.status === "supported") return "";
          return ' <span class="control-status control-status-' + meta.status + '">' + meta.status + '</span>';
        }

        function supportNote(id) {
          var meta = controlMeta(id);
          if (!meta || !meta.notes || meta.status === "supported") return "";
          return '<div class="prop-support-note">' + esc(meta.notes) + '</div>';
        }

        function renderNodeProperties(panel, node, designNode) {
          const semName = designNode
            ? (showRawLabels && designNode.rawName ? designNode.rawName : designNode.semanticName)
            : (node.label || node.name || node.id);
          var cssFallback = extractCssProps(node);
          var h = '';

          // Position
          h += sectionOpen("position", 'Position' + propConfidenceBadge(designNode, "position"));
          h += '<div class="prop-row">';
          h += makePropField("X", node.x != null ? node.x : 0, "px", false, "x");
          h += makePropField("Y", node.y != null ? node.y : 0, "px", false, "y");
          h += '</div>';
          h += '<div class="prop-row">';
          h += makePropField(canvasIcon("rotate", 12), node.rotation != null ? node.rotation : 0, "\\u00b0", false, "rotation");
          h += '<button class="icon-btn" data-action="flipH" title="Flip horizontal">' + canvasIcon("flip-h", 14) + '</button>';
          h += '<button class="icon-btn" data-action="flipV" title="Flip vertical">' + canvasIcon("flip-v", 14) + '</button>';
          h += '</div>';
          h += sectionClose();

          // Layout
          h += sectionOpen("layout", 'Layout' + propConfidenceBadge(designNode, "layout") + supportBadge("layout.flow"));

          if (node.type === "frame") {
            var dir = effectiveFrameLayout(node);
            h += '<div class="prop-sublabel">Flow</div>';
            h += '<div class="prop-row">' + makeFlowButtons(dir, node) + '</div>';
            h += supportNote(dir === "grid" ? "layout.grid" : dir === "wrap" ? "layout.wrap" : "layout.flow");
          }

          h += '<div class="prop-sublabel">Dimensions</div>';
          h += '<div class="prop-row">';
          h += makePropField("W", node.width != null ? node.width : "Auto", "px", true, "width");
          h += makePropField("H", node.height != null ? node.height : "Auto", "px", true, "height");
          h += '</div>';

          if (node.type === "frame") {
            h += '<div class="prop-row-split">';
            h += '<div><div class="prop-sublabel">Alignment</div>' + makeAlignGrid(node) + '<div class="prop-hint">Controls flex alignment within this container</div></div>';
            h += '<div><div class="prop-sublabel">Gap</div>' + makeDropdown(tokenName(node.gap) || "", tokenSelectOptions("spacing", tokenName(node.gap), "Custom"), "gap.token") + makePropField(canvasIcon("gap", 12), node.gap != null ? node.gap : 0, "px", false, "gap") + '</div>';
            h += '</div>';

            h += '<div class="prop-sublabel">Padding' + supportBadge("spacing.padding") + '</div>';
            var pad = node.padding;
            if (pad && typeof pad === "object") {
              var padH = (pad.left || 0) === (pad.right || 0) ? (pad.left || 0) : (pad.left || 0) + ", " + (pad.right || 0);
              var padV = (pad.top || 0) === (pad.bottom || 0) ? (pad.top || 0) : (pad.top || 0) + ", " + (pad.bottom || 0);
            h += makeDropdown("", tokenSelectOptions("spacing", "", "Custom"), "padding.token");
            h += '<div class="prop-row">';
            h += makePropField(canvasIcon("padding-h", 12), padH, "px", false, "padding.horizontal");
            h += makePropField(canvasIcon("padding-v", 12), padV, "px", false, "padding.vertical");
            h += '</div>';
            } else {
              h += '<div class="prop-row">';
              h += makePropField(canvasIcon("padding-h", 12), pad || 0, "px", false, "padding.horizontal");
              h += makePropField(canvasIcon("padding-v", 12), pad || 0, "px", false, "padding.vertical");
              h += '</div>';
            }
            h += makeCheckbox("Clip content", !!node.clipContent);

            var margin = node.margin || { top: 0, right: 0, bottom: 0, left: 0 };
            var marginH = (margin.left || 0) === (margin.right || 0) ? (margin.left || 0) : (margin.left || 0) + ", " + (margin.right || 0);
            var marginV = (margin.top || 0) === (margin.bottom || 0) ? (margin.top || 0) : (margin.top || 0) + ", " + (margin.bottom || 0);
            h += '<div class="prop-sublabel">Margin' + supportBadge("spacing.margin") + '</div>';
            h += makeDropdown("", tokenSelectOptions("spacing", "", "Custom"), "margin.token");
            h += '<div class="prop-row">';
            h += makePropField(canvasIcon("padding-h", 12), marginH, "px", false, "margin.horizontal");
            h += makePropField(canvasIcon("padding-v", 12), marginV, "px", false, "margin.vertical");
            h += '</div>';
          }
          h += sectionClose();

          // Appearance
          var nodeRadius = node.radius != null ? node.radius : (cssFallback.radius || 0);
          var nodeOpacity = node.opacity != null ? node.opacity : (cssFallback.opacity != null ? cssFallback.opacity : 1);
          h += sectionOpen("appearance", 'Appearance' + propConfidenceBadge(designNode, "appearance") + supportBadge("appearance.fill"));
          h += '<div class="prop-row">';
          h += '<div class="prop-col"><div class="prop-sublabel">Opacity</div>' + makePropField(canvasIcon("opacity", 12), Math.round(nodeOpacity * 100), "%", false, "opacity") + '</div>';
          h += '<div class="prop-col"><div class="prop-sublabel">Corner Radius</div>' + makeDropdown(tokenName(nodeRadius) || "", tokenSelectOptions("radius", tokenName(nodeRadius), "Custom"), "radius.token") + makePropField(canvasIcon("radius", 12), nodeRadius, "px", false, "radius") + '</div>';
          h += supportNote("appearance.fill");
          h += '</div>';
          h += sectionClose();

          // Text
          if (node.type === "text") {
            var fontFamilies = collectFonts();
            var currentFont = node.fontFamily || "Inter";
            if (fontFamilies.indexOf(currentFont) === -1) fontFamilies.unshift(currentFont);

            var weights = [100, 200, 300, 400, 500, 600, 700, 800, 900];
            var currentWeight = node.fontWeight || 400;

            h += sectionOpen("text", 'Text' + supportBadge("typography.font"));
            h += '<div class="prop-sublabel">Font</div>';
            h += makeDropdown(currentFont, fontFamilies, "fontFamily");
            h += '<div class="prop-row">';
            h += makeDropdown(currentWeight, weights, "fontWeight");
            h += makePropField("", node.fontSize || 16, "px", false, "fontSize");
            h += '</div>';
            h += '<div class="prop-row">';
            h += makePropField("LH", node.lineHeight || "auto", "px", false, "lineHeight");
            h += makePropField("LS", node.letterSpacing || 0, "px", false, "letterSpacing");
            h += '</div>';
            // Text align
            h += '<div class="prop-sublabel">Align</div>';
            var textAlign = node.textAlign || "left";
            var alignBtns = [
              { val: "left", icon: canvasIcon("align-left", 14) },
              { val: "center", icon: canvasIcon("align-center", 14) },
              { val: "right", icon: canvasIcon("align-right", 14) }
            ];
            h += '<div class="prop-row"><div class="toggle-btn-group">';
            alignBtns.forEach(function(a) {
              h += '<button class="toggle-btn' + (textAlign === a.val ? ' active' : '') + '" data-textalign="' + a.val + '" title="' + a.val + '">' + a.icon + '</button>';
            });
            h += '</div></div>';
            // Color
            h += '<div class="prop-sublabel">Color</div>';
            h += makeColorRow(node.color || "#000000", null, null, "color");
            h += supportNote("typography.font");
            h += sectionClose();
          }

          // Fill
          var allFills = [];
          var fillsFromNode = node.fills && node.fills.length > 0;
          if (fillsFromNode) { allFills = node.fills; }
          else if (cssFallback.fills.length > 0) { allFills = cssFallback.fills; }
          h += sectionOpen("fill", 'Fill' + supportBadge("appearance.fill") + '<span class="section-add-btn">' + canvasIcon("add", 12) + '</span>');
          if (allFills.length > 0) {
            allFills.forEach(function(fill, i) {
              var fillOpacity = fill.opacity != null ? fill.opacity : 1;
              h += makeColorRow(fill.color, fillOpacity, fill.name, "fills." + i);
            });
          } else {
            h += '<div class="empty-section">No fill</div>';
          }
          h += supportNote("appearance.fill");
          h += sectionClose();

          // Stroke
          var allStrokes = [];
          if (node.strokes && node.strokes.length > 0) { allStrokes = node.strokes; }
          else if (node.borderColor || node.borderWidth) { allStrokes = [{ color: node.borderColor || "#000", width: node.borderWidth || 1 }]; }
          else if (cssFallback.strokes.length > 0) { allStrokes = cssFallback.strokes; }
          h += sectionOpen("stroke", 'Stroke' + supportBadge("appearance.stroke") + '<span class="section-add-btn">' + canvasIcon("add", 12) + '</span>');
          if (allStrokes.length > 0) {
            allStrokes.forEach(function(s, i) {
              var strokeOpacity = s.opacity != null ? s.opacity : 1;
              h += makeColorRow(s.color || "#000000", strokeOpacity, s.name, "strokes." + i);
              if (s.width) h += '<div class="prop-row">' + makePropField("W", s.width, "px", false, "strokes." + i + ".width") + '</div>';
            });
          } else {
            h += '<div class="empty-section">No stroke</div>';
          }
          h += supportNote("appearance.stroke");
          h += sectionClose();

          // Effects
          var allEffects = [];
          if (node.effects && node.effects.length > 0) { allEffects = node.effects; }
          else if (node.boxShadow || node.shadow) { allEffects = [{ type: "shadow", value: node.boxShadow || node.shadow }]; }
          else if (cssFallback.effects.length > 0) { allEffects = cssFallback.effects; }
          h += sectionOpen("effects", 'Effects' + supportBadge("appearance.effects") + '<span class="section-add-btn">' + canvasIcon("add", 12) + '</span>');
          if (allEffects.length > 0) {
            allEffects.forEach(function(fx, i) {
              if (fx.type === "shadow") {
                h += '<div class="prop-row">' + makePropField("Shadow", fx.value || "", "", false, "effects." + i + ".value") + '</div>';
              } else if (fx.type === "blur" || fx.type === "backdrop-blur" || fx.type === "inner-shadow") {
                var fxLabel = fx.type === "blur" ? "Blur" : fx.type === "backdrop-blur" ? "BG Blur" : "Inner Shadow";
                h += '<div class="prop-row">' + makePropField(fxLabel, fx.value || "", "px", false, "effects." + i + ".value") + '</div>';
              } else {
                h += '<div class="prop-row">' + makePropField(fx.type || "Fx", fx.value || JSON.stringify(fx), "", false) + '</div>';
              }
            });
          } else {
            h += '<div class="empty-section">No effects</div>';
          }
          h += supportNote("appearance.effects");
          h += sectionClose();

          // Unsupported properties (read-only, greyed out)
          var unsupportedEntries = [];
          UNSUPPORTED_PROPS.forEach(function(key) {
            if (node[key] != null) unsupportedEntries.push([key, node[key]]);
          });
          if (unsupportedEntries.length > 0) {
            h += '<div class="prop-section" style="opacity:0.72;" data-section-id="unsupported">';
            h += '<div class="prop-section-title" data-section-toggle="unsupported">';
            var _unsupCollapsed = collapsedPropSections.has("unsupported");
            h += '<span class="prop-section-chevron' + (_unsupCollapsed ? ' collapsed' : '') + '">' + canvasIcon("chevron-down", 10) + '</span>';
            h += 'Unsupported' + supportBadge("advanced.unsupported") + '</div>';
            h += '<div class="prop-section-body"' + (_unsupCollapsed ? ' style="display:none;"' : '') + '>';
            h += '<div class="prop-hint" style="margin-bottom:8px;">These properties were extracted from your code but can\\u2019t be edited in the canvas yet.</div>';
            unsupportedEntries.forEach(function(entry) {
              var name = entry[0], value = entry[1];
              var displayVal = typeof value === "object" ? JSON.stringify(value) : String(value);
              h += '<div class="prop-row">';
              h += '<span class="prop-inline-label">' + name + '</span>';
              h += '<div class="prop-field"><span class="prop-field-label">\\u2014</span><input class="prop-field-input" value="' + esc(displayVal) + '" readonly tabindex="-1" /><span class="prop-field-unit" style="font-style:italic;">(read-only)</span></div>';
              h += '</div>';
            });
            h += supportNote("advanced.unsupported");
            h += '</div></div>';
          }

          panel.innerHTML = h;
        }

        /* ---- Property mutation registry ---- */
        var PROP_MUTATIONS = {
          "padding.horizontal": {
            apply: function(node, val, num, isNum) {
              if (!node.padding || typeof node.padding !== "object") node.padding = { top: 0, right: 0, bottom: 0, left: 0 };
              node.padding.left = isNum ? num : val;
              node.padding.right = isNum ? num : val;
            },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) { delete node.styleHints.css.paddingLeft; delete node.styleHints.css.paddingRight; }
            },
            requiresRefresh: false,
            saveable: true
          },
          "padding.token": {
            apply: function(node, val) {
              if (val && (val.startsWith("--") || val.startsWith("$"))) {
                if (!node.padding || typeof node.padding !== "object") node.padding = { top: 0, right: 0, bottom: 0, left: 0 };
                var tv = tokenToCssValue(val);
                node.padding.top = tv; node.padding.right = tv; node.padding.bottom = tv; node.padding.left = tv;
              }
            },
            requiresRefresh: true,
            saveable: true
          },
          "padding.vertical": {
            apply: function(node, val, num, isNum) {
              if (!node.padding || typeof node.padding !== "object") node.padding = { top: 0, right: 0, bottom: 0, left: 0 };
              node.padding.top = isNum ? num : val;
              node.padding.bottom = isNum ? num : val;
            },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) { delete node.styleHints.css.paddingTop; delete node.styleHints.css.paddingBottom; }
            },
            requiresRefresh: false,
            saveable: true
          },
          "margin.horizontal": {
            apply: function(node, val, num, isNum) {
              if (!node.margin || typeof node.margin !== "object") node.margin = { top: 0, right: 0, bottom: 0, left: 0 };
              node.margin.left = isNum ? num : val;
              node.margin.right = isNum ? num : val;
            },
            requiresRefresh: false,
            saveable: true
          },
          "margin.token": {
            apply: function(node, val) {
              if (val && (val.startsWith("--") || val.startsWith("$"))) {
                if (!node.margin || typeof node.margin !== "object") node.margin = { top: 0, right: 0, bottom: 0, left: 0 };
                var tv = tokenToCssValue(val);
                node.margin.top = tv; node.margin.right = tv; node.margin.bottom = tv; node.margin.left = tv;
              }
            },
            requiresRefresh: true,
            saveable: true
          },
          "margin.vertical": {
            apply: function(node, val, num, isNum) {
              if (!node.margin || typeof node.margin !== "object") node.margin = { top: 0, right: 0, bottom: 0, left: 0 };
              node.margin.top = isNum ? num : val;
              node.margin.bottom = isNum ? num : val;
            },
            requiresRefresh: false,
            saveable: true
          },
          "gap.token": {
            apply: function(node, val) {
              if (val && (val.startsWith("--") || val.startsWith("$"))) {
                node.gap = tokenToCssValue(val);
              }
            },
            requiresRefresh: true,
            saveable: true
          },
          "radius.token": {
            apply: function(node, val) {
              if (val && (val.startsWith("--") || val.startsWith("$"))) {
                node.radius = tokenToCssValue(val);
              }
            },
            requiresRefresh: true,
            saveable: true
          },
          "opacity": {
            apply: function(node, val, num) { node.opacity = num / 100; },
            requiresRefresh: false,
            saveable: true
          },
          "x": {
            apply: function(node, val, num, isNum) { node.x = isNum ? num : val; },
            requiresRefresh: false,
            saveable: true
          },
          "y": {
            apply: function(node, val, num, isNum) { node.y = isNum ? num : val; },
            requiresRefresh: false,
            saveable: true
          },
          "width": {
            apply: function(node, val, num, isNum) { node.width = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.width;
            },
            requiresRefresh: false,
            saveable: true
          },
          "height": {
            apply: function(node, val, num, isNum) { node.height = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.height;
            },
            requiresRefresh: false,
            saveable: true
          },
          "rotation": {
            apply: function(node, val, num, isNum) { node.rotation = isNum ? num : 0; },
            requiresRefresh: false,
            saveable: true
          },
          "gap": {
            apply: function(node, val, num, isNum) { node.gap = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) {
                delete node.styleHints.css.gap;
                delete node.styleHints.css.columnGap;
                delete node.styleHints.css.rowGap;
              }
            },
            requiresRefresh: false,
            saveable: true
          },
          "radius": {
            apply: function(node, val, num, isNum) { node.radius = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) {
                delete node.styleHints.css.borderRadius;
                delete node.styleHints.css["border-radius"];
              }
            },
            requiresRefresh: false,
            saveable: true
          },
          "fontFamily": {
            apply: function(node, val) { node.fontFamily = val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.fontFamily;
            },
            requiresRefresh: false,
            saveable: true
          },
          "fontWeight": {
            apply: function(node, val, num, isNum) { node.fontWeight = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.fontWeight;
            },
            requiresRefresh: false,
            saveable: true
          },
          "fontSize": {
            apply: function(node, val, num, isNum) { node.fontSize = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.fontSize;
            },
            requiresRefresh: false,
            saveable: true
          },
          "lineHeight": {
            apply: function(node, val, num, isNum) { node.lineHeight = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.lineHeight;
            },
            requiresRefresh: false,
            saveable: true
          },
          "letterSpacing": {
            apply: function(node, val, num, isNum) { node.letterSpacing = isNum ? num : val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.letterSpacing;
            },
            requiresRefresh: false,
            saveable: true
          },
          "textAlign": {
            apply: function(node, val) { node.textAlign = val; },
            clearFallback: function(node) {
              if (node.styleHints && node.styleHints.css) delete node.styleHints.css.textAlign;
            },
            requiresRefresh: false,
            saveable: true
          }
        };

        /* ---- Apply property change to node ---- */
        function applyPropChange(node, prop, rawValue) {
          var val = rawValue;
          var num = parseFloat(rawValue);
          var isNum = !isNaN(num) && String(num) === rawValue.trim();
          if (isNum) val = num;

          if (rawValue === "Auto" || rawValue === "auto" || rawValue === "hug" || rawValue === "fill") {
            val = rawValue.toLowerCase() === "auto" ? undefined : rawValue.toLowerCase();
          }

          // Check registry first
          var handler = PROP_MUTATIONS[prop];
          if (handler) {
            handler.apply(node, val, num, isNum);
            if (handler.clearFallback) handler.clearFallback(node);
            if (handler.requiresRefresh) renderProperties();
            return;
          }

          // Dynamic fill/stroke/effect handlers (indexed paths)
          var parts = prop.split(".");

          if (parts[0] === "fills" && parts.length >= 3) {
            var idx = parseInt(parts[1]);
            if (!node.fills) node.fills = [];
            if (!node.fills[idx]) node.fills[idx] = { type: "solid", color: "#000000" };
            if (parts[2] === "color") {
              node.fills[idx].color = rawValue;
              // Clear styleHints.css background when node fill is directly edited
              if (node.styleHints && node.styleHints.css) {
                delete node.styleHints.css.background;
                delete node.styleHints.css.backgroundColor;
                delete node.styleHints.css["background-color"];
              }
            } else if (parts[2] === "opacity") {
              node.fills[idx].opacity = num / 100;
            } else if (parts[2] === "token") {
              if (!rawValue) {
                node.fills[idx].name = undefined;
              } else if (rawValue.startsWith("--") || rawValue.startsWith("$")) {
                node.fills[idx].color = tokenToCssValue(rawValue);
                node.fills[idx].name = rawValue;
              }
              renderProperties();
            }
            return;
          }
          if (parts[0] === "strokes" && parts.length >= 3) {
            var sIdx = parseInt(parts[1]);
            if (!node.strokes) node.strokes = [];
            if (!node.strokes[sIdx]) node.strokes[sIdx] = { color: "#000000", width: 1 };
            if (parts[2] === "color") {
              node.strokes[sIdx].color = rawValue;
              // Clear styleHints.css border when stroke is directly edited
              if (node.styleHints && node.styleHints.css) {
                delete node.styleHints.css.border;
                delete node.styleHints.css.borderColor;
                delete node.styleHints.css["border-color"];
              }
            }
            else if (parts[2] === "opacity") node.strokes[sIdx].opacity = num / 100;
            else if (parts[2] === "width") node.strokes[sIdx].width = isNum ? num : val;
            else if (parts[2] === "token") {
              if (!rawValue) { /* leave current direct color */ }
              else if (rawValue.startsWith("--") || rawValue.startsWith("$")) {
                node.strokes[sIdx].color = tokenToCssValue(rawValue);
              }
              renderProperties();
            }
            return;
          }
          if (parts[0] === "effects" && parts[2] === "value") {
            var effectIdx = parseInt(parts[1]);
            if (!node.effects) node.effects = [];
            if (!node.effects[effectIdx]) node.effects[effectIdx] = { type: "shadow", value: rawValue };
            node.effects[effectIdx].value = rawValue;
            return;
          }
          if (parts[0] === "color" && parts.length >= 2) {
            if (parts[1] === "color") { node.color = rawValue; return; }
            if (parts[1] === "opacity") return;
            if (parts[1] === "token") {
              if (!rawValue) { /* leave current */ }
              else if (rawValue.startsWith("--") || rawValue.startsWith("$")) {
                node.color = tokenToCssValue(rawValue);
              }
              renderProperties();
              return;
            }
          }

          // Direct property
          if (val === undefined) {
            delete node[prop];
          } else {
            node[prop] = val;
          }
        }

        /* ---- Re-render only canvas (not properties, to keep focus) ---- */
        function renderCanvasOnly() {
          renderCanvas();
          renderLayers();
        }
`;
}
