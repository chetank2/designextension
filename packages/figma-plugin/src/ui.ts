import type { ComponentScenarioFile, PropSchemaField } from "scenario-core";
import { copyText, notifyHost, requestLoadSelectionScenario, requestSaveSelectionScenario, requestSelectionContext, subscribeToPluginMessages } from "./bridge.js";
import {
  createInitialState,
  duplicateSelectedScenario,
  getJsonPreview,
  getPromptPreview,
  getSelectedScenario,
  setPreviewTab,
  setScenarioFile,
  setSelectedScenario,
  setSelectionContext,
  type PluginState,
  updateSelectedScenario,
} from "./state.js";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element not found.");
}

let state = createInitialState();

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll("'", "&#39;");
}

function formatMultiline(values: string[]): string {
  return escapeHtml(values.join("\n"));
}

function formatJson(value: unknown): string {
  return escapeHtml(JSON.stringify(value, null, 2));
}

function renderTag(text: string, tone: "default" | "good" | "warn" | "muted"): string {
  return `<span class="tag tag-${tone}">${escapeHtml(text)}</span>`;
}

function renderSelectOptions(values: string[], selectedValue: string): string {
  return values
    .map(
      (value) =>
        `<option value="${escapeAttribute(value)}" ${
          value === selectedValue ? "selected" : ""
        }>${escapeHtml(value)}</option>`,
    )
    .join("");
}

function renderPropControl(
  prefix: "condition" | "prop",
  propName: string,
  field: PropSchemaField,
  currentValue: unknown,
): string {
  const id = `${prefix}-${propName}`;
  const label = `${prefix === "condition" ? "Condition" : "Prop"}: ${propName}`;

  if (field.type === "enum" && field.values) {
    return `
      <label class="field">
        <span class="field-label">${escapeHtml(propName)}</span>
        <select id="${escapeAttribute(id)}" data-prop-name="${escapeAttribute(propName)}" data-prop-type="enum">
          <option value="">Unset</option>
          ${renderSelectOptions(field.values, typeof currentValue === "string" ? currentValue : "")}
        </select>
        <span class="field-hint">${escapeHtml(label)}</span>
      </label>
    `;
  }

  if (field.type === "boolean") {
    return `
      <label class="field">
        <span class="field-label">${escapeHtml(propName)}</span>
        <select id="${escapeAttribute(id)}" data-prop-name="${escapeAttribute(propName)}" data-prop-type="boolean">
          <option value="" ${typeof currentValue !== "boolean" ? "selected" : ""}>Unset</option>
          <option value="true" ${currentValue === true ? "selected" : ""}>true</option>
          <option value="false" ${currentValue === false ? "selected" : ""}>false</option>
        </select>
        <span class="field-hint">${escapeHtml(label)}</span>
      </label>
    `;
  }

  if (field.type === "number") {
    return `
      <label class="field">
        <span class="field-label">${escapeHtml(propName)}</span>
        <input id="${escapeAttribute(id)}" data-prop-name="${escapeAttribute(propName)}" data-prop-type="number" value="${
          typeof currentValue === "number" ? escapeAttribute(String(currentValue)) : ""
        }" placeholder="Unset" />
        <span class="field-hint">${escapeHtml(label)}</span>
      </label>
    `;
  }

  if (field.type === "object" || field.type === "array" || field.type === "unknown") {
    return `
      <label class="field field-span-2">
        <span class="field-label">${escapeHtml(propName)}</span>
        <textarea id="${escapeAttribute(id)}" data-prop-name="${escapeAttribute(propName)}" data-prop-type="${escapeAttribute(field.type)}" rows="4" placeholder="JSON value">${
          currentValue === undefined ? "" : formatJson(currentValue)
        }</textarea>
        <span class="field-hint">${escapeHtml(label)}</span>
      </label>
    `;
  }

  return `
    <label class="field">
      <span class="field-label">${escapeHtml(propName)}</span>
      <input id="${escapeAttribute(id)}" data-prop-name="${escapeAttribute(propName)}" data-prop-type="string" value="${
        typeof currentValue === "string" ? escapeAttribute(currentValue) : ""
      }" placeholder="Unset" />
      <span class="field-hint">${escapeHtml(label)}</span>
    </label>
  `;
}

function renderPropSection(
  prefix: "condition" | "prop",
  source: Record<string, unknown>,
  editableProps: string[],
  propSchema: Record<string, PropSchemaField>,
): string {
  if (editableProps.length === 0) {
    return `<div class="empty-inline">No editable props defined.</div>`;
  }

  return editableProps
    .map((propName) =>
      renderPropControl(prefix, propName, propSchema[propName] ?? { type: "unknown" }, source[propName]),
    )
    .join("");
}

function renderIssues(): string {
  if (!state.scenarioFile) {
    return `<div class="panel-body empty-inline">Load a scenario file to see validation results.</div>`;
  }

  if (state.issues.length === 0) {
    return `<div class="panel-body"><div class="issue issue-good">No validation issues.</div></div>`;
  }

  return `
    <div class="panel-body issue-list">
      ${state.issues
        .map(
          (issue) => `
            <div class="issue issue-${issue.severity}">
              <div class="issue-title">${escapeHtml(issue.severity.toUpperCase())}</div>
              <div class="issue-path">${escapeHtml(issue.path)}</div>
              <div class="issue-message">${escapeHtml(issue.message)}</div>
            </div>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderLoadedView(): string {
  const scenario = getSelectedScenario(state);
  const scenarioFile = state.scenarioFile;

  if (!scenario || !scenarioFile) {
    return `<section class="panel"><div class="panel-body empty">No scenario selected.</div></section>`;
  }

  const jsonPreview = escapeHtml(getJsonPreview(state));
  const promptPreview = escapeHtml(getPromptPreview(state));

  return `
    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">Loaded dataset</div>
        <h1>${escapeHtml(scenarioFile.componentId)}</h1>
        <p>${escapeHtml(state.dataSourceLabel)}</p>
      </div>
      <div class="hero-meta">
        ${renderTag(scenario.status, scenario.status === "approved" ? "good" : "default")}
        ${renderTag(scenario.priority, scenario.priority === "edge" ? "warn" : "default")}
        ${renderTag(
          state.selectionContext.hasScenarioData ? "Selection linked" : "Unsaved to selection",
          state.selectionContext.hasScenarioData ? "good" : "muted",
        )}
      </div>
    </section>

    <section class="source-bar panel">
      <div class="panel-body source-grid">
        <div class="source-stat">
          <span class="stat-label">Component file</span>
          <strong>${escapeHtml(scenarioFile.filePath)}</strong>
        </div>
        <div class="source-stat">
          <span class="stat-label">Figma component id</span>
          <strong>${escapeHtml(scenarioFile.figmaComponentId ?? "Not set")}</strong>
        </div>
        <div class="source-stat">
          <span class="stat-label">Selected layer</span>
          <strong>${escapeHtml(state.selectionContext.nodeName ?? "No layer selected")}</strong>
        </div>
        <div class="source-actions">
          <button class="button button-secondary" id="load-selection-scenario" type="button">Load from selected layer</button>
          <button class="button button-primary" id="save-selection-scenario" type="button">Save to selected layer</button>
        </div>
      </div>
    </section>

    <div class="workspace">
      <aside class="sidebar">
        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Scenarios</div>
              <div class="panel-subtitle">${scenarioFile.scenarios.length} total</div>
            </div>
            <button class="button button-secondary" id="duplicate-scenario" type="button">Duplicate</button>
          </div>
          <div class="scenario-list">
            ${scenarioFile.scenarios
              .map(
                (item) => `
                  <button
                    class="scenario-item ${
                      item.scenarioName === state.selectedScenarioName ? "scenario-item-active" : ""
                    }"
                    type="button"
                    data-scenario-select="${escapeAttribute(item.scenarioName)}"
                  >
                    <div class="scenario-item-name">${escapeHtml(item.scenarioName)}</div>
                    <div class="scenario-item-meta">
                      ${renderTag(item.priority, item.priority === "edge" ? "warn" : "muted")}
                      ${renderTag(item.status, item.status === "approved" ? "good" : "muted")}
                    </div>
                    <div class="scenario-item-desc">${escapeHtml(item.description || "No description")}</div>
                  </button>
                `,
              )
              .join("")}
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Selection status</div>
              <div class="panel-subtitle">${escapeHtml(state.selectionContext.nodeType ?? "No node")}</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="selection-message">${escapeHtml(state.selectionContext.message)}</div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Validation</div>
              <div class="panel-subtitle">${state.issues.length} issue(s)</div>
            </div>
          </div>
          ${renderIssues()}
        </section>
      </aside>

      <section class="editor-stack">
        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Scenario editor</div>
              <div class="panel-subtitle">Editing ${escapeHtml(scenario.scenarioName)}</div>
            </div>
          </div>
          <div class="panel-body editor-sections">
            <section class="editor-section">
              <div class="section-title">Metadata</div>
              <div class="field-grid">
                <label class="field">
                  <span class="field-label">Scenario name</span>
                  <input id="scenario-name" value="${escapeAttribute(scenario.scenarioName)}" />
                </label>
                <label class="field">
                  <span class="field-label">Derived from</span>
                  <input id="derived-from" value="${escapeAttribute(scenario.derivedFrom ?? "")}" placeholder="None" />
                </label>
                <label class="field">
                  <span class="field-label">Priority</span>
                  <select id="priority">
                    ${renderSelectOptions(["critical", "standard", "edge"], scenario.priority)}
                  </select>
                </label>
                <label class="field">
                  <span class="field-label">Status</span>
                  <select id="status">
                    ${renderSelectOptions(["draft", "approved", "deprecated"], scenario.status)}
                  </select>
                </label>
                <label class="field field-span-2">
                  <span class="field-label">Description</span>
                  <textarea id="description" rows="3">${escapeHtml(scenario.description)}</textarea>
                </label>
              </div>
            </section>

            <section class="editor-section">
              <div class="section-title">Conditions</div>
              <div class="field-grid">
                ${renderPropSection(
                  "condition",
                  scenario.conditions,
                  scenarioFile.editableProps,
                  scenarioFile.propSchema,
                )}
              </div>
            </section>

            <section class="editor-section">
              <div class="section-title">Supporting props</div>
              <div class="field-grid">
                ${renderPropSection(
                  "prop",
                  scenario.props,
                  scenarioFile.editableProps,
                  scenarioFile.propSchema,
                )}
              </div>
            </section>

            <section class="editor-section">
              <div class="section-title">Mock data</div>
              <div class="field-grid">
                <label class="field field-span-2">
                  <span class="field-label">Mock data JSON</span>
                  <textarea id="mock-data" rows="8">${formatJson(scenario.mockData)}</textarea>
                </label>
              </div>
            </section>

            <section class="editor-section">
              <div class="section-title">Visual rules</div>
              <div class="field-grid">
                <label class="field field-span-2">
                  <span class="field-label">Visual changes</span>
                  <textarea id="visual-changes" rows="4">${formatMultiline(scenario.visualChanges)}</textarea>
                </label>
                <label class="field field-span-2">
                  <span class="field-label">Preserve behavior</span>
                  <textarea id="preserve-behavior" rows="4">${formatMultiline(scenario.preserveBehavior)}</textarea>
                </label>
                <label class="field field-span-2">
                  <span class="field-label">Conditional logic</span>
                  <textarea id="conditional-logic" rows="4">${formatMultiline(scenario.conditionalLogic)}</textarea>
                </label>
                <label class="field field-span-2">
                  <span class="field-label">Notes</span>
                  <textarea id="notes" rows="3">${formatMultiline(scenario.notes)}</textarea>
                </label>
              </div>
            </section>
          </div>
        </section>
      </section>

      <section class="preview-stack">
        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Outputs</div>
              <div class="panel-subtitle">Generated from current scenario</div>
            </div>
            <div class="tab-strip">
              <button class="tab ${state.previewTab === "json" ? "tab-active" : ""}" id="preview-json-tab" type="button">JSON</button>
              <button class="tab ${state.previewTab === "prompt" ? "tab-active" : ""}" id="preview-prompt-tab" type="button">Prompt</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="preview-actions">
              <button class="button button-secondary" id="copy-json" type="button">Copy JSON</button>
              <button class="button button-secondary" id="copy-prompt" type="button">Copy Prompt</button>
            </div>
            <pre class="preview-block ${
              state.previewTab === "json" ? "" : "is-hidden"
            }" id="preview-json">${jsonPreview}</pre>
            <pre class="preview-block ${
              state.previewTab === "prompt" ? "" : "is-hidden"
            }" id="preview-prompt">${promptPreview}</pre>
          </div>
        </section>
      </section>
    </div>
  `;
}

function renderEmptyView(): string {
  return `
    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">Real data required</div>
        <h1>Load a scenario file</h1>
        <p>Import a real <code>.scenario.json</code> file, paste a scenario JSON blob, or load saved scenario data from the selected Figma layer.</p>
      </div>
      <div class="hero-meta">
        ${renderTag("No placeholder data", "good")}
        ${renderTag("Selection-aware", "default")}
      </div>
    </section>

    <div class="workspace workspace-empty">
      <section class="panel import-panel">
        <div class="panel-header">
          <div>
            <div class="panel-title">Import real data</div>
            <div class="panel-subtitle">Use actual scenario JSON instead of bundled examples.</div>
          </div>
        </div>
        <div class="panel-body import-body">
          <div class="action-row">
            <button class="button button-primary" id="import-json-button" type="button">Import scenario JSON file</button>
            <button class="button button-secondary" id="load-selection-scenario" type="button">Load from selected layer</button>
          </div>
          <input id="json-file-input" type="file" accept=".json,.scenario.json" class="is-hidden" />
          <label class="field field-span-2">
            <span class="field-label">Paste scenario JSON</span>
            <textarea id="import-json-textarea" rows="16" placeholder='Paste a ComponentScenarioFile JSON blob here'></textarea>
          </label>
          <div class="action-row">
            <button class="button button-primary" id="load-pasted-json" type="button">Load pasted JSON</button>
            <button class="button button-secondary" id="refresh-selection-context" type="button">Refresh selection status</button>
          </div>
        </div>
      </section>

      <aside class="sidebar">
        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">Selected layer</div>
              <div class="panel-subtitle">${escapeHtml(state.selectionContext.nodeType ?? "No node")}</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="selection-message">${escapeHtml(state.selectionContext.message)}</div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">What counts as real data</div>
            </div>
          </div>
          <div class="panel-body checklist">
            <div>Import a real sidecar JSON from your repo.</div>
            <div>Or load JSON previously saved on the selected Figma layer.</div>
            <div>After editing, save it back to the selected layer to keep the file linked to the design node.</div>
          </div>
        </section>
      </aside>
    </div>
  `;
}

function render(): void {
  root.innerHTML = `
    <style>
      :root {
        color-scheme: dark;
        --bg: #10141c;
        --bg-soft: #171d28;
        --panel: #f4f6fb;
        --panel-border: #d8dfeb;
        --ink: #111827;
        --ink-soft: #4b5563;
        --line: #d6deea;
        --brand: #2563eb;
        --brand-deep: #173f9a;
        --good: #0f766e;
        --warn: #b45309;
        --muted: #64748b;
        --radius: 18px;
        --shadow: 0 20px 40px rgba(15, 23, 42, 0.14);
      }

      * { box-sizing: border-box; }
      body { margin: 0; background: linear-gradient(180deg, #eef2ff 0%, #e7edf7 100%); font-family: Inter, system-ui, sans-serif; color: var(--ink); }
      button, input, textarea, select { font: inherit; }
      button { cursor: pointer; }
      code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

      .app-shell { padding: 24px; display: grid; gap: 20px; min-height: 100vh; }
      .hero { background: radial-gradient(circle at top left, #0f3d91 0%, #0a1733 58%, #081121 100%); color: #f8fbff; border-radius: 24px; padding: 24px 28px; display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; box-shadow: var(--shadow); }
      .hero h1 { margin: 6px 0 8px; font-size: 34px; line-height: 1.05; }
      .hero p { margin: 0; color: rgba(248, 251, 255, 0.82); max-width: 760px; line-height: 1.5; }
      .eyebrow { text-transform: uppercase; letter-spacing: 0.14em; font-size: 11px; color: rgba(248, 251, 255, 0.64); }
      .hero-meta { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }

      .workspace { display: grid; grid-template-columns: 320px minmax(520px, 1.2fr) minmax(360px, 0.9fr); gap: 18px; align-items: start; }
      .workspace-empty { grid-template-columns: minmax(640px, 1fr) 320px; }
      .sidebar, .editor-stack, .preview-stack { display: grid; gap: 18px; }
      .panel { background: rgba(255, 255, 255, 0.9); border: 1px solid rgba(214, 222, 234, 0.9); border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
      .panel-header { padding: 18px 20px 0; display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
      .panel-title { font-size: 20px; font-weight: 700; color: #0f172a; }
      .panel-subtitle { margin-top: 4px; color: var(--ink-soft); font-size: 13px; }
      .panel-body { padding: 18px 20px 20px; }
      .source-bar .panel-body { padding-top: 20px; }
      .source-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; align-items: end; }
      .source-stat { display: grid; gap: 6px; }
      .stat-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
      .source-actions { display: flex; gap: 10px; justify-content: flex-end; align-items: center; }

      .tag { display: inline-flex; align-items: center; padding: 7px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.02em; }
      .tag-default { background: rgba(37, 99, 235, 0.16); color: #dbeafe; border: 1px solid rgba(147, 197, 253, 0.35); }
      .tag-good { background: rgba(16, 185, 129, 0.18); color: #d1fae5; border: 1px solid rgba(52, 211, 153, 0.35); }
      .tag-warn { background: rgba(245, 158, 11, 0.18); color: #fef3c7; border: 1px solid rgba(251, 191, 36, 0.35); }
      .tag-muted { background: #e5e7eb; color: #334155; border: 1px solid #cbd5e1; }

      .button { border: none; border-radius: 12px; padding: 11px 14px; font-weight: 700; transition: transform 120ms ease, opacity 120ms ease, background 120ms ease; }
      .button:hover { transform: translateY(-1px); }
      .button-primary { background: linear-gradient(135deg, var(--brand) 0%, var(--brand-deep) 100%); color: white; }
      .button-secondary { background: #e9eef8; color: #0f172a; border: 1px solid #d5deee; }

      .scenario-list { padding: 14px 14px 18px; display: grid; gap: 10px; }
      .scenario-item { width: 100%; border: 1px solid #d7dfed; border-radius: 16px; padding: 14px; background: #fff; text-align: left; display: grid; gap: 10px; }
      .scenario-item-active { border-color: #2563eb; box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.35); background: linear-gradient(180deg, #ffffff 0%, #eef4ff 100%); }
      .scenario-item-name { font-size: 16px; font-weight: 700; }
      .scenario-item-meta { display: flex; gap: 8px; flex-wrap: wrap; }
      .scenario-item-desc { color: var(--ink-soft); font-size: 13px; line-height: 1.45; }

      .editor-sections { display: grid; gap: 18px; }
      .editor-section { display: grid; gap: 12px; padding-bottom: 18px; border-bottom: 1px solid #e5ebf5; }
      .editor-section:last-child { padding-bottom: 0; border-bottom: 0; }
      .section-title { font-size: 15px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
      .field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
      .field { display: grid; gap: 8px; align-content: start; }
      .field-span-2 { grid-column: 1 / -1; }
      .field-label { font-size: 13px; font-weight: 700; color: #0f172a; }
      .field-hint { font-size: 12px; color: var(--muted); }
      input, textarea, select {
        width: 100%;
        border: 1px solid #cdd7e6;
        border-radius: 12px;
        padding: 11px 12px;
        background: #fbfcfe;
        color: #0f172a;
      }
      textarea { min-height: 44px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1.45; }
      input:focus, textarea:focus, select:focus { outline: 2px solid rgba(37, 99, 235, 0.18); border-color: #2563eb; }

      .tab-strip { display: flex; gap: 8px; background: #ecf1f9; border-radius: 12px; padding: 4px; }
      .tab { border: none; background: transparent; padding: 9px 12px; border-radius: 10px; color: var(--ink-soft); font-weight: 700; }
      .tab-active { background: white; color: #0f172a; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08); }
      .preview-actions { display: flex; gap: 10px; margin-bottom: 12px; }
      .preview-block { background: #0f172a; color: #dbeafe; border-radius: 14px; padding: 16px; white-space: pre-wrap; min-height: 540px; overflow: auto; margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1.5; }
      .is-hidden { display: none !important; }

      .issue-list { display: grid; gap: 10px; }
      .issue { border-radius: 14px; padding: 12px; border: 1px solid #dbe4f1; background: #fff; }
      .issue-error { border-color: #fecaca; background: #fff7f7; }
      .issue-warning { border-color: #fde68a; background: #fffbeb; }
      .issue-good { border-color: #bbf7d0; background: #f0fdf4; }
      .issue-title { font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
      .issue-path { margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); }
      .issue-message { margin-top: 6px; font-size: 13px; line-height: 1.45; }

      .selection-message, .checklist { color: var(--ink-soft); line-height: 1.55; display: grid; gap: 10px; }
      .empty, .empty-inline { color: var(--ink-soft); }
      .import-body { display: grid; gap: 16px; }
      .action-row { display: flex; gap: 12px; flex-wrap: wrap; }

      @media (max-width: 1440px) {
        .workspace { grid-template-columns: 290px minmax(0, 1fr); }
        .preview-stack { grid-column: 2; }
      }

      @media (max-width: 1100px) {
        .workspace, .workspace-empty { grid-template-columns: 1fr; }
        .source-grid { grid-template-columns: 1fr 1fr; }
      }
    </style>

    <div class="app-shell">
      ${state.scenarioFile ? renderLoadedView() : renderEmptyView()}
    </div>
  `;

  attachHandlers();
}

function parseJson(raw: string): unknown {
  return JSON.parse(raw);
}

function parseStringList(id: string): string[] {
  const value = (document.getElementById(id) as HTMLTextAreaElement | null)?.value ?? "";
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function readDynamicPropValue(prefix: "condition" | "prop", propName: string, field: PropSchemaField): unknown {
  const element = document.getElementById(`${prefix}-${propName}`) as
    | HTMLInputElement
    | HTMLSelectElement
    | HTMLTextAreaElement
    | null;

  if (!element) {
    return undefined;
  }

  const raw = element.value.trim();

  if (raw === "") {
    return undefined;
  }

  if (field.type === "boolean") {
    return raw === "true";
  }

  if (field.type === "number") {
    return Number(raw);
  }

  if (field.type === "object" || field.type === "array" || field.type === "unknown") {
    return parseJson(raw);
  }

  return raw;
}

function readDynamicPropSection(prefix: "condition" | "prop"): Record<string, unknown> {
  const scenarioFile = state.scenarioFile;
  if (!scenarioFile) {
    return {};
  }

  const next: Record<string, unknown> = {};

  for (const propName of scenarioFile.editableProps) {
    const field = scenarioFile.propSchema[propName] ?? { type: "unknown" };
    const value = readDynamicPropValue(prefix, propName, field);
    if (value !== undefined) {
      next[propName] = value;
    }
  }

  return next;
}

function loadScenarioFileFromJson(raw: string, sourceLabel: string): void {
  const parsed = parseJson(raw) as ComponentScenarioFile;
  state = setScenarioFile(state, parsed, sourceLabel);
  render();
}

function updateFromForm(): void {
  if (!state.scenarioFile) {
    return;
  }

  state = updateSelectedScenario(state, {
    scenarioName: (document.getElementById("scenario-name") as HTMLInputElement).value.trim(),
    derivedFrom:
      (document.getElementById("derived-from") as HTMLInputElement).value.trim() || null,
    priority: (document.getElementById("priority") as HTMLSelectElement).value as
      | "critical"
      | "standard"
      | "edge",
    status: (document.getElementById("status") as HTMLSelectElement).value as
      | "draft"
      | "approved"
      | "deprecated",
    description: (document.getElementById("description") as HTMLTextAreaElement).value,
    conditions: readDynamicPropSection("condition"),
    props: readDynamicPropSection("prop"),
    mockData: parseJson(
      (document.getElementById("mock-data") as HTMLTextAreaElement).value || "{}",
    ) as Record<string, unknown>,
    visualChanges: parseStringList("visual-changes"),
    preserveBehavior: parseStringList("preserve-behavior"),
    conditionalLogic: parseStringList("conditional-logic"),
    notes: parseStringList("notes"),
  });
  render();
}

function attachCommonHandlers(): void {
  document.getElementById("load-selection-scenario")?.addEventListener("click", () => {
    requestLoadSelectionScenario();
  });

  document.getElementById("refresh-selection-context")?.addEventListener("click", () => {
    requestSelectionContext();
  });
}

function attachHandlers(): void {
  attachCommonHandlers();

  if (!state.scenarioFile) {
    document.getElementById("import-json-button")?.addEventListener("click", () => {
      (document.getElementById("json-file-input") as HTMLInputElement | null)?.click();
    });

    document.getElementById("json-file-input")?.addEventListener("change", async (event) => {
      const file = (event.currentTarget as HTMLInputElement).files?.[0];
      if (!file) {
        return;
      }

      try {
        loadScenarioFileFromJson(await file.text(), `Imported from file "${file.name}"`);
      } catch (error) {
        notifyHost(error instanceof Error ? error.message : "Failed to import scenario file");
      }
    });

    document.getElementById("load-pasted-json")?.addEventListener("click", () => {
      try {
        const raw = (document.getElementById("import-json-textarea") as HTMLTextAreaElement).value;
        loadScenarioFileFromJson(raw, "Loaded from pasted JSON");
      } catch (error) {
        notifyHost(error instanceof Error ? error.message : "Invalid pasted JSON");
      }
    });

    return;
  }

  document.getElementById("duplicate-scenario")?.addEventListener("click", () => {
    const baseName = state.selectedScenarioName ?? "Scenario";
    let nextName = `${baseName} Copy`;
    let counter = 2;
    while (state.scenarioFile?.scenarios.some((item) => item.scenarioName === nextName)) {
      nextName = `${baseName} Copy ${counter}`;
      counter += 1;
    }
    state = duplicateSelectedScenario(state, nextName);
    render();
  });

  document.querySelectorAll("[data-scenario-select]").forEach((button) => {
    button.addEventListener("click", (event) => {
      const scenarioName = (event.currentTarget as HTMLElement).getAttribute("data-scenario-select");
      if (!scenarioName) {
        return;
      }
      state = setSelectedScenario(state, scenarioName);
      render();
    });
  });

  [
    "scenario-name",
    "derived-from",
    "priority",
    "status",
    "description",
    "mock-data",
    "visual-changes",
    "preserve-behavior",
    "conditional-logic",
    "notes",
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => {
      try {
        updateFromForm();
      } catch (error) {
        notifyHost(error instanceof Error ? error.message : "Invalid form update");
      }
    });
  });

  for (const propName of state.scenarioFile.editableProps) {
    document.getElementById(`condition-${propName}`)?.addEventListener("change", () => {
      try {
        updateFromForm();
      } catch (error) {
        notifyHost(error instanceof Error ? error.message : "Invalid condition update");
      }
    });

    document.getElementById(`prop-${propName}`)?.addEventListener("change", () => {
      try {
        updateFromForm();
      } catch (error) {
        notifyHost(error instanceof Error ? error.message : "Invalid prop update");
      }
    });
  }

  document.getElementById("save-selection-scenario")?.addEventListener("click", () => {
    if (state.scenarioFile) {
      requestSaveSelectionScenario(state.scenarioFile);
    }
  });

  document.getElementById("preview-json-tab")?.addEventListener("click", () => {
    state = setPreviewTab(state, "json");
    render();
  });

  document.getElementById("preview-prompt-tab")?.addEventListener("click", () => {
    state = setPreviewTab(state, "prompt");
    render();
  });

  document.getElementById("copy-json")?.addEventListener("click", async () => {
    await copyText(getJsonPreview(state));
    notifyHost("Copied JSON spec");
  });

  document.getElementById("copy-prompt")?.addEventListener("click", async () => {
    await copyText(getPromptPreview(state));
    notifyHost("Copied AI prompt");
  });
}

subscribeToPluginMessages((message) => {
  if (message.type === "selection-context") {
    state = setSelectionContext(state, message.context);
    render();
    return;
  }

  if (message.type === "selection-scenario-loaded") {
    state = setScenarioFile(state, message.scenarioFile, message.sourceLabel);
    render();
    return;
  }

  if (message.type === "selection-scenario-saved") {
    state = setSelectionContext(state, message.context);
    state = {
      ...state,
      dataSourceLabel: message.sourceLabel,
    };
    render();
    notifyHost(message.sourceLabel);
    return;
  }

  if (message.type === "plugin-error") {
    notifyHost(message.message);
  }
});

requestSelectionContext();
render();
