export function getCanvasHtml(): string {
  const nonce = String(Date.now());

  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Render Schema Canvas</title>
      <style>
        :root {
          /* Inherit VS Code's color-scheme */
          color-scheme: var(--vscode-color-scheme, dark);
          /* Design surface — artboard stays white (content preview area) */
          --canvas-bg: var(--vscode-editorWidget-background, #1a1a2e);
          --canvas-dot: rgba(128,128,128,0.08);
          --artboard-bg: #ffffff;
          --artboard-shadow: 0 4px 24px rgba(0,0,0,0.12);
          --artboard-border: var(--vscode-panel-border, rgba(0,0,0,0.06));
          /* Selection */
          --select-color: var(--vscode-focusBorder, #4f8cff);
          --select-bg: var(--vscode-list-activeSelectionBackground, rgba(79, 140, 255, 0.08));
          /* Confidence */
          --confidence-exact: #22c55e;
          --confidence-inferred: #f59e0b;
          --confidence-placeholder: #6b7280;
          /* Roles */
          --role-layout: #8b5cf6;
          --role-content: #3b82f6;
          --role-control: #10b981;
          --role-decoration: #f59e0b;
          --role-placeholder: #6b7280;
          /* Core palette — mapped to VS Code theme */
          --bg: var(--vscode-editor-background, #0f172a);
          --panel: var(--vscode-sideBar-background, #111827);
          --panel-soft: var(--vscode-list-hoverBackground, #172033);
          --line: var(--vscode-panel-border, #263247);
          --ink: var(--vscode-editor-foreground, #e5eefc);
          --muted: var(--vscode-descriptionForeground, #8ba0c2);
          --accent: var(--vscode-focusBorder, #4f8cff);
          --accent-soft: var(--vscode-list-activeSelectionBackground, rgba(79, 140, 255, 0.16));
          --surface-card: #ffffff;
          --surface-elevated: #f8fafc;
          --button-surface: var(--vscode-button-secondaryBackground, #ffffff);
          --button-border: var(--vscode-button-secondaryBorder, rgba(100, 116, 139, 0.26));
          --border-primary: var(--vscode-panel-border, rgba(148, 163, 184, 0.24));
          --bg-primary: var(--vscode-editor-background, #ffffff);
          --text-secondary: var(--vscode-descriptionForeground, #64748b);
          --text-tertiary: var(--vscode-disabledForeground, #94a3b8);
          --text-tertiary-color: var(--vscode-disabledForeground, #94a3b8);
          --critical: var(--vscode-errorForeground, #ef4444);
          --spacing-x1: 4px;
          --spacing-x2: 8px;
          --spacing-x3: 12px;
          --spacing-x4: 16px;
          --spacing-x5: 20px;
          --spacing-x6: 24px;
          --radius-sm: 10px;
          --radius-md: 14px;
          --radius-lg: 20px;
          --shadow-lg: 0 18px 48px rgba(15, 23, 42, 0.16);
          --font-size-xxl: 34px;
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
        button, input, textarea, select { font: inherit; }
        .shell { height: 100vh; display: grid; grid-template-columns: 280px 1fr 340px; }
        .panel { border-right: 1px solid var(--line); background: var(--panel); min-height: 0; display: grid; grid-template-rows: auto 1fr; }
        .panel:last-child { border-right: 0; border-left: 1px solid var(--line); }
        .header { padding: 16px; border-bottom: 1px solid var(--line); display: grid; gap: 10px; }
        .title { font-size: 18px; font-weight: 700; }
        .sub { color: var(--muted); font-size: 12px; line-height: 1.5; }
        .toolbar { display: grid; gap: 10px; }
        .toolbar-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .toolbar-group { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; min-width: 0; }
        .toolbar-label { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); font-weight: 700; }
        .toolbar-badge { display: inline-flex; padding: 6px 10px; border-radius: 999px; background: rgba(255,255,255,0.03); border: 1px solid var(--line); color: var(--ink); font-size: 11px; }
        .toolbar-spacer { flex: 1; }
        .toolbar-toggle { padding: 6px 10px; font-size: 11px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--muted); cursor: pointer; transition: all 0.15s; }
        .toolbar-toggle.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
        button { border: 1px solid var(--line); background: var(--panel-soft); color: var(--ink); border-radius: 10px; padding: 10px 12px; cursor: pointer; transition: background 0.15s, border-color 0.15s; }
        button:hover { background: rgba(79, 140, 255, 0.08); border-color: rgba(79, 140, 255, 0.25); }
        button.primary { background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); border-color: #1d4ed8; }
        button.primary:hover { background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); }
        .body { overflow: auto; min-height: 0; }

        /* Layer tree */
        .tree { padding: 8px 4px; }
        .tree button { text-align: left; width: 100%; }
        .tree-node { }
        .tree-node > .tree-row { padding-left: calc(var(--depth) * 16px + 4px); }
        .tree-row { display: flex; align-items: center; height: 28px; padding-right: 8px; border-radius: 6px; cursor: pointer; transition: background 0.1s; }
        .tree-row:hover { background: var(--panel-soft); }
        .tree-node.active > .tree-row { background: var(--accent-soft); }
        .tree-chevron { width: 16px; height: 28px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 10px; color: var(--muted); user-select: none; }
        .tree-chevron.has-children { cursor: pointer; }
        .tree-chevron.has-children:hover { color: var(--ink); }
        .tree-chevron svg { width: 8px; height: 8px; fill: currentColor; transition: transform 0.15s ease; }
        .tree-node.collapsed > .tree-row .tree-chevron svg { transform: rotate(-90deg); }
        .tree-node.collapsed > .tree-children { display: none; }
        .role-icon { font-size: 10px; opacity: 0.7; flex-shrink: 0; width: 16px; text-align: center; }
        .tree-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
        .confidence-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; margin-left: 4px; }
        .confidence-exact { background: var(--confidence-exact); }
        .confidence-inferred { background: var(--confidence-inferred); }
        .confidence-placeholder { background: var(--confidence-placeholder); }

        /* Canvas */
        .canvas-wrap {
          background: var(--canvas-bg);
          background-image: radial-gradient(circle, var(--canvas-dot) 1px, transparent 1px);
          background-size: 20px 20px;
          padding: 48px 24px;
          overflow: hidden;
          position: relative;
        }
        .canvas-stage { min-width: 960px; min-height: 720px; display: grid; place-items: start center; }
        .artboard-frame {
          background: var(--artboard-bg);
          border: 1px solid var(--artboard-border);
          border-radius: 8px;
          box-shadow: var(--artboard-shadow);
          overflow: hidden;
        }
        .artboard-header {
          padding: 8px 12px;
          font-size: 11px;
          font-weight: 600;
          color: #64748b;
          border-bottom: 1px solid rgba(0,0,0,0.04);
          background: rgba(0,0,0,0.02);
          letter-spacing: 0.02em;
        }
        .artboard-body { padding: 0; }
        .canvas-root { color: #111827; padding: 18px; }

        /* Nodes */
        .node { position: relative; min-width: 0; transition: outline 0.12s; }
        .frame-node { display: flex; min-width: 40px; min-height: 24px; }
        .frame-vertical { flex-direction: column; }
        .frame-horizontal { flex-direction: row; }
        .node-selected { outline: 2px solid var(--select-color); outline-offset: 2px; }
        .text-node { min-width: 8px; white-space: pre-wrap; }
        .render-card { background: var(--surface-card); border: 1px solid var(--border-primary); border-radius: var(--radius-md); box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04); }
        .render-button { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 var(--spacing-x3); border-radius: var(--radius-sm); background: var(--button-surface); border: 1px solid var(--button-border); color: #0f172a; font-weight: 600; }
        .render-input { display: flex; align-items: center; justify-content: space-between; min-height: 40px; padding: 0 var(--spacing-x3); border-radius: var(--radius-sm); background: var(--surface-card); border: 1px solid var(--border-primary); color: #334155; }
        .render-menu { background: var(--surface-elevated); border: 1px dashed var(--border-primary); border-radius: var(--radius-sm); padding: var(--spacing-x2); }
        .render-menu-item { background: rgba(15, 23, 42, 0.03); border: 1px solid rgba(148, 163, 184, 0.18); border-radius: 10px; padding: 8px 10px; }
        .render-chart { min-height: 200px; background: linear-gradient(180deg, rgba(37,99,235,0.08), rgba(15,23,42,0.02)); border: 1px dashed rgba(59,130,246,0.35); border-radius: var(--radius-md); padding: var(--spacing-x3); align-items: center; justify-content: center; }
        .render-icon { width: 32px; height: 32px; border-radius: 999px; background: rgba(15,23,42,0.06); border: 1px solid rgba(15,23,42,0.08); align-items: center; justify-content: center; }
        .render-component { background: rgba(37,99,235,0.05); border: 1px dashed rgba(59,130,246,0.35); border-radius: var(--radius-sm); padding: var(--spacing-x2); }
        .placeholder-chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 5px 9px; background: rgba(15,23,42,0.06); color: #475569; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; text-transform: uppercase; border: 1px dashed rgba(0,0,0,0.12); }
        .placeholder-icon { font-size: 12px; opacity: 0.5; }

        /* Properties panel */
        .prop-panel { padding: 16px; display: grid; gap: 14px; align-content: start; }
        .prop-section { border-top: 1px solid var(--line); padding-top: 12px; }
        .prop-section:first-child { border-top: none; padding-top: 0; }
        .prop-section-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 10px; }
        .field { display: grid; gap: 6px; }
        .field label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; display: flex; align-items: center; gap: 6px; }
        .confidence-tag { font-size: 9px; font-weight: 600; padding: 1px 5px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.04em; }
        .confidence-tag-inferred { background: rgba(245, 158, 11, 0.15); color: #f59e0b; }
        .confidence-tag-placeholder { background: rgba(107, 114, 128, 0.15); color: #9ca3af; }
        input, textarea, select { width: 100%; background: var(--vscode-input-background, #0b1220); color: var(--vscode-input-foreground, var(--ink)); border: 1px solid var(--vscode-input-border, var(--line)); border-radius: 10px; padding: 10px 12px; }
        textarea { min-height: 88px; resize: vertical; }
        .pill { display: inline-flex; padding: 6px 10px; border-radius: 999px; background: var(--vscode-input-background, #0b1220); border: 1px solid var(--line); color: var(--muted); font-size: 12px; }
        .role-badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; }
        .role-badge-layout-container { background: rgba(139, 92, 246, 0.12); color: #a78bfa; }
        .role-badge-content-block { background: rgba(59, 130, 246, 0.12); color: #60a5fa; }
        .role-badge-control { background: rgba(16, 185, 129, 0.12); color: #34d399; }
        .role-badge-decoration { background: rgba(245, 158, 11, 0.12); color: #fbbf24; }
        .role-badge-placeholder { background: rgba(107, 114, 128, 0.12); color: #9ca3af; }
        .role-badge-text { background: rgba(255, 255, 255, 0.06); color: #cbd5e1; }
        .role-badge-image { background: rgba(236, 72, 153, 0.12); color: #f472b6; }

        /* Warning button + drawer */
        .warning-btn { display: none; padding: 6px 10px; font-size: 11px; font-weight: 600; border-radius: 8px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.25); color: #fbbf24; cursor: pointer; }
        .warning-btn:hover { background: rgba(245, 158, 11, 0.18); }
        .warning-drawer { display: none; margin: 0 16px; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(245, 158, 11, 0.28); background: rgba(245, 158, 11, 0.06); color: #fef3c7; font-size: 12px; max-height: 200px; overflow: auto; }
        .warning-drawer.open { display: block; }
        .warning-drawer ul { margin: 8px 0 0 18px; padding: 0; }
        .warning-drawer li { margin-bottom: 4px; line-height: 1.4; }
      </style>
    </head>
    <body>
      <div class="shell">
        <aside class="panel">
          <div class="header">
            <div class="title">Layers</div>
            <div class="sub" id="schema-summary">No schema loaded</div>
          </div>
          <div class="body tree" id="layer-tree"></div>
        </aside>
        <main class="panel" style="grid-template-columns:1fr;">
          <div class="header">
            <div class="title">Canvas</div>
            <div class="sub">Inspect and refine the extracted design schema, then generate an implementation brief for Cursor, Claude Code, or Codex.</div>
            <div class="toolbar">
              <div class="toolbar-row">
                <div class="toolbar-group">
                  <span class="toolbar-label">Context</span>
                  <span class="toolbar-badge" id="canvas-context">No schema loaded</span>
                  <span class="toolbar-badge" id="selection-breadcrumb">No selection</span>
                </div>
                <div class="toolbar-spacer"></div>
                <div class="toolbar-group">
                  <span class="toolbar-label">Actions</span>
                  <button id="save-schema" class="primary">Save Schema</button>
                  <button id="generate-brief">Generate Brief</button>
                  <button id="copy-brief">Copy Brief</button>
                  <button id="warning-btn" class="warning-btn"></button>
                </div>
              </div>
              <div class="toolbar-row">
                <div class="toolbar-group">
                  <span class="toolbar-label">View</span>
                  <button id="zoom-out">-</button>
                  <span class="toolbar-badge" id="zoom-value">100%</span>
                  <button id="zoom-in">+</button>
                  <button id="zoom-fit">Fit</button>
                  <button class="toolbar-toggle active" data-toggle="warnings">Warnings</button>
                  <button class="toolbar-toggle active" data-toggle="placeholders">Placeholders</button>
                  <button class="toolbar-toggle" data-toggle="raw-labels">Raw Labels</button>
                </div>
              </div>
            </div>
          </div>
          <div id="warning-drawer" class="warning-drawer"></div>
          <div class="body canvas-wrap">
            <div class="canvas-stage">
              <div id="canvas-root"></div>
            </div>
          </div>
        </main>
        <aside class="panel">
          <div class="header">
            <div class="title">Properties</div>
            <div class="sub" id="selected-node-meta">Select a node to edit</div>
          </div>
          <div class="body prop-panel" id="properties-panel"></div>
        </aside>
      </div>
      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        let documentState = null;
        let designState = null;
        let designStateDirty = false;
        let selectedNodeId = null;
        let warningDrawerOpen = false;
        let zoomPercent = 100;
        let panX = 0;
        let panY = 0;
        var isPanning = false;
        var panStartX = 0;
        var panStartY = 0;
        var spaceHeld = false;
        let showWarnings = true;
        let showPlaceholders = true;
        let showRawLabels = false;

        const layerTree = document.getElementById("layer-tree");
        const canvasRoot = document.getElementById("canvas-root");
        const propertiesPanel = document.getElementById("properties-panel");
        const schemaSummary = document.getElementById("schema-summary");
        const selectedNodeMeta = document.getElementById("selected-node-meta");
        const warningBtn = document.getElementById("warning-btn");
        const warningDrawer = document.getElementById("warning-drawer");
        const canvasContext = document.getElementById("canvas-context");
        const selectionBreadcrumb = document.getElementById("selection-breadcrumb");
        const zoomValue = document.getElementById("zoom-value");

        const ROLE_ICONS = {
          "layout-container": "\\u229e",
          "content-block": "\\u25fb",
          "control": "\\u25c9",
          "decoration": "\\u25c7",
          "placeholder": "\\u2298",
          "text": "T",
          "image": "\\u25a3"
        };

        const canvasTokens = {
          "--spacing-x1": "4px",
          "--spacing-x2": "8px",
          "--spacing-x3": "12px",
          "--spacing-x4": "16px",
          "--spacing-x5": "20px",
          "--spacing-x6": "24px",
          "--radius-sm": "10px",
          "--radius-md": "14px",
          "--radius-lg": "20px",
          "--bg-primary": "#ffffff",
          "--surface-card": "#ffffff",
          "--surface-elevated": "#f8fafc",
          "--border-primary": "rgba(148, 163, 184, 0.24)",
          "--shadow-lg": "0 18px 48px rgba(15, 23, 42, 0.16)",
          "--font-size-xxl": "34px",
          "--critical": "#ef4444",
          "--text-secondary": "#64748b",
          "--text-tertiary": "#94a3b8",
          "--text-tertiary-color": "#94a3b8"
        };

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

        const collapsedNodes = new Set();

        function renderTreeNode(designNode, depth, parentEl) {
          if (!designNode) return;
          const hasChildren = designNode.children && designNode.children.length > 0;
          const isCollapsed = collapsedNodes.has(designNode.id);

          const nodeEl = document.createElement("div");
          nodeEl.className = "tree-node" + (designNode.id === selectedNodeId ? " active" : "") + (isCollapsed ? " collapsed" : "");
          nodeEl.style.setProperty("--depth", String(depth));

          const row = document.createElement("div");
          row.className = "tree-row";

          // Chevron
          const chevron = document.createElement("span");
          chevron.className = "tree-chevron" + (hasChildren ? " has-children" : "");
          if (hasChildren) {
            chevron.innerHTML = '<svg viewBox="0 0 8 8"><path d="M1.5 1L6.5 4L1.5 7z"/></svg>';
            chevron.addEventListener("click", (e) => {
              e.stopPropagation();
              if (collapsedNodes.has(designNode.id)) {
                collapsedNodes.delete(designNode.id);
              } else {
                collapsedNodes.add(designNode.id);
              }
              renderAll();
            });
          }
          row.appendChild(chevron);

          // Role icon
          const roleIcon = document.createElement("span");
          roleIcon.className = "role-icon";
          roleIcon.textContent = ROLE_ICONS[designNode.role] || "";
          row.appendChild(roleIcon);

          // Label
          const labelSpan = document.createElement("span");
          labelSpan.className = "tree-label";
          labelSpan.textContent = showRawLabels
            ? ((designNode.rawName || designNode.semanticName) + " · " + designNode.type)
            : designNode.semanticName;
          row.appendChild(labelSpan);

          // Confidence dot
          const dot = document.createElement("span");
          dot.className = "confidence-dot confidence-" + designNode.confidence;
          row.appendChild(dot);

          row.title = (designNode.rawName || designNode.semanticName) + " (" + designNode.type + ")";

          row.addEventListener("click", () => {
            selectedNodeId = designNode.id;
            renderAll();
          });
          nodeEl.appendChild(row);

          // Children container
          if (hasChildren) {
            const childrenEl = document.createElement("div");
            childrenEl.className = "tree-children";
            designNode.children.forEach((child) => renderTreeNode(child, depth + 1, childrenEl));
            nodeEl.appendChild(childrenEl);
          }

          parentEl.appendChild(nodeEl);
        }

        function resolveTokenString(value) {
          if (typeof value !== "string") return value;
          return value.replace(/var\\((--[^)]+)\\)/g, (_, token) => canvasTokens[token] || "0px");
        }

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
            .map((item) => cssSize(item) || item)
            .join(" ");
        }

        function fillColor(node) {
          return node.fills && node.fills[0] ? resolveTokenString(node.fills[0].color) : undefined;
        }

        function effectiveFrameLayout(node) {
          if (node.layout === "absolute") return "absolute";
          const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          if (css.display === "flex") {
            return css.flexDirection === "column" ? "vertical" : "horizontal";
          }
          return node.layout || "vertical";
        }

        function stroke(node) {
          return node.strokes && node.strokes[0] ? node.strokes[0] : undefined;
        }

        function applyGenericStyles(element, node) {
          const bg = fillColor(node);
          if (bg) element.style.background = bg;
          if ("radius" in node && node.radius != null) element.style.borderRadius = cssSize(node.radius) || String(node.radius);
          const nodeStroke = stroke(node);
          if (nodeStroke) {
            const strokeWidth = typeof nodeStroke.width === "number" ? nodeStroke.width + "px" : resolveTokenString(nodeStroke.width);
            element.style.border = strokeWidth + " solid " + resolveTokenString(nodeStroke.color);
          }
          const width = cssSize(node.width);
          const height = cssSize(node.height);
          const minWidth = cssSize(node.minWidth);
          const minHeight = cssSize(node.minHeight);
          const maxWidth = cssSize(node.maxWidth);
          const maxHeight = cssSize(node.maxHeight);
          if (width) element.style.width = width;
          if (height) element.style.height = height;
          if (minWidth) element.style.minWidth = minWidth;
          if (minHeight) element.style.minHeight = minHeight;
          if (maxWidth) element.style.maxWidth = maxWidth;
          if (maxHeight) element.style.maxHeight = maxHeight;
          if (node.visible === false) element.style.opacity = "0.4";
          if (node.opacity != null) element.style.opacity = String(node.opacity);

          const css = node.styleHints && node.styleHints.css ? node.styleHints.css : {};
          Object.entries(css).forEach(([key, value]) => {
            const resolved = typeof value === "number" ? String(value) : resolveTokenString(value);
            if (key === "padding" && typeof resolved === "string") {
              element.style.padding = resolved;
              return;
            }
            if (key === "margin") {
              element.style.margin = resolved;
              return;
            }
            if (key === "boxShadow") {
              element.style.boxShadow = resolved;
              return;
            }
            if (key === "backdropFilter") {
              element.style.backdropFilter = resolved;
              return;
            }
            if (key === "backgroundColor") {
              element.style.background = resolved;
              return;
            }
            if (key === "border") {
              element.style.border = resolved;
              return;
            }
            if (key === "color") {
              element.style.color = resolved;
              return;
            }
            if (key in element.style) {
              element.style[key] = resolved;
            }
          });
        }

        function renderPlaceholderLabel(node) {
          if (!showPlaceholders) return null;
          const label = node.label || node.name || node.styleHints?.componentName;
          if (!label) return null;
          const chip = document.createElement("div");
          chip.className = "placeholder-chip";
          const icon = document.createElement("span");
          icon.className = "placeholder-icon";
          icon.textContent = "\\u2298";
          chip.appendChild(icon);
          const text = document.createElement("span");
          text.textContent = label;
          chip.appendChild(text);
          return chip;
        }

        function renderCanvasNode(node) {
          let element;
          if (node.type === "text") {
            element = document.createElement("div");
            element.className = "node text-node";
            element.textContent = node.text;
            element.style.fontSize = cssSize(node.fontSize) || "16px";
            element.style.fontWeight = node.fontWeight != null ? String(node.fontWeight) : "500";
            element.style.color = resolveTokenString(node.color || "#111827");
            element.style.textAlign = node.textAlign || "left";
            if (node.lineHeight != null) element.style.lineHeight = cssSize(node.lineHeight) || String(node.lineHeight);
            if (node.letterSpacing != null) element.style.letterSpacing = cssSize(node.letterSpacing) || String(node.letterSpacing);
          } else {
            element = document.createElement("div");
            element.className = "node " + node.type + "-node";
          }

          if (node.type === "frame") {
            const frameLayout = effectiveFrameLayout(node);
            element.classList.add("frame-node");
            element.classList.add(frameLayout === "horizontal" ? "frame-horizontal" : "frame-vertical");
            if (node.gap != null) {
              element.style.gap = cssSize(node.gap) || String(node.gap);
            }
            if (node.padding) {
              element.style.padding = cssPadding(node.padding);
            }
            if (node.renderKind === "card") element.classList.add("render-card");
            if (node.renderKind === "button") element.classList.add("render-button");
            if (node.renderKind === "input") element.classList.add("render-input");
            if (node.renderKind === "menu") element.classList.add("render-menu");
            if (node.renderKind === "menu-item") element.classList.add("render-menu-item");
            if (node.renderKind === "chart") element.classList.add("render-chart");
            if (node.renderKind === "icon") element.classList.add("render-icon");
            if (node.renderKind === "component") element.classList.add("render-component");

            const chip = ["button", "input", "menu", "menu-item", "chart", "icon", "component"].includes(node.renderKind || "")
              ? renderPlaceholderLabel(node)
              : null;
            if (chip) element.appendChild(chip);

            node.children.forEach((child) => {
              element.appendChild(renderCanvasNode(child));
            });
          }

          applyGenericStyles(element, node);
          element.dataset.nodeId = node.id;
          if (node.id === selectedNodeId) element.classList.add("node-selected");
          element.addEventListener("click", (event) => {
            event.stopPropagation();
            selectedNodeId = node.id;
            renderAll();
          });
          return element;
        }

        function patchSelectedNode(updater) {
          if (!documentState || !selectedNodeId) return;
          const node = findNode(documentState.root, selectedNodeId);
          if (!node) return;
          updater(node);
          designStateDirty = true;
          vscode.postMessage({ type: "normalize-document", document: documentState });
          renderAll();
        }

        function stringifyValue(value) {
          if (value == null) return "";
          if (typeof value === "string" || typeof value === "number") return String(value);
          return JSON.stringify(value);
        }

        function parseFlexibleValue(value) {
          if (value === "") return undefined;
          const numeric = Number(value);
          return Number.isNaN(numeric) ? value : numeric;
        }

        function renderWarnings() {
          const warnings = documentState?.meta?.warnings || [];
          if (!warnings.length || !showWarnings) {
            warningBtn.style.display = "none";
            warningDrawer.innerHTML = "";
            warningDrawer.classList.remove("open");
            return;
          }
          warningBtn.style.display = "inline-flex";
          warningBtn.textContent = "\\u26a0 " + warnings.length + " warning" + (warnings.length !== 1 ? "s" : "");

          warningDrawer.innerHTML = "<strong>Extraction Diagnostics</strong><ul>" +
            warnings.slice(0, 12).map((warning) => "<li>" + warning.replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</li>").join("") +
            (warnings.length > 12 ? "<li>\\u2026and " + (warnings.length - 12) + " more</li>" : "") +
            "</ul>";

          if (warningDrawerOpen) {
            warningDrawer.classList.add("open");
          } else {
            warningDrawer.classList.remove("open");
          }
        }

        warningBtn.addEventListener("click", () => {
          warningDrawerOpen = !warningDrawerOpen;
          warningDrawer.classList.toggle("open", warningDrawerOpen);
        });

        function confidenceTag(confidence) {
          if (!confidence || confidence === "exact") return "";
          const cls = confidence === "inferred" ? "confidence-tag-inferred" : "confidence-tag-placeholder";
          return '<span class="confidence-tag ' + cls + '">' + confidence + '</span>';
        }

        function renderProperties() {
          propertiesPanel.innerHTML = "";
          if (!documentState || !selectedNodeId) {
            propertiesPanel.innerHTML = '<div class="pill">No node selected</div>';
            selectedNodeMeta.textContent = "Select a node to edit";
            return;
          }

          const node = findNode(documentState.root, selectedNodeId);
          if (!node) return;

          const designNode = !designStateDirty && designState
            ? findDesignNode(designState.root, selectedNodeId)
            : null;
          const semName = designNode ? designNode.semanticName : (node.label || node.name || node.id);
          const role = designNode ? designNode.role : null;
          const confidence = designNode ? designNode.confidence : null;

          selectedNodeMeta.textContent = semName;

          // Identity section
          const identitySection = document.createElement("div");
          identitySection.className = "prop-section";
          identitySection.innerHTML = '<div class="prop-section-title">Identity</div>';

          const nameField = document.createElement("div");
          nameField.className = "field";
          const nameLabel = document.createElement("label");
          nameLabel.textContent = "Semantic Name";
          nameField.appendChild(nameLabel);
          const namePill = document.createElement("div");
          namePill.className = "pill";
          namePill.textContent = semName;
          nameField.appendChild(namePill);
          identitySection.appendChild(nameField);

          if (role) {
            const roleField = document.createElement("div");
            roleField.className = "field";
            const roleLabel = document.createElement("label");
            roleLabel.textContent = "Role";
            roleField.appendChild(roleLabel);
            const roleBadge = document.createElement("div");
            roleBadge.className = "role-badge role-badge-" + role;
            roleBadge.textContent = (ROLE_ICONS[role] || "") + " " + role;
            roleField.appendChild(roleBadge);
            identitySection.appendChild(roleField);
          }

          if (confidence) {
            const confField = document.createElement("div");
            confField.className = "field";
            const confLabel = document.createElement("label");
            confLabel.textContent = "Confidence";
            confField.appendChild(confLabel);
            const confPill = document.createElement("div");
            confPill.style.display = "flex";
            confPill.style.alignItems = "center";
            confPill.style.gap = "6px";
            const confDot = document.createElement("span");
            confDot.className = "confidence-dot confidence-" + confidence;
            confPill.appendChild(confDot);
            const confText = document.createElement("span");
            confText.style.fontSize = "12px";
            confText.style.color = "var(--muted)";
            confText.textContent = confidence;
            confPill.appendChild(confText);
            confField.appendChild(confPill);
            identitySection.appendChild(confField);
          }

          const editNameField = document.createElement("div");
          editNameField.className = "field";
          const editNameLabel = document.createElement("label");
          editNameLabel.textContent = "Name";
          editNameField.appendChild(editNameLabel);
          const editNameInput = document.createElement("input");
          editNameInput.value = node.name || "";
          editNameInput.addEventListener("change", () => patchSelectedNode((draft) => draft.name = editNameInput.value));
          editNameField.appendChild(editNameInput);
          identitySection.appendChild(editNameField);

          const editLabelField = document.createElement("div");
          editLabelField.className = "field";
          const editLabelLabel = document.createElement("label");
          editLabelLabel.textContent = "Label";
          editLabelField.appendChild(editLabelLabel);
          const editLabelInput = document.createElement("input");
          editLabelInput.value = node.label || "";
          editLabelInput.addEventListener("change", () => patchSelectedNode((draft) => draft.label = editLabelInput.value));
          editLabelField.appendChild(editLabelInput);
          identitySection.appendChild(editLabelField);

          const visField = document.createElement("div");
          visField.className = "field";
          const visLabel = document.createElement("label");
          visLabel.textContent = "Visible";
          visField.appendChild(visLabel);
          const visSelect = document.createElement("select");
          ["true", "false"].forEach((opt) => {
            const el = document.createElement("option");
            el.value = opt;
            el.textContent = opt;
            if ((node.visible === false ? "false" : "true") === opt) el.selected = true;
            visSelect.appendChild(el);
          });
          visSelect.addEventListener("change", () => patchSelectedNode((draft) => draft.visible = visSelect.value !== "false"));
          visField.appendChild(visSelect);
          identitySection.appendChild(visField);

          propertiesPanel.appendChild(identitySection);

          // Layout section (frames only)
          if (node.type === "frame") {
            const layoutSection = document.createElement("div");
            layoutSection.className = "prop-section";
            layoutSection.innerHTML = '<div class="prop-section-title">Layout</div>';

            addSelectField(layoutSection, "Direction", node.layout || "vertical", ["vertical", "horizontal", "absolute"],
              (val) => patchSelectedNode((draft) => draft.layout = val));
            addInputField(layoutSection, "Gap", stringifyValue(node.gap || 0),
              (val) => patchSelectedNode((draft) => draft.gap = parseFlexibleValue(val)), confidence);
            addTextareaField(layoutSection, "Padding", JSON.stringify(node.padding || { top: 0, right: 0, bottom: 0, left: 0 }),
              (val) => patchSelectedNode((draft) => draft.padding = JSON.parse(val)));

            propertiesPanel.appendChild(layoutSection);
          }

          // Typography section (text only)
          if (node.type === "text") {
            const typoSection = document.createElement("div");
            typoSection.className = "prop-section";
            typoSection.innerHTML = '<div class="prop-section-title">Typography</div>';

            addTextareaField(typoSection, "Text", node.text,
              (val) => patchSelectedNode((draft) => draft.text = val));
            addInputField(typoSection, "Font Size", stringifyValue(node.fontSize || 16),
              (val) => patchSelectedNode((draft) => draft.fontSize = parseFlexibleValue(val)), confidence);
            addInputField(typoSection, "Font Weight", stringifyValue(node.fontWeight || 500),
              (val) => patchSelectedNode((draft) => draft.fontWeight = parseFlexibleValue(val)), confidence);
            addInputField(typoSection, "Color", node.color || "#111827",
              (val) => patchSelectedNode((draft) => draft.color = val), confidence);

            propertiesPanel.appendChild(typoSection);
          }

          // Fill & Stroke section
          if (node.type === "frame" || node.type === "rect" || node.type === "image") {
            const hasFill = node.fills && node.fills[0];
            const hasStroke = node.strokes && node.strokes[0];
            const hasRadius = node.radius != null && node.radius !== 0;
            if (hasFill || hasStroke || hasRadius) {
              const fillSection = document.createElement("div");
              fillSection.className = "prop-section";
              fillSection.innerHTML = '<div class="prop-section-title">Fill & Stroke</div>';

              addInputField(fillSection, "Fill", hasFill ? node.fills[0].color : "",
                (val) => patchSelectedNode((draft) => draft.fills = val ? [{ type: "solid", color: val }] : []), confidence);
              addInputField(fillSection, "Radius", stringifyValue(node.radius || 0),
                (val) => patchSelectedNode((draft) => draft.radius = parseFlexibleValue(val)), confidence);

              propertiesPanel.appendChild(fillSection);
            }
          }

          // Size section
          if (node.type === "frame" || node.type === "rect" || node.type === "image") {
            const sizeSection = document.createElement("div");
            sizeSection.className = "prop-section";
            sizeSection.innerHTML = '<div class="prop-section-title">Size</div>';

            addInputField(sizeSection, "Width", stringifyValue(node.width),
              (val) => patchSelectedNode((draft) => draft.width = parseFlexibleValue(val)), confidence);
            addInputField(sizeSection, "Height", stringifyValue(node.height),
              (val) => patchSelectedNode((draft) => draft.height = parseFlexibleValue(val)), confidence);

            propertiesPanel.appendChild(sizeSection);
          }
        }

        function addInputField(parent, labelText, value, onChange, confidence) {
          const wrapper = document.createElement("div");
          wrapper.className = "field";
          const label = document.createElement("label");
          label.textContent = labelText;
          if (confidence && confidence !== "exact") {
            label.innerHTML = labelText + " " + confidenceTag(confidence);
          }
          wrapper.appendChild(label);
          const input = document.createElement("input");
          input.value = value;
          input.addEventListener("change", () => onChange(input.value));
          wrapper.appendChild(input);
          parent.appendChild(wrapper);
        }

        function addTextareaField(parent, labelText, value, onChange) {
          const wrapper = document.createElement("div");
          wrapper.className = "field";
          const label = document.createElement("label");
          label.textContent = labelText;
          wrapper.appendChild(label);
          const ta = document.createElement("textarea");
          ta.value = value;
          ta.addEventListener("change", () => onChange(ta.value));
          wrapper.appendChild(ta);
          parent.appendChild(wrapper);
        }

        function addSelectField(parent, labelText, value, options, onChange) {
          const wrapper = document.createElement("div");
          wrapper.className = "field";
          const label = document.createElement("label");
          label.textContent = labelText;
          wrapper.appendChild(label);
          const sel = document.createElement("select");
          options.forEach((opt) => {
            const el = document.createElement("option");
            el.value = opt;
            el.textContent = opt;
            if (opt === value) el.selected = true;
            sel.appendChild(el);
          });
          sel.addEventListener("change", () => onChange(sel.value));
          wrapper.appendChild(sel);
          parent.appendChild(wrapper);
        }

        function renderAll() {
          if (!documentState) return;
          schemaSummary.textContent = documentState.componentId + " \\u00b7 " + documentState.scenarioName;
          canvasContext.textContent = documentState.componentId + " / " + documentState.scenarioName;
          layerTree.innerHTML = "";
          if (designState && !designStateDirty) {
            renderTreeNode(designState.root, 0, layerTree);
          } else {
            renderTreeNodeFallback(documentState.root, 0, layerTree);
          }
          renderWarnings();
          canvasRoot.innerHTML = "";

          const artboard = document.createElement("div");
          artboard.className = "artboard-frame";
          artboard.style.width = cssSize(documentState.width || 960);
          artboard.style.minHeight = cssSize(documentState.height || 720);

          const artboardHeader = document.createElement("div");
          artboardHeader.className = "artboard-header";
          artboardHeader.textContent = documentState.componentId + " / " + documentState.scenarioName;
          artboard.appendChild(artboardHeader);

          const artboardBody = document.createElement("div");
          artboardBody.className = "artboard-body";
          const canvasInner = document.createElement("div");
          canvasInner.className = "canvas-root";
          canvasInner.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + (zoomPercent / 100) + ")";
          canvasInner.style.transformOrigin = "top left";
          canvasInner.appendChild(renderCanvasNode(documentState.root));
          artboardBody.appendChild(canvasInner);
          artboard.appendChild(artboardBody);

          canvasRoot.appendChild(artboard);
          zoomValue.textContent = zoomPercent + "%";
          if (!selectedNodeId) {
            selectionBreadcrumb.textContent = "Root";
          } else {
            const activeNode = findNode(documentState.root, selectedNodeId);
            selectionBreadcrumb.textContent = activeNode ? (activeNode.label || activeNode.name || activeNode.id) : "Selection";
          }
          renderProperties();
        }

        function renderTreeNodeFallback(node, depth, parentEl) {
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
            chevron.innerHTML = '<svg viewBox="0 0 8 8"><path d="M1.5 1L6.5 4L1.5 7z"/></svg>';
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
            node.children.forEach((child) => renderTreeNodeFallback(child, depth + 1, childrenEl));
            nodeEl.appendChild(childrenEl);
          }

          parentEl.appendChild(nodeEl);
        }

        document.getElementById("save-schema").addEventListener("click", () => {
          if (documentState) vscode.postMessage({ type: "save-schema", document: documentState });
        });
        document.getElementById("generate-brief").addEventListener("click", () => {
          if (documentState) vscode.postMessage({ type: "generate-brief", document: documentState });
        });
        document.getElementById("copy-brief").addEventListener("click", () => {
          if (documentState) vscode.postMessage({ type: "copy-brief", document: documentState });
        });
        document.getElementById("zoom-in").addEventListener("click", () => {
          zoomPercent = Math.min(500, zoomPercent + 10);
          renderAll();
        });
        document.getElementById("zoom-out").addEventListener("click", () => {
          zoomPercent = Math.max(10, zoomPercent - 10);
          renderAll();
        });
        document.getElementById("zoom-fit").addEventListener("click", () => {
          zoomPercent = 100;
          panX = 0;
          panY = 0;
          renderAll();
        });

        // Wheel zoom (Ctrl+wheel or pinch gesture on trackpad)
        var canvasArea = document.querySelector(".canvas-wrap");
        if (canvasArea) {
          canvasArea.addEventListener("wheel", function(e) {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              e.stopPropagation();

              var rect = canvasArea.getBoundingClientRect();
              var mouseX = e.clientX - rect.left;
              var mouseY = e.clientY - rect.top;

              var oldZoom = zoomPercent / 100;
              var zoomDelta = -e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 10 ? 8 : 0.5);
              zoomPercent = Math.min(500, Math.max(10, zoomPercent + zoomDelta));
              var newZoom = zoomPercent / 100;

              panX = mouseX - (mouseX - panX) * (newZoom / oldZoom);
              panY = mouseY - (mouseY - panY) * (newZoom / oldZoom);

              renderAll();
            }
          }, { passive: false });

          canvasArea.addEventListener("mousedown", function(e) {
            if (e.button === 1 || (e.button === 0 && spaceHeld)) {
              e.preventDefault();
              isPanning = true;
              panStartX = e.clientX - panX;
              panStartY = e.clientY - panY;
              canvasArea.style.cursor = "grabbing";
            }
          });

          window.addEventListener("mousemove", function(e) {
            if (!isPanning) return;
            panX = e.clientX - panStartX;
            panY = e.clientY - panStartY;
            var inner = document.querySelector(".canvas-root");
            if (inner) {
              inner.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + (zoomPercent / 100) + ")";
            }
          });

          window.addEventListener("mouseup", function() {
            if (isPanning) {
              isPanning = false;
              canvasArea.style.cursor = "";
            }
          });

          window.addEventListener("keydown", function(e) {
            if (e.code === "Space" && !e.repeat && e.target === document.body) {
              e.preventDefault();
              spaceHeld = true;
              canvasArea.style.cursor = "grab";
            }
          });

          window.addEventListener("keyup", function(e) {
            if (e.code === "Space") {
              spaceHeld = false;
              if (!isPanning) canvasArea.style.cursor = "";
            }
          });
        }

        document.querySelectorAll(".toolbar-toggle").forEach((button) => {
          button.addEventListener("click", () => {
            const toggle = button.getAttribute("data-toggle");
            if (toggle === "warnings") showWarnings = !showWarnings;
            if (toggle === "placeholders") showPlaceholders = !showPlaceholders;
            if (toggle === "raw-labels") showRawLabels = !showRawLabels;
            button.classList.toggle("active");
            if (toggle === "raw-labels") {
              button.textContent = showRawLabels ? "Raw Labels" : "Semantic Labels";
            }
            renderAll();
          });
        });

        window.addEventListener("message", (event) => {
          const message = event.data;
          if (message.type === "load-document") {
            documentState = message.document;
            designState = message.designDocument || null;
            designStateDirty = false;
            selectedNodeId = documentState.root.id;
            renderAll();
          } else if (message.type === "load-design-document") {
            designState = message.designDocument || null;
            designStateDirty = false;
            renderAll();
          }
        });

        vscode.postMessage({ type: "ready" });
      </script>
    </body>
  </html>`;
}
