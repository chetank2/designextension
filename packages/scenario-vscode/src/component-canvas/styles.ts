export function getCanvasStyles(): string {
  return `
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
          /* Confidence — mapped to VS Code semantic colors */
          --confidence-exact: var(--vscode-testing-runAction, var(--vscode-charts-green, #22c55e));
          --confidence-inferred: var(--vscode-editorWarning-foreground, var(--vscode-charts-yellow, #f59e0b));
          --confidence-placeholder: var(--vscode-disabledForeground, #6b7280);
          /* Roles — mapped to VS Code semantic colors */
          --role-layout: var(--vscode-charts-purple, #8b5cf6);
          --role-content: var(--vscode-charts-blue, #3b82f6);
          --role-control: var(--vscode-charts-green, #10b981);
          --role-decoration: var(--vscode-charts-yellow, #f59e0b);
          --role-placeholder: var(--vscode-disabledForeground, #6b7280);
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
          --component-set-border: rgba(168, 85, 247, 0.35);
          --badge-defined: var(--vscode-testing-runAction, var(--vscode-charts-green, #22c55e));
          --badge-partial: var(--vscode-editorWarning-foreground, var(--vscode-charts-yellow, #eab308));
          --badge-inferred: var(--vscode-editorWarning-foreground, var(--vscode-charts-orange, #f59e0b));
          --badge-unknown: var(--vscode-disabledForeground, #6b7280);
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
        button, input, textarea, select { font: inherit; }
        .shell { height: 100vh; display: grid; grid-template-columns: 260px 1fr 320px; }

        /* Panels */
        .panel { border-right: 1px solid var(--line); background: var(--panel); min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) minmax(0, 2fr); overflow: hidden; }
        .panel:last-child { border-right: 0; border-left: 1px solid var(--line); grid-template-rows: auto 1fr; min-width: 0; }
        .header { padding: 14px 16px; border-bottom: 1px solid var(--line); }
        .section-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin-bottom: 8px; }
        .title { font-size: 16px; font-weight: 700; }
        .sub { color: var(--muted); font-size: 12px; line-height: 1.5; }
        button { border: 1px solid var(--line); background: var(--panel-soft); color: var(--ink); border-radius: 10px; padding: 10px 12px; cursor: pointer; transition: background 0.15s, border-color 0.15s; }
        button:hover { background: rgba(79, 140, 255, 0.08); border-color: rgba(79, 140, 255, 0.25); }
        button.primary { background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); border-color: #1d4ed8; }

        /* Pages list */
        .pages-section { padding: 12px; border-bottom: 1px solid var(--line); overflow-y: auto; min-height: 0; }
        .page-item { padding: 6px 10px; border-radius: 8px; cursor: pointer; font-size: 13px; display: flex; align-items: center; gap: 8px; transition: background 0.12s; }
        .page-item:hover { background: var(--panel-soft); }
        .page-item.active { background: var(--accent-soft); color: var(--accent); }
        .page-icon { width: 8px; height: 8px; border-radius: 50%; border: 2px solid var(--muted); flex-shrink: 0; }
        .page-item.active .page-icon { border-color: var(--accent); background: var(--accent); }

        /* Layers */
        .layers-section { overflow: auto; padding: 8px 4px; min-height: 0; }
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
        .diamond { display: inline-block; width: 10px; height: 10px; margin-right: 6px; position: relative; flex-shrink: 0; }
        .diamond-set::before, .diamond-set::after { content: ""; position: absolute; width: 6px; height: 6px; border: 1.5px solid #a855f7; transform: rotate(45deg); }
        .diamond-set::before { top: 0; left: 0; }
        .diamond-set::after { top: 0; left: 5px; }
        .diamond-single::before { content: ""; position: absolute; width: 7px; height: 7px; border: 1.5px solid #a855f7; transform: rotate(45deg); top: 1px; left: 1px; }

        /* Canvas center */
        .canvas-panel { border-right: 0; border-left: 0; grid-template-rows: auto 1fr; display: grid; }
        .canvas-wrap {
          background: var(--canvas-bg);
          background-image: radial-gradient(circle, var(--canvas-dot) 1px, transparent 1px);
          background-size: 20px 20px;
          padding: 32px;
          overflow: hidden;
          position: relative;
          z-index: 1;
        }
        .component-set-frame {
          border: 2px dashed var(--component-set-border);
          border-radius: 16px;
          padding: 24px;
          display: inline-block;
        }
        .matrix-grid { display: grid; gap: 24px; align-items: start; justify-content: start; }
        .matrix-grid > .variant-cell { max-height: 480px; }
        .col-header, .row-header {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.04em;
          color: #c4b5fd;
          padding: 8px 10px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .row-header { justify-content: flex-end; padding-right: 12px; }
        .variant-cell {
          background: transparent;
          border-radius: 8px;
          cursor: pointer;
          transition: outline 0.15s;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          width: max-content;
          max-width: 100%;
          overflow: hidden;
        }
        .variant-cell:hover { outline: 1px solid rgba(79, 140, 255, 0.3); outline-offset: 2px; }
        .variant-cell.selected { outline: 2px solid var(--select-color); outline-offset: 2px; }
        .variant-artboard {
          background: var(--artboard-bg);
          border: 1px solid var(--artboard-border);
          border-radius: 8px;
          box-shadow: var(--artboard-shadow);
          overflow: hidden;
        }
        .variant-artboard-stage {
          display: flex;
          align-items: flex-start;
          justify-content: center;
          width: max-content;
          max-width: 100%;
        }
        .variant-artboard-body { padding: 0; }
        .variant-cell-empty {
          border: 1px dashed var(--line);
          border-radius: 12px;
          min-height: 80px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--muted);
          font-size: 11px;
          gap: 4px;
        }
        .variant-cell-empty-plus { font-size: 14px; opacity: 0.5; }
        .variant-label {
          text-align: center;
          font-size: 10px;
          color: var(--muted);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          max-width: 320px;
        }
        .variant-label-name { display: flex; align-items: center; gap: 5px; }
        .variant-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; padding: 4px 8px; opacity: 0; transition: opacity 0.15s; }
        .variant-cell:hover .variant-actions { opacity: 1; }
        .variant-cell.selected .variant-actions { opacity: 1; }
        .variant-action-btn { padding: 2px 8px; font-size: 10px; border-radius: 6px; border: 1px solid var(--line); background: var(--panel); color: var(--muted); cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }
        .variant-action-btn:hover { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
        .add-variant-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 120px; border: 2px dashed var(--line); border-radius: var(--radius-md); cursor: pointer; color: var(--muted); transition: all 0.15s; background: transparent; padding: 24px; }
        .add-variant-tile:hover { border-color: var(--accent); color: var(--accent); background: rgba(79, 140, 255, 0.04); }
        .add-variant-tile .plus-icon { font-size: 28px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; }
        .add-variant-tile .add-label { font-size: 12px; font-weight: 600; }
        .variant-badge { display: inline-flex; align-items: center; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
        .variant-badge-state { background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.25); }
        .variant-badge-breakpoint { background: rgba(14, 165, 233, 0.15); color: #7dd3fc; border: 1px solid rgba(14, 165, 233, 0.25); }
        .variant-badge-source { background: rgba(255,255,255, 0.06); color: var(--muted); border: 1px solid var(--line); }
        .variant-badge-render-source { text-transform: lowercase; }
        .variant-badge-render-source-runtime { background: rgba(34, 197, 94, 0.16); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.28); }
        .variant-badge-render-source-hybrid { background: rgba(245, 158, 11, 0.16); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.28); }
        .variant-badge-render-source-source-fallback { background: rgba(239, 68, 68, 0.14); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.24); }
        .variant-group-header { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding: 8px 0 4px; grid-column: 1 / -1; }
        .variant-rename-input { background: var(--panel); border: 1px solid var(--accent); color: var(--ink); border-radius: 6px; padding: 2px 6px; font-size: 12px; font-weight: 600; width: 100%; outline: none; }

        /* Confidence badges */
        .confidence-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 9px; font-weight: 600; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.03em; text-transform: capitalize; }
        .confidence-badge-defined { background: rgba(34, 197, 94, 0.14); color: var(--badge-defined); }
        .confidence-badge-partial { background: rgba(234, 179, 8, 0.14); color: var(--badge-partial); }
        .confidence-badge-inferred { background: rgba(245, 158, 11, 0.14); color: var(--badge-inferred); }
        .confidence-badge-unknown { background: rgba(107, 114, 128, 0.14); color: var(--badge-unknown); }
        .confidence-badge-dot { width: 5px; height: 5px; border-radius: 50%; }
        .confidence-badge-defined .confidence-badge-dot { background: var(--badge-defined); }
        .confidence-badge-partial .confidence-badge-dot { background: var(--badge-partial); }
        .confidence-badge-inferred .confidence-badge-dot { background: var(--badge-inferred); }
        .confidence-badge-unknown .confidence-badge-dot { background: var(--badge-unknown); }

        /* View mode buttons */
        .view-mode-bar { display: flex; gap: 4px; margin-top: 8px; }
        .view-mode-btn { padding: 5px 10px; font-size: 11px; font-weight: 600; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--muted); cursor: pointer; transition: all 0.15s; display: flex; align-items: center; gap: 5px; }
        .view-mode-btn:hover { background: var(--accent-soft); color: var(--accent); border-color: rgba(79, 140, 255, 0.25); }
        .view-mode-btn.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }

        /* Axis pill headers */
        .axis-pill { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; background: rgba(168, 85, 247, 0.10); border: 1px solid rgba(168, 85, 247, 0.22); font-size: 11px; }
        .axis-pill-prop { color: #c4b5fd; font-weight: 600; }
        .axis-pill-eq { color: rgba(196, 181, 253, 0.5); }
        .axis-pill-val { color: #e9d5ff; }
        .corner-label { font-size: 10px; color: #c4b5fd; opacity: 0.8; text-align: center; line-height: 1.4; }

        /* Other variants section */
        .other-variants-section { margin-top: 24px; border-top: 1px dashed var(--component-set-border); padding-top: 16px; }
        .other-variants-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 12px; }
        .other-variants-row { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 24px; }
        .canvas-warning-banner {
          margin-bottom: 16px;
          padding: 12px 14px;
          border-radius: 12px;
          border: 1px solid rgba(245, 158, 11, 0.28);
          background: rgba(245, 158, 11, 0.08);
          color: #fef3c7;
          font-size: 12px;
          line-height: 1.5;
        }
        .canvas-warning-banner strong { display: block; margin-bottom: 6px; }
        .canvas-warning-banner ul { margin: 0; padding-left: 18px; }

        /* Strip view */
        .strip-container { display: flex; gap: 24px; overflow-x: auto; padding-bottom: 8px; align-items: flex-start; }
        .strip-card { flex-shrink: 0; width: max-content; min-width: 200px; }

        /* Detail view */
        .detail-container { display: flex; flex-direction: column; align-items: center; gap: 16px; }
        .detail-nav { display: flex; align-items: center; gap: 16px; }
        .detail-nav-btn { padding: 6px 14px; font-size: 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-soft); color: var(--ink); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .detail-nav-btn:hover { background: var(--accent-soft); border-color: var(--accent); }
        .detail-nav-btn:disabled { opacity: 0.3; cursor: default; }
        .detail-counter { font-size: 12px; color: var(--muted); }
        .detail-variant-frame { max-width: 600px; width: 100%; }

        /* Empty state */
        .empty-state { text-align: center; padding: 48px 24px; color: var(--muted); display: flex; flex-direction: column; align-items: center; gap: 8px; }
        .empty-state-icon { opacity: 0.4; margin-bottom: 4px; }
        .empty-state-title { font-size: 16px; font-weight: 600; color: var(--ink); margin-bottom: 4px; }
        .empty-state-sub { font-size: 13px; line-height: 1.6; max-width: 320px; }
        .empty-state-btn { margin-top: 12px; display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent); font-size: 13px; font-weight: 600; cursor: pointer; transition: background 0.15s; }
        .empty-state-btn:hover { background: var(--accent); color: #fff; }

        /* Inline rename input */
        .inline-rename-input { background: var(--vscode-input-background, #2a2a2a); border: 1px solid var(--select-color); border-radius: 4px; color: var(--ink); font-size: 12px; font-family: inherit; padding: 2px 6px; outline: none; width: 100%; min-width: 80px; }

        /* Property section collapse */
        .prop-section-title[data-section-toggle] { cursor: pointer; user-select: none; }
        .prop-section-title[data-section-toggle]:hover { color: var(--accent); }
        .prop-section-chevron { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin-right: 4px; flex-shrink: 0; transition: transform 0.15s ease; }
        .prop-section-chevron.collapsed { transform: rotate(-90deg); }
        .prop-section-body { /* animatable via display toggle */ }

        /* Contextual help hint */
        .prop-hint { font-size: 10px; color: var(--muted); line-height: 1.4; margin-top: 4px; opacity: 0.8; }

        /* Canvas node rendering */
        .node { position: relative; min-width: 0; transition: outline 0.12s; }
        .frame-node { display: flex; min-width: 40px; min-height: 24px; }
        .frame-vertical { flex-direction: column; }
        .frame-horizontal { flex-direction: row; }
        .frame-wrap { flex-direction: row; flex-wrap: wrap; align-content: flex-start; }
        .frame-grid { display: grid; align-content: flex-start; }
        .node-selected { outline: 2px solid var(--select-color); outline-offset: 2px; cursor: grab; }
        .node-selected:active { cursor: grabbing; }
        .node-inferred { outline: 1px dashed var(--confidence-inferred); outline-offset: -1px; }
        .node-inferred.node-selected { outline: 2px solid var(--select-color); outline-offset: 2px; }
        .node-placeholder-content { background-image: repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(107, 114, 128, 0.06) 4px, rgba(107, 114, 128, 0.06) 8px) !important; }
        .text-node { min-width: 8px; white-space: pre-wrap; }
        .runtime-node { box-sizing: border-box; }
        .runtime-node.frame-node { min-width: 0; min-height: 0; }
        .runtime-node button,
        button.runtime-node,
        .runtime-node input,
        input.runtime-node,
        .runtime-node textarea,
        textarea.runtime-node,
        .runtime-node select,
        select.runtime-node {
          font: inherit;
          color: inherit;
          appearance: none;
          -webkit-appearance: none;
          background-clip: padding-box;
        }
        .runtime-node input,
        .runtime-node textarea,
        .runtime-node select,
        input.runtime-node,
        textarea.runtime-node,
        select.runtime-node {
          width: 100%;
          outline: none;
        }
        .runtime-node textarea,
        textarea.runtime-node { resize: none; }
        .runtime-node table,
        table.runtime-node { border-collapse: separate; border-spacing: 0; width: 100%; }
        .runtime-node img,
        img.runtime-node { display: block; width: 100%; height: 100%; object-fit: cover; }
        .runtime-badge { display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; font-weight: 600; line-height: 1.2; }
        .runtime-alert { display: flex; align-items: center; border-radius: 16px; }
        .runtime-tablist { display: flex; align-items: stretch; gap: 0; border-bottom: 1px solid rgba(148, 163, 184, 0.35); }
        .runtime-tab { position: relative; border-radius: 0 !important; border: none !important; box-shadow: none !important; min-height: 42px; }
        .runtime-tab-active { font-weight: 700; }
        .runtime-tab-active::after {
          content: "";
          position: absolute;
          left: 0;
          right: 0;
          bottom: -1px;
          height: 3px;
          background: currentColor;
          border-radius: 999px;
        }
        .runtime-table { width: 100%; border-collapse: separate; border-spacing: 0; overflow: hidden; }
        .runtime-header-cell,
        .runtime-cell {
          vertical-align: top;
          text-align: left;
        }
        .runtime-header-cell { font-weight: 700; }
        .runtime-form-control { display: block; width: 100%; }
        .runtime-drawer-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .runtime-drawer-header > :first-child:not(.runtime-close-button) { flex: 1 1 auto; min-width: 0; }
        .runtime-close-button {
          width: 32px;
          min-width: 32px;
          height: 32px;
          min-height: 32px;
          padding: 0 !important;
          border-radius: 999px !important;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: transparent;
        }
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

        /* Diagnostics panel */
        .diagnostics-section { margin: 12px 16px 0; padding: 10px 12px; background: rgba(245, 158, 11, 0.06); border: 1px solid rgba(245, 158, 11, 0.18); border-radius: 10px; }
        .source-warning-banner { background: rgba(239, 68, 68, 0.08); border-color: rgba(239, 68, 68, 0.25); color: #fecaca; }
        .source-warning-banner code { color: #ffffff; background: rgba(255,255,255,0.08); padding: 1px 5px; border-radius: 4px; }
        .diagnostics-header { font-size: 11px; font-weight: 700; color: var(--confidence-inferred); margin-bottom: 6px; }
        .diagnostics-list { margin: 0; padding-left: 16px; font-size: 11px; color: var(--muted); line-height: 1.55; }
        .diagnostics-list li { margin-bottom: 3px; }
        .diagnostics-list li:last-child { margin-bottom: 0; }

        /* Properties panel — Cursor IDE style */
        .prop-panel { padding: 0; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; min-width: 0; }
        .breadcrumb { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
        .breadcrumb-sep { margin: 0 3px; opacity: 0.5; }

        /* Section */
        .prop-section { border-top: 1px solid var(--line); padding: 12px 16px; min-width: 0; overflow: hidden; }
        .prop-section:first-child { border-top: none; }
        .prop-section-title { font-size: 13px; font-weight: 700; color: var(--ink); margin-bottom: 10px; display: flex; align-items: center; justify-content: flex-start; gap: 6px; flex-wrap: wrap; min-width: 0; }
        .control-status { margin-left: 6px; display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
        .control-status-degraded { background: rgba(234, 179, 8, 0.16); color: #fbbf24; }
        .control-status-read-only { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; }
        .control-status-remove { background: rgba(239, 68, 68, 0.14); color: #fca5a5; }
        .prop-support-note { margin-top: 8px; font-size: 10px; line-height: 1.45; color: var(--muted); }
        .prop-sublabel { font-size: 11px; color: var(--muted); margin-bottom: 5px; margin-top: 8px; }
        .prop-sublabel:first-child { margin-top: 0; }
        .prop-section-body { min-width: 0; }
        .prop-row { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; min-width: 0; flex-wrap: wrap; }
        .prop-row:last-child { margin-bottom: 0; }
        /* Two-column sublabel row: "Alignment" on left, "Gap" on right */
        .prop-row-split { display: flex; gap: 12px; margin-bottom: 6px; min-width: 0; flex-direction: column; }
        .prop-row-split > div { flex: 1; min-width: 0; }
        .prop-col { flex: 1 1 0; min-width: 0; }
        .prop-row > .prop-field,
        .prop-row > .prop-dropdown,
        .prop-row > .prop-select,
        .prop-row > .prop-col,
        .prop-row > .toggle-btn-group { flex: 1 1 120px; min-width: 0; }
        .prop-row > .icon-btn,
        .prop-row > .prop-link-btn { flex: 0 0 auto; }

        /* Input field — dark rounded box with icon-label + value + unit */
        .prop-field { flex: 1; display: flex; align-items: center; border-radius: 8px; background: var(--vscode-input-background, #2a2a2a); height: 32px; cursor: text; min-width: 0; }
        .prop-field:focus-within { outline: 1px solid var(--select-color); outline-offset: -1px; }
        .prop-field-label { font-size: 11px; color: var(--muted); padding: 0 2px 0 8px; flex-shrink: 0; user-select: none; cursor: default; }
        .prop-field-input { flex: 1; font-size: 12px; color: var(--ink); padding: 0 4px; background: transparent; border: none; outline: none; font-family: inherit; height: 100%; cursor: text; min-width: 0; }
        .prop-field-input:focus { color: var(--ink); }
        .prop-field-input::selection { background: var(--select-bg); }
        .prop-field-unit { font-size: 10px; color: var(--muted); padding-right: 8px; flex-shrink: 0; user-select: none; }
        .prop-field-chevron { font-size: 9px; color: var(--muted); padding-right: 6px; flex-shrink: 0; cursor: pointer; }

        /* Dropdown field — full width, like Cursor's font dropdown */
        .prop-dropdown { display: flex; align-items: center; border-radius: 8px; background: var(--vscode-input-background, #2a2a2a); height: 32px; cursor: pointer; padding: 0 8px; margin-bottom: 6px; }
        .prop-dropdown:hover { background: rgba(255,255,255,0.08); }
        .prop-dropdown-value { flex: 1; font-size: 12px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .prop-dropdown-chevron { font-size: 10px; color: var(--muted); margin-left: 4px; }

        /* Toggle button group — flow direction buttons */
        .toggle-btn-group { display: flex; border-radius: 8px; background: var(--vscode-input-background, #2a2a2a); overflow: hidden; height: 32px; flex: 1; }
        .toggle-btn { flex: 1; display: flex; align-items: center; justify-content: center; border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; padding: 0; transition: background 0.12s, color 0.12s; }
        .toggle-btn:hover { color: var(--ink); background: rgba(255,255,255,0.04); }
        .toggle-btn.active { background: rgba(255,255,255,0.14); color: var(--ink); }

        /* 3x3 alignment grid — Cursor style with larger cells */
        .align-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; background: var(--vscode-input-background, #2a2a2a); border-radius: 8px; padding: 6px; min-width: 0; width: 100%; }
        .align-cell { width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border-radius: 3px; cursor: pointer; font-size: 10px; color: rgba(255,255,255,0.2); justify-self: center; }
        .align-cell:hover { color: rgba(255,255,255,0.5); }
        .align-cell.active { color: var(--select-color); font-size: 14px; }

        /* Checkbox — Cursor style */
        .prop-checkbox { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--ink); cursor: pointer; margin-top: 2px; margin-bottom: 4px; }
        .prop-checkbox-box { width: 16px; height: 16px; border-radius: 4px; border: 1.5px solid var(--muted); background: transparent; display: flex; align-items: center; justify-content: center; flex-shrink: 0; cursor: pointer; }
        .prop-checkbox-box.checked { background: var(--select-color); border-color: var(--select-color); }
        .prop-checkbox-box.checked::after { content: "\\2713"; color: #fff; font-size: 10px; }

        /* Link/unlink button */
        .prop-link-btn { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 6px; border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 13px; flex-shrink: 0; }
        .prop-link-btn:hover { background: rgba(255,255,255,0.06); color: var(--ink); }

        /* Icon button row (flip, mirror, etc.) */
        .icon-btn { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 6px; border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 13px; }
        .icon-btn:hover { background: rgba(255,255,255,0.06); color: var(--ink); }

        /* Color section — Cursor style: dropdown + swatch row + token search */
        .color-row { display: flex; align-items: center; gap: 6px; height: 32px; background: var(--vscode-input-background, #2a2a2a); border-radius: 8px; padding: 0 8px; margin-bottom: 6px; min-width: 0; width: 100%; }
        .color-swatch { width: 18px; height: 18px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.12); flex-shrink: 0; cursor: pointer; }
        .color-hex { flex: 1; font-size: 12px; color: var(--ink); font-family: monospace; background: transparent; border: none; outline: none; cursor: text; min-width: 0; }
        .color-opacity { font-size: 12px; color: var(--ink); width: 36px; text-align: right; background: transparent; border: none; outline: none; cursor: text; }
        .color-opacity-unit { font-size: 10px; color: var(--muted); padding-right: 2px; }
        .color-picker-btn { border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; padding: 0 2px; }
        .color-picker-btn:hover { color: var(--ink); }
        .color-remove-btn { border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 16px; padding: 0 4px; line-height: 1; }
        .color-remove-btn:hover { color: var(--ink); }

        /* Token search dropdown */
        .token-search-wrap { position: relative; margin-bottom: 6px; }
        .token-search-input { width: 100%; height: 28px; border-radius: 6px; background: var(--vscode-input-background, #2a2a2a); border: 1px solid var(--line); color: var(--ink); font-size: 11px; padding: 0 8px; outline: none; }
        .token-search-input:focus { border-color: var(--select-color); }
        .token-search-input::placeholder { color: var(--muted); }
        .token-list { max-height: 160px; overflow-y: auto; border-radius: 6px; background: var(--vscode-input-background, #2a2a2a); border: 1px solid var(--line); }
        .token-item { display: flex; align-items: center; gap: 8px; padding: 5px 8px; cursor: pointer; font-size: 11px; }
        .token-item:hover { background: rgba(255,255,255,0.06); }
        .token-item-swatch { width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.1); flex-shrink: 0; }
        .token-item-name { color: var(--ink); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .token-item-value { color: var(--muted); font-family: monospace; font-size: 10px; flex-shrink: 0; }

        .prop-inline-label { font-size: 11px; color: var(--muted); min-width: 60px; flex-shrink: 0; cursor: default; }
        .confidence-tag { font-size: 9px; font-weight: 600; padding: 1px 5px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.04em; }
        .confidence-tag-inferred { background: var(--vscode-editorWarning-background, var(--accent-soft)); color: var(--confidence-inferred); }
        .confidence-tag-placeholder { background: rgba(107, 114, 128, 0.15); color: #9ca3af; }
        input:not(.prop-field-input):not(.color-hex):not(.color-opacity):not(.token-search-input), textarea, select { width: 100%; background: var(--vscode-input-background, #2a2a2a); color: var(--ink); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; font-size: 12px; }
        textarea { min-height: 88px; resize: vertical; }
        .pill { display: inline-flex; padding: 4px 8px; border-radius: 6px; background: var(--vscode-input-background, #2a2a2a); border: 1px solid var(--line); color: var(--muted); font-size: 12px; }
        .field { display: grid; gap: 6px; }
        .field label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; display: flex; align-items: center; gap: 6px; }
        .variant-prop-tag { display: inline-flex; padding: 4px 8px; border-radius: 6px; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.25); color: #c4b5fd; font-size: 11px; margin: 2px; }
        .variant-fidelity-state {
          position: absolute;
          right: 10px;
          bottom: 10px;
          z-index: 4;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.01em;
          text-transform: none;
          pointer-events: none;
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
        }
        .variant-fidelity-source-fallback { background: rgba(127, 29, 29, 0.82); color: #fecaca; border: 1px solid rgba(248, 113, 113, 0.35); }
        .variant-fidelity-hybrid { background: rgba(120, 53, 15, 0.82); color: #fde68a; border: 1px solid rgba(245, 158, 11, 0.35); }
        .section-add-btn { border: none; background: none; color: var(--muted); cursor: pointer; font-size: 16px; padding: 0 2px; line-height: 1; }
        .section-add-btn:hover { color: var(--ink); }
        .empty-section { font-size: 11px; color: var(--muted); font-style: italic; }

        /* Select dropdown — Cursor style */
        .prop-select { width: 100%; height: 32px; border-radius: 8px; background: var(--vscode-input-background, #2a2a2a); border: none; color: var(--ink); font-size: 12px; padding: 0 8px; cursor: pointer; outline: none; appearance: none; -webkit-appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%23888'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 8px center; margin-bottom: 6px; }
        .prop-select:focus { outline: 1px solid var(--select-color); outline-offset: -1px; }
        .prop-select option { background: var(--vscode-input-background, #2a2a2a); color: var(--ink); }
        /* Inline select inside prop-row */
        .prop-row .prop-select { flex: 1; margin-bottom: 0; min-width: 0; }

        /* Token badge on fields */
        .prop-field.has-token { border: 1px solid rgba(168, 85, 247, 0.3); }
        .prop-field-token-badge { font-size: 9px; color: #a78bfa; padding-right: 6px; flex-shrink: 0; cursor: default; }
        .token-value { color: #c4b5fd; }

        /* Segmented tab control */
        .segmented-tabs { display: inline-flex; border-radius: 8px; border: 1px solid var(--line); overflow: hidden; background: var(--panel); }
        .seg-tab { padding: 6px 16px; font-size: 13px; font-weight: 600; cursor: pointer; border: none; background: transparent; color: var(--muted); transition: all 0.15s; white-space: nowrap; }
        .seg-tab:hover { color: var(--ink); background: var(--panel-soft); }
        .seg-tab.active { background: var(--accent); color: #fff; }
        .toolbar-shell { display: grid; gap: 10px; }
        .toolbar-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .toolbar-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
        .toolbar-group-label { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); font-weight: 700; }
        .toolbar-badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line); background: rgba(255,255,255,0.03); color: var(--ink); font-size: 11px; }
        .toolbar-spacer { flex: 1; }
        .toolbar-btn-sm { padding: 6px 10px; font-size: 12px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; }
        .toolbar-btn-primary { background: var(--vscode-button-background, #2563eb); border-color: var(--vscode-button-border, transparent); color: var(--vscode-button-foreground, #fff); transition: background 0.3s, box-shadow 0.3s; }
        .toolbar-btn-primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground, #1d4ed8); }
        .toolbar-btn-primary:disabled { opacity: 0.55; }
        .toolbar-btn-saved { background: linear-gradient(135deg, #16a34a 0%, #15803d 100%); border-color: #15803d; }
        .toolbar-btn-accent { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
        .toolbar-btn-danger { color: var(--critical); }
        .toolbar-toggle { padding: 6px 10px; font-size: 11px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--muted); cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 6px; }
        .toolbar-toggle.active { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
        .toolbar-menu { position: relative; }
        .toolbar-menu[open] { z-index: 4; }
        .toolbar-menu-trigger { list-style: none; }
        .toolbar-menu-trigger::-webkit-details-marker { display: none; }
        .toolbar-menu-panel { position: absolute; right: 0; top: calc(100% + 8px); min-width: 180px; padding: 6px; display: grid; gap: 4px; border: 1px solid var(--line); background: var(--panel); border-radius: 12px; box-shadow: 0 12px 30px rgba(0,0,0,0.28); }
        .toolbar-menu-item { width: 100%; justify-content: flex-start; text-align: left; background: transparent; border-color: transparent; padding: 8px 10px; display: inline-flex; align-items: center; gap: 8px; }
        .toolbar-menu-item:hover { background: var(--accent-soft); border-color: rgba(79, 140, 255, 0.15); }
        .toolbar-menu-divider { border: none; border-top: 1px solid var(--line); margin: 4px 0; }
        .btn-icon { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; }

        /* Preview backdrop: always in DOM with real dimensions for capture,
           but visually hidden until overlay mode is toggled on */
        .preview-backdrop {
          position: fixed;
          left: -9999px;
          top: 0;
          width: 800px;
          height: 600px;
          visibility: hidden;
          pointer-events: none;
          z-index: -1;
          overflow: hidden;
        }
        .preview-backdrop.overlay-visible {
          position: absolute;
          left: 0;
          top: 0;
          visibility: visible;
          pointer-events: auto;
          z-index: 10;
          width: 100%;
          height: 100%;
        }
        .preview-close-btn {
          display: none;
          position: absolute;
          top: 12px;
          right: 12px;
          z-index: 20;
          width: 36px;
          height: 36px;
          border-radius: 50%;
          border: 1px solid rgba(255,255,255,0.2);
          background: rgba(0,0,0,0.7);
          color: #fff;
          font-size: 20px;
          cursor: pointer;
          line-height: 1;
          padding: 0;
        }
        .preview-close-btn:hover { background: rgba(0,0,0,0.9); }
        .preview-backdrop.overlay-visible .preview-close-btn { display: flex; align-items: center; justify-content: center; }
        .preview-backdrop iframe {
          width: 800px;
          height: 600px;
          border: 0;
          background: white;
        }
        .preview-backdrop.overlay-visible iframe {
          width: 100%;
          height: 100%;
        }
        .preview-toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .preview-url { padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--vscode-input-background, #0b1220); color: var(--ink); font-size: 12px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        /* Context menu */
        #variant-context-menu { animation: contextMenuFadeIn 0.1s ease; }
        @keyframes contextMenuFadeIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }

        /* ── Sync to Code button ── */
        .toolbar-btn-accent { background: var(--vscode-button-secondaryBackground, var(--panel)); color: var(--vscode-button-secondaryForeground, var(--ink)); border-color: var(--vscode-button-secondaryBorder, var(--line)); }
        .toolbar-btn-accent:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, var(--accent-soft)); }
        .toolbar-btn-accent:disabled { opacity: 0.4; cursor: not-allowed; }

        .sync-status-badge { display: inline-block; padding: 2px 8px; border-radius: 8px; font-size: 10px; font-weight: 600; letter-spacing: 0.02em; }
        .sync-status-applied-to-code { background: var(--vscode-testing-iconPassed, var(--accent-soft)); color: var(--vscode-testing-runAction, var(--ink)); }
        .sync-status-partially-applied { background: var(--vscode-editorWarning-background, var(--accent-soft)); color: var(--vscode-editorWarning-foreground, var(--ink)); }
        .sync-status-needs-ai-help { background: var(--vscode-editorInfo-background, var(--accent-soft)); color: var(--vscode-editorInfo-foreground, var(--ink)); }
        .sync-status-needs-manual-review { background: var(--vscode-editorError-background, var(--accent-soft)); color: var(--vscode-errorForeground, var(--ink)); }
        .sync-status-saved-in-variant { background: var(--vscode-badge-background, var(--accent-soft)); color: var(--vscode-badge-foreground, var(--muted)); }

        /* ── Writeback Review Panel ── */
        .writeback-review { padding: 12px; border-top: 1px solid var(--line); }
        .wb-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
        .wb-title { font-size: 12px; font-weight: 700; color: var(--ink); }
        .wb-status { font-size: 10px; font-weight: 600; padding: 2px 8px; border-radius: 8px; }
        .wb-status-applied-to-code { background: var(--vscode-testing-iconPassed, var(--accent-soft)); color: var(--vscode-testing-runAction, var(--ink)); }
        .wb-status-partially-applied { background: var(--vscode-editorWarning-background, var(--accent-soft)); color: var(--vscode-editorWarning-foreground, var(--ink)); }
        .wb-status-needs-ai-help { background: var(--vscode-editorInfo-background, var(--accent-soft)); color: var(--vscode-editorInfo-foreground, var(--ink)); }
        .wb-status-needs-manual-review { background: var(--vscode-editorError-background, var(--accent-soft)); color: var(--vscode-errorForeground, var(--ink)); }
        .wb-status-saved-in-variant { background: var(--vscode-badge-background, var(--accent-soft)); color: var(--vscode-badge-foreground, var(--muted)); }

        .wb-summary { display: flex; gap: 8px; margin-bottom: 10px; }
        .wb-count { font-size: 11px; font-weight: 600; }
        .wb-applied { color: var(--vscode-testing-runAction, var(--accent)); }
        .wb-skipped { color: var(--vscode-editorWarning-foreground, var(--muted)); }

        .wb-changes { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; max-height: 200px; overflow-y: auto; }
        .wb-change { padding: 6px 8px; border-radius: 6px; border: 1px solid var(--line); }
        .wb-change-applied { border-left: 3px solid var(--vscode-testing-runAction, var(--accent)); }
        .wb-change-ai { border-left: 3px solid var(--vscode-editorInfo-foreground, var(--accent)); }
        .wb-change-review { border-left: 3px solid var(--vscode-editorWarning-foreground, var(--muted)); }
        .wb-change-label { font-size: 11px; font-weight: 600; color: var(--ink); }
        .wb-change-detail { font-size: 10px; color: var(--muted); margin-top: 2px; }
        .wb-change-status { font-size: 10px; font-weight: 600; margin-top: 2px; }

        .wb-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
        .wb-btn { padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; border: 1px solid var(--line); background: transparent; color: var(--ink); }
        .wb-btn:hover { background: var(--accent-soft); }
        .wb-btn-primary { background: var(--vscode-button-background, var(--accent)); color: var(--vscode-button-foreground, #fff); border-color: var(--vscode-button-border, transparent); }
        .wb-btn-primary:hover { background: var(--vscode-button-hoverBackground, var(--accent)); }
        .wb-btn-secondary { background: var(--vscode-button-secondaryBackground, var(--panel)); color: var(--vscode-button-secondaryForeground, var(--ink)); border-color: var(--vscode-button-secondaryBorder, var(--line)); }
        .wb-btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
        .wb-btn-ghost:hover { color: var(--ink); }

        .wb-advanced { margin-top: 4px; }
        .wb-advanced summary { font-size: 10px; color: var(--muted); cursor: pointer; padding: 4px 0; }
        .wb-advanced-content { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; }

        /* ── Activity Log ── */
        .activity-log { padding: 12px; border-top: 1px solid var(--line); }
        .activity-log-header { font-size: 12px; font-weight: 700; margin-bottom: 8px; }
        .activity-entry { padding: 6px 0; border-bottom: 1px solid var(--vscode-widget-border, var(--line)); }
        .activity-entry-header { display: flex; gap: 6px; align-items: center; }
        .activity-component { font-size: 11px; font-weight: 600; color: var(--ink); }
        .activity-scenario { font-size: 10px; color: var(--muted); }
        .activity-entry-body { display: flex; justify-content: space-between; align-items: center; margin-top: 2px; }
        .activity-summary { font-size: 10px; color: var(--muted); }
        .activity-status { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 6px; }
        .activity-status-applied-to-code { background: var(--vscode-testing-iconPassed, var(--accent-soft)); color: var(--vscode-testing-runAction, var(--ink)); }
        .activity-status-partially-applied { background: var(--vscode-editorWarning-background, var(--accent-soft)); color: var(--vscode-editorWarning-foreground, var(--ink)); }
        .activity-status-needs-ai-help { background: var(--vscode-editorInfo-background, var(--accent-soft)); color: var(--vscode-editorInfo-foreground, var(--ink)); }
        .activity-status-needs-manual-review { background: var(--vscode-editorError-background, var(--accent-soft)); color: var(--vscode-errorForeground, var(--ink)); }
        .activity-status-saved-in-variant { background: var(--vscode-badge-background, var(--accent-soft)); color: var(--vscode-badge-foreground, var(--muted)); }
  `;
}
