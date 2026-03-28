/**
 * Canvas renderer functions — node rendering, style application, and layout helpers.
 *
 * Returns a string of JavaScript to be concatenated into the webview <script> block.
 * All functions reference shared variables declared in canvas-script.ts (e.g. selectedNodeId,
 * showWarnings, showPlaceholders, zoomPercent, spaceHeld, etc.).
 */
export function getRendererScript(_nonce: string): string {
  return `
        function cssSize(value) {
          if (typeof value === "number") return value + "px";
          if (typeof value === "string") {
            if (value === "fill") return "100%";
            if (value === "hug") return "auto";
            return resolveTokenString(value);
          }
          return undefined;
        }

        function cssPadding(value) {
          if (!value) return undefined;
          return [value.top, value.right, value.bottom, value.left]
            .map((item) => cssSize(item) || item).join(" ");
        }

        function fillColor(node) {
          if (!node.fills || !node.fills[0]) return undefined;
          var color = resolveTokenString(node.fills[0].color);
          var opacity = node.fills[0].opacity;
          if (opacity != null && opacity < 1) {
            return applyColorOpacity(color, opacity);
          }
          return color;
        }

        function applyColorOpacity(color, opacity) {
          if (!color || opacity == null || opacity >= 1) return color;
          // If it's a hex color, convert to rgba
          if (color.charAt(0) === "#") {
            var hex = color.replace("#", "");
            if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
            var r = parseInt(hex.substring(0, 2), 16);
            var g = parseInt(hex.substring(2, 4), 16);
            var b = parseInt(hex.substring(4, 6), 16);
            return "rgba(" + r + "," + g + "," + b + "," + opacity + ")";
          }
          // If already rgb(), add alpha
          if (color.indexOf("rgb(") === 0) {
            return color.replace("rgb(", "rgba(").replace(")", "," + opacity + ")");
          }
          return color;
        }

        function effectiveFrameLayout(node) {
          if (node.layout === "absolute") return "absolute";
          const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          if (node.layout === "grid" || css.display === "grid") return "grid";
          if (node.layout === "wrap" || css.flexWrap === "wrap" || node.wrapContent === true) return "wrap";
          if (css.display === "flex") return css.flexDirection === "column" ? "vertical" : "horizontal";
          return node.layout || "vertical";
        }

        function strokeDef(node) {
          return node.strokes && node.strokes[0] ? node.strokes[0] : undefined;
        }

        function isRuntimeBackedNode(node) {
          return !!(node && node.source && (node.source.schemaSource === "runtime" || node.source.schemaSource === "hybrid"));
        }

        function runtimeSemanticKind(node) {
          return node && node.styleHints && node.styleHints.runtimeSemanticKind ? String(node.styleHints.runtimeSemanticKind).toLowerCase() : "";
        }

        function runtimeTagName(node) {
          return node && node.source && node.source.runtimeTag ? String(node.source.runtimeTag).toLowerCase() : "";
        }

        function isVoidRuntimeTag(tag) {
          return ["input", "img", "br", "hr", "meta", "link"].includes(tag);
        }

        function createRuntimeElement(node) {
          const tag = runtimeTagName(node);
          const semantic = runtimeSemanticKind(node);
          if (!tag) return null;
          var preferred = tag;
          if (semantic === "badge") preferred = "span";
          else if (semantic === "alert") preferred = "section";
          else if (semantic === "tab") preferred = "button";
          else if (semantic === "table") preferred = "table";
          else if (semantic === "thead") preferred = "thead";
          else if (semantic === "tbody") preferred = "tbody";
          else if (semantic === "row") preferred = "tr";
          else if (semantic === "header-cell") preferred = "th";
          else if (semantic === "cell") preferred = "td";
          const allowed = [
            "div","span","section","article","main","aside","header","footer","nav","form",
            "button","label","input","textarea","select","option",
            "table","thead","tbody","tr","td","th",
            "ul","ol","li","p","h1","h2","h3","h4","h5","h6",
            "a","img"
          ];
          const safeTag = allowed.includes(preferred) ? preferred : "div";
          const el = document.createElement(safeTag);
          el.classList.add("runtime-node");
          if (safeTag === "button") el.type = "button";
          if (safeTag === "input") {
            el.type = (node.styleHints && node.styleHints.runtimeInputType) || "text";
            el.value = (node.styleHints && node.styleHints.runtimeValue) || "";
            if (node.styleHints && node.styleHints.runtimePlaceholder) el.placeholder = node.styleHints.runtimePlaceholder;
            el.readOnly = true;
          } else if (safeTag === "textarea") {
            el.value = (node.styleHints && node.styleHints.runtimeValue) || (node.styleHints && node.styleHints.runtimeTextContent) || "";
            if (node.styleHints && node.styleHints.runtimePlaceholder) el.placeholder = node.styleHints.runtimePlaceholder;
            el.readOnly = true;
          } else if (safeTag === "select") {
            var option = document.createElement("option");
            option.textContent = (node.styleHints && (node.styleHints.runtimeValue || node.styleHints.runtimeTextContent)) || "";
            option.selected = true;
            el.appendChild(option);
            el.disabled = true;
          } else if (safeTag === "img") {
            if (node.styleHints && node.styleHints.runtimeSrc) el.src = node.styleHints.runtimeSrc;
            el.alt = (node.styleHints && node.styleHints.runtimeAlt) || node.alt || "";
          } else if (safeTag === "a") {
            if (node.styleHints && node.styleHints.runtimeHref) el.href = node.styleHints.runtimeHref;
          }
          if (node.source && node.source.runtimeRole) el.setAttribute("role", node.source.runtimeRole);
          if (node.styleHints && node.styleHints.runtimeSelected) el.setAttribute("aria-selected", "true");
          if (node.styleHints && node.styleHints.runtimeExpanded != null) el.setAttribute("aria-expanded", node.styleHints.runtimeExpanded ? "true" : "false");
          if (node.styleHints && node.styleHints.runtimeChecked != null) el.setAttribute("aria-checked", node.styleHints.runtimeChecked ? "true" : "false");
          if (node.styleHints && node.styleHints.runtimeDisabled) {
            el.setAttribute("aria-disabled", "true");
            if ("disabled" in el) el.disabled = true;
          }
          return el;
        }

        function nodeTextValue(node) {
          return (node && node.styleHints && (node.styleHints.runtimeTextContent || node.styleHints.runtimeValue || node.styleHints.runtimePlaceholder))
            || node.label
            || node.name
            || "";
        }

        function looksLikeDrawerClose(node) {
          const text = String(nodeTextValue(node) || "").toLowerCase();
          const className = String((node.styleHints && node.styleHints.runtimeClassName) || "").toLowerCase();
          return /close|dismiss/.test(text) || /close|dismiss|icon-button/.test(className);
        }

        function looksLikeDrawerHeader(node) {
          if (!isRuntimeBackedNode(node) || node.type !== "frame") return false;
          const tag = runtimeTagName(node);
          const className = String((node.styleHints && node.styleHints.runtimeClassName) || "").toLowerCase();
          if (tag === "header") return true;
          if (/drawer/.test(className) && /header|title|toolbar/.test(className)) return true;
          if (!node.children || node.children.length < 2 || node.children.length > 4) return false;
          const hasClose = node.children.some(function(child) { return child.type === "frame" && looksLikeDrawerClose(child); });
          const hasTitle = node.children.some(function(child) {
            const value = String(nodeTextValue(child) || "");
            return !!value && value.length > 2;
          });
          return hasClose && hasTitle;
        }

        function applyRuntimeSemanticStyles(element, node) {
          if (!isRuntimeBackedNode(node)) return;
          const semantic = runtimeSemanticKind(node);
          const tag = runtimeTagName(node);
          const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          const className = String((node.styleHints && node.styleHints.runtimeClassName) || "").toLowerCase();
          if (semantic) element.classList.add("runtime-" + semantic);
          if (semantic === "badge") {
            element.classList.add("runtime-badge");
            if (!css.padding && !node.padding) element.style.padding = "6px 12px";
            if (!css.borderRadius && node.radius == null) element.style.borderRadius = "999px";
            if (!css.display) element.style.display = "inline-flex";
            element.style.whiteSpace = "nowrap";
          }
          if (semantic === "alert") {
            element.classList.add("runtime-alert");
            if (!css.padding && !node.padding) element.style.padding = "14px 16px";
          }
          if (semantic === "tablist" || node.source && node.source.runtimeRole === "tablist") {
            element.classList.add("runtime-tablist");
            if (!css.display) element.style.display = "flex";
            if (!css.flexDirection) element.style.flexDirection = "row";
            if (!css.alignItems) element.style.alignItems = "stretch";
          }
          if (semantic === "tab" || node.source && node.source.runtimeRole === "tab") {
            element.classList.add("runtime-tab");
            if (node.styleHints && node.styleHints.runtimeSelected) element.classList.add("runtime-tab-active");
            if (!css.display) element.style.display = "inline-flex";
            if (!css.alignItems) element.style.alignItems = "center";
            if (!css.backgroundColor && !(node.fills && node.fills.length)) element.style.background = "transparent";
            if (!css.padding && !node.padding) element.style.padding = "10px 14px";
          }
          if (semantic === "table") element.classList.add("runtime-table");
          if (semantic === "header-cell") element.classList.add("runtime-header-cell");
          if (semantic === "cell") element.classList.add("runtime-cell");
          if (semantic === "row") element.classList.add("runtime-row");
          if (looksLikeDrawerHeader(node)) {
            element.classList.add("runtime-drawer-header");
            if (!css.display) element.style.display = "flex";
            if (!css.alignItems) element.style.alignItems = "center";
            if (!css.justifyContent) element.style.justifyContent = "space-between";
          }
          if (tag === "button" && looksLikeDrawerClose(node)) {
            element.classList.add("runtime-close-button");
          }
          if ((semantic === "input" || semantic === "textarea" || semantic === "select" || tag === "input" || tag === "textarea" || tag === "select")) {
            element.classList.add("runtime-form-control");
          }
          if (/badge|chip|pill|status/.test(className)) element.classList.add("runtime-badge");
        }

        function applyGenericStyles(element, node) {
          const runtimeBacked = isRuntimeBackedNode(node);
          const hasExplicitFill = !!(node.fills && node.fills.length > 0);
          const hasExplicitStroke = !!(node.strokes && node.strokes.length > 0);
          const hasExplicitTextColor = node.type === "text" && !!node.color;
          const hasExplicitRadius = node.radius != null;
          const hasExplicitOpacity = node.opacity != null;
          const hasExplicitMargin = !!node.margin;
          const hasExplicitPadding = !!node.padding;
          const hasExplicitGap = node.gap != null;
          const hasExplicitWidth = node.width != null;
          const hasExplicitHeight = node.height != null;
          const bg = fillColor(node);
          if (bg) element.style.background = bg;
          if ("radius" in node && node.radius != null) element.style.borderRadius = cssSize(node.radius) || String(node.radius);
          const nodeStroke = strokeDef(node);
          if (nodeStroke) {
            const strokeWidth = typeof nodeStroke.width === "number" ? nodeStroke.width + "px" : resolveTokenString(nodeStroke.width);
            var strokeColor = resolveTokenString(nodeStroke.color);
            if (nodeStroke.opacity != null && nodeStroke.opacity < 1) strokeColor = applyColorOpacity(strokeColor, nodeStroke.opacity);
            element.style.border = strokeWidth + " solid " + strokeColor;
          }
          const width = cssSize(node.width);
          const height = cssSize(node.height);
          // For runtime-captured nodes, skip absolute pixel dimensions on the root
          // and on large containers — let flex layout handle sizing naturally.
          // The viewport-sized widths (>800px) would blow out the variant artboard.
          const isRootNode = node.id && (node.id === "runtime-root" || node.id.endsWith("-root"));
          const skipLargeRuntimeWidth = runtimeBacked && (isRootNode || (node.width && Number(node.width) > 800));
          const skipLargeRuntimeHeight = runtimeBacked && (isRootNode || (node.height && Number(node.height) > 600));
          if (width && !skipLargeRuntimeWidth) element.style.width = width;
          if (height && !skipLargeRuntimeHeight) element.style.height = height;
          if (skipLargeRuntimeWidth) { element.style.width = "100%"; element.style.maxWidth = "100%"; }
          if (skipLargeRuntimeHeight) element.style.height = "auto";
          if (cssSize(node.minWidth)) element.style.minWidth = cssSize(node.minWidth);
          if (cssSize(node.minHeight)) element.style.minHeight = cssSize(node.minHeight);
          if (cssSize(node.maxWidth)) element.style.maxWidth = cssSize(node.maxWidth);
          if (cssSize(node.maxHeight)) element.style.maxHeight = cssSize(node.maxHeight);

          // styleHints.css fallbacks for spacing/sizing
          var sizingCss = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          if (!node.minWidth && sizingCss.minWidth) element.style.minWidth = String(sizingCss.minWidth);
          if (!node.minHeight && sizingCss.minHeight) element.style.minHeight = String(sizingCss.minHeight);
          if (!node.maxWidth && sizingCss.maxWidth) element.style.maxWidth = String(sizingCss.maxWidth);
          if (!node.maxHeight && sizingCss.maxHeight) element.style.maxHeight = String(sizingCss.maxHeight);
          if (!width && sizingCss.width) element.style.width = String(sizingCss.width);
          if (!height && sizingCss.height) element.style.height = String(sizingCss.height);

          if (node.visible === false) element.style.opacity = "0.4";
          if (node.opacity != null) element.style.opacity = String(node.opacity);

          const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          Object.entries(css).forEach(([key, value]) => {
            if (node.clipContent && ["overflow", "overflowX", "overflowY"].includes(key)) return;
            if (hasExplicitFill && ["background", "backgroundColor", "background-color"].includes(key)) return;
            if (hasExplicitStroke && ["border", "borderColor", "border-color"].includes(key)) return;
            if (hasExplicitTextColor && key === "color") return;
            if (hasExplicitRadius && ["borderRadius", "border-radius"].includes(key)) return;
            if (hasExplicitOpacity && key === "opacity") return;
            if (hasExplicitMargin && key === "margin") return;
            if (hasExplicitPadding && key === "padding") return;
            if (hasExplicitGap && ["gap", "columnGap", "rowGap"].includes(key)) return;
            if (hasExplicitWidth && key === "width") return;
            if (hasExplicitHeight && key === "height") return;
            const resolved = typeof value === "number" ? String(value) : resolveTokenString(value);
            if (["padding","margin","boxShadow","backdropFilter","backgroundColor","border","color"].includes(key)) {
              const map = { backgroundColor: "background" };
              element.style[map[key] || key] = resolved;
              return;
            }
            if (key in element.style) element.style[key] = resolved;
          });

          if (node.alignItems) element.style.alignItems = node.alignItems;
          if (node.justifyContent) element.style.justifyContent = node.justifyContent;

          if (!runtimeBacked && node.x && Number(node.x) !== 0) {
            element.style.position = "relative";
            element.style.left = Number(node.x) + "px";
          }
          if (!runtimeBacked && node.y && Number(node.y) !== 0) {
            element.style.position = "relative";
            element.style.top = Number(node.y) + "px";
          }

          var transforms = [];
          if (node.rotation) transforms.push("rotate(" + Number(node.rotation) + "deg)");
          if (node.scaleX === -1) transforms.push("scaleX(-1)");
          if (node.scaleY === -1) transforms.push("scaleY(-1)");
          if (transforms.length > 0) {
            element.style.transform = transforms.join(" ");
          }

          if (node.clipContent) element.style.overflow = "hidden";

          if (node.margin) {
            element.style.margin = [
              node.margin.top || 0,
              node.margin.right || 0,
              node.margin.bottom || 0,
              node.margin.left || 0,
            ].map(function(item) {
              return cssSize(item) || "0";
            }).join(" ");
          }

          if (node.fills && node.fills.length > 1) {
            element.style.background = node.fills.map(function(fill) {
              var color = resolveTokenString(fill.color);
              if (fill.opacity != null && fill.opacity < 1) color = applyColorOpacity(color, fill.opacity);
              return "linear-gradient(" + color + "," + color + ")";
            }).join(", ");
          }

          if (node.strokes && node.strokes.length > 1) {
            var secondStroke = node.strokes[1];
            var strokeWidth = typeof secondStroke.width === "number"
              ? secondStroke.width + "px"
              : resolveTokenString(secondStroke.width);
            var outlineColor = resolveTokenString(secondStroke.color);
            if (secondStroke.opacity != null && secondStroke.opacity < 1) outlineColor = applyColorOpacity(outlineColor, secondStroke.opacity);
            element.style.outline = strokeWidth + " solid " + outlineColor;
          }

          if (node.effects && node.effects.length > 0) {
            var shadows = node.effects
              .filter(function(effect) { return effect.type === "shadow" && effect.value; })
              .map(function(effect) { return effect.value; });
            if (shadows.length > 0) {
              element.style.boxShadow = shadows.join(", ");
            }
            node.effects.forEach(function(effect) {
              if (effect.type === "blur" && effect.value) {
                element.style.filter = "blur(" + effect.value + ")";
              } else if (effect.type === "backdrop-blur" && effect.value) {
                element.style.backdropFilter = "blur(" + effect.value + ")";
                element.style.webkitBackdropFilter = "blur(" + effect.value + ")";
              } else if (effect.type === "inner-shadow" && effect.value) {
                var currentShadow = element.style.boxShadow;
                var inset = "inset " + effect.value;
                element.style.boxShadow = currentShadow ? currentShadow + ", " + inset : inset;
              }
            });
          }
        }

        function renderPlaceholderLabel(node) {
          if (!showPlaceholders) return null;
          if (isRuntimeBackedNode(node)) return null;
          if (node.type === "text") return null;
          if (node.children && node.children.length > 0) return null;
          if (!node.isPlaceholder && node.renderKind !== "icon" && node.renderKind !== "chart") return null;
          const label = node.label || node.name || (node.styleHints && node.styleHints.componentName);
          if (!label) return null;
          const chip = document.createElement("div");
          chip.className = "placeholder-chip";
          const icon = document.createElement("span");
          icon.className = "placeholder-icon";
          icon.innerHTML = canvasIcon("placeholder", 14);
          chip.appendChild(icon);
          const text = document.createElement("span");
          text.textContent = label;
          chip.appendChild(text);
          return chip;
        }

        function renderCanvasNode(node) {
          let element;
          if (node.type === "text") {
            if (isRuntimeBackedNode(node)) {
              element = createRuntimeElement(node) || document.createElement("span");
            } else {
              element = document.createElement("div");
            }
            element.classList.add("node", "text-node");
            element.textContent = node.text;
            element.style.fontSize = cssSize(node.fontSize) || "16px";
            element.style.fontWeight = node.fontWeight != null ? String(node.fontWeight) : "500";
            element.style.color = resolveTokenString(node.color || "#111827");
            if (node.fontFamily) element.style.fontFamily = resolveTokenString(node.fontFamily);
            element.style.textAlign = node.textAlign || "left";
            if (node.lineHeight != null) element.style.lineHeight = cssSize(node.lineHeight) || String(node.lineHeight);
            if (node.letterSpacing != null) element.style.letterSpacing = cssSize(node.letterSpacing) || String(node.letterSpacing);
            if (node.textDecoration) element.style.textDecoration = node.textDecoration;
            if (node.textTransform) element.style.textTransform = node.textTransform;
            if (node.fontStyle) element.style.fontStyle = node.fontStyle;
            if (node.whiteSpace) element.style.whiteSpace = node.whiteSpace;
            if (node.textOverflow) element.style.textOverflow = node.textOverflow;
            if (node.wordBreak) element.style.wordBreak = node.wordBreak;

            // Apply styleHints.css fallbacks for typography properties
            var textCss = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
            if (!node.fontWeight && textCss.fontWeight) element.style.fontWeight = String(textCss.fontWeight);
            if (!node.lineHeight && textCss.lineHeight) element.style.lineHeight = String(textCss.lineHeight);
            if (!node.letterSpacing && textCss.letterSpacing) element.style.letterSpacing = String(textCss.letterSpacing);
            if (!node.textAlign && textCss.textAlign) element.style.textAlign = textCss.textAlign;
            if (!node.textDecoration && textCss.textDecoration) element.style.textDecoration = textCss.textDecoration;
            if (!node.textTransform && textCss.textTransform) element.style.textTransform = textCss.textTransform;
            if (!node.fontStyle && textCss.fontStyle) element.style.fontStyle = textCss.fontStyle;
            if (!node.whiteSpace && textCss.whiteSpace) element.style.whiteSpace = textCss.whiteSpace;
            if (!node.textOverflow && textCss.textOverflow) element.style.textOverflow = textCss.textOverflow;
            if (!node.wordBreak && textCss.wordBreak) element.style.wordBreak = textCss.wordBreak;
          } else {
            element = createRuntimeElement(node) || document.createElement("div");
            element.classList.add("node", node.type + "-node");
          }

          if (node.type === "frame") {
            const frameLayout = effectiveFrameLayout(node);
            element.classList.add("frame-node");
            element.classList.add(
              frameLayout === "horizontal"
                ? "frame-horizontal"
                : frameLayout === "grid"
                  ? "frame-grid"
                  : frameLayout === "wrap"
                    ? "frame-wrap"
                    : "frame-vertical",
            );
            if (node.gap != null) element.style.gap = cssSize(node.gap) || String(node.gap);
            if (node.padding) element.style.padding = cssPadding(node.padding);
            const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
            if (frameLayout === "wrap") {
              element.style.display = "flex";
              element.style.flexWrap = "wrap";
              element.style.alignItems = css.alignItems || node.alignItems || "stretch";
              element.style.justifyContent = css.justifyContent || node.justifyContent || "flex-start";
            }
            if (frameLayout === "grid") {
              element.style.display = "grid";
              if (css.gridTemplateColumns) element.style.gridTemplateColumns = css.gridTemplateColumns;
              if (css.gridTemplateRows) element.style.gridTemplateRows = css.gridTemplateRows;
              if (css.columnGap) element.style.columnGap = css.columnGap;
              if (css.rowGap) element.style.rowGap = css.rowGap;
              if (css.justifyItems) element.style.justifyItems = css.justifyItems;
              if (css.placeItems) element.style.placeItems = css.placeItems;
              if (css.alignItems) element.style.alignItems = css.alignItems;
            }
            const renderKindClasses = ["card","button","input","menu","menu-item","chart","icon","component"];
            if (!isRuntimeBackedNode(node) && renderKindClasses.includes(node.renderKind || "")) element.classList.add("render-" + node.renderKind);

            // Icon nodes with resolved SVG content — render inline SVG
            if (node.renderKind === "icon" && node.svgContent) {
              var iconWrapper = document.createElement("div");
              iconWrapper.className = "icon-svg-wrapper";
              iconWrapper.style.display = "flex";
              iconWrapper.style.alignItems = "center";
              iconWrapper.style.justifyContent = "center";
              iconWrapper.style.width = "100%";
              iconWrapper.style.height = "100%";
              iconWrapper.innerHTML = node.svgContent;
              // Ensure SVG inherits color from parent
              var svgEl = iconWrapper.querySelector("svg");
              if (svgEl) {
                svgEl.style.width = "100%";
                svgEl.style.height = "100%";
                if (!svgEl.getAttribute("fill") || svgEl.getAttribute("fill") === "none") {
                  svgEl.style.stroke = "currentColor";
                }
              }
              element.appendChild(iconWrapper);
            } else {
              const chipKinds = ["chart","icon","component"];
              const shouldShowChip =
                !isRuntimeBackedNode(node) &&
                chipKinds.includes(node.renderKind || "") &&
                (!node.children || node.children.length === 0);
              if (shouldShowChip) {
                const chip = renderPlaceholderLabel(node);
                if (chip) element.appendChild(chip);
              }
            }
            var tag = runtimeTagName(node);
            var voidRuntime = isRuntimeBackedNode(node) && isVoidRuntimeTag(tag);
            if (!voidRuntime) {
              node.children.forEach((child) => element.appendChild(renderCanvasNode(child)));
            }
          }

          applyGenericStyles(element, node);
          applyRuntimeSemanticStyles(element, node);
          element.dataset.nodeId = node.id;
          if (node.id === selectedNodeId) element.classList.add("node-selected");

          // Trust indicators on canvas nodes (when Warnings toggle is active)
          if (showWarnings) {
            if (!isRuntimeBackedNode(node) && node.confidence === "inferred") {
              element.classList.add("node-inferred");
            }
            if (!isRuntimeBackedNode(node) && (node.isPlaceholder || (node.renderKind === "component" && (!node.children || node.children.length === 0)))) {
              element.classList.add("node-placeholder-content");
            }
          }
          element.addEventListener("mousedown", (event) => {
            if (event.button !== 0 || spaceHeld) return;
            event.stopPropagation();
            var scale = zoomPercent / 100;
            dragStartMouseX = event.clientX;
            dragStartMouseY = event.clientY;
            dragStartNodeX = Number(node.x) || 0;
            dragStartNodeY = Number(node.y) || 0;
            dragNodeEl = element;
            dragNodeData = node;
            // Defer: if mouse moves >3px before mouseup, it's a drag; otherwise it's a click
            var moved = false;
            function onMove(e) {
              var dx = (e.clientX - dragStartMouseX) / scale;
              var dy = (e.clientY - dragStartMouseY) / scale;
              if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
              if (!moved) {
                moved = true;
                isDraggingNode = true;
                // Select the node at drag start if not already selected
                if (selectedNodeId !== node.id) {
                  selectedNodeId = node.id;
                  renderAll();
                  // Re-grab the element after re-render
                  dragNodeEl = document.querySelector('[data-node-id="' + node.id + '"]');
                }
                if (dragNodeEl) dragNodeEl.style.cursor = "grabbing";
              }
              node.x = dragStartNodeX + dx;
              node.y = dragStartNodeY + dy;
              if (dragNodeEl) {
                dragNodeEl.style.position = "relative";
                dragNodeEl.style.left = node.x + "px";
                dragNodeEl.style.top = node.y + "px";
              }
            }
            function onUp(e) {
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
              if (moved) {
                // Drag completed — mark dirty and update properties panel
                isDraggingNode = false;
                if (dragNodeEl) dragNodeEl.style.cursor = "";
                if (selectedVariantIndex !== null) dirtyVariants.add(selectedVariantIndex);
                renderAll();
              } else {
                // Click — just select the node
                selectedNodeId = node.id;
                renderAll();
              }
              dragNodeEl = null;
              dragNodeData = null;
            }
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          });
          return element;
        }
`;
}
