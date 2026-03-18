import type { CapturedPropsReview } from "./capture-review.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatValue(value: unknown): string {
  if (value === undefined) return "<em>—</em>";
  try {
    return escapeHtml(JSON.stringify(value, null, 2));
  } catch {
    return escapeHtml(String(value));
  }
}

function actionBadge(action: string): string {
  const colors: Record<string, string> = {
    add: "#388e3c",
    update: "#f57c00",
    keep: "#616161",
  };
  const color = colors[action] ?? "#616161";
  return `<span style="background:${color};color:#fff;padding:2px 8px;border-radius:4px;font-size:12px;">${escapeHtml(action)}</span>`;
}

export function buildCaptureReviewHtml(review: CapturedPropsReview): string {
  const rows = review.diff
    .map(
      (entry) => `
      <tr>
        <td><code>${escapeHtml(entry.propName)}</code></td>
        <td><pre style="margin:0;white-space:pre-wrap;">${formatValue(entry.existingValue)}</pre></td>
        <td><pre style="margin:0;white-space:pre-wrap;">${formatValue(entry.capturedValue)}</pre></td>
        <td style="text-align:center;">
          ${actionBadge(entry.action)}
          <label style="display:block;margin-top:4px;">
            <input type="checkbox" data-prop="${escapeHtml(entry.propName)}"
              ${entry.action !== "keep" ? "checked" : ""} />
            apply
          </label>
        </td>
      </tr>`,
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Capture Review — ${escapeHtml(review.componentId)}</title>
<style>
  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif);
    color: var(--vscode-foreground, #ccc);
    background: var(--vscode-editor-background, #1e1e1e);
    margin: 0;
    padding: 16px;
  }
  h2 { margin-top: 0; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 12px;
  }
  th, td {
    border: 1px solid var(--vscode-panel-border, #444);
    padding: 8px 10px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: var(--vscode-editor-inactiveSelectionBackground, #2a2a2a);
  }
  pre {
    font-family: var(--vscode-editor-font-family, 'Menlo', 'Consolas', monospace);
    font-size: 13px;
  }
  button.apply-btn {
    margin-top: 16px;
    padding: 8px 20px;
    font-size: 14px;
    cursor: pointer;
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #fff);
    border: none;
    border-radius: 4px;
  }
  button.apply-btn:hover {
    background: var(--vscode-button-hoverBackground, #1177bb);
  }
</style>
</head>
<body>
  <h2>Capture Review: ${escapeHtml(review.componentId)} / ${escapeHtml(review.scenarioName)}</h2>
  <p>Review the captured runtime props below. Toggle checkboxes to select which changes to apply.</p>
  <table>
    <thead>
      <tr>
        <th>Prop Name</th>
        <th>Current Value</th>
        <th>Captured Value</th>
        <th>Action</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <button class="apply-btn" id="applyBtn">Apply Selected</button>

  <script>
    (function() {
      const vscode = acquireVsCodeApi();

      document.getElementById("applyBtn").addEventListener("click", function() {
        const checkboxes = document.querySelectorAll("input[type=checkbox][data-prop]");
        const selected = [];
        checkboxes.forEach(function(cb) {
          if (cb.checked) {
            selected.push(cb.getAttribute("data-prop"));
          }
        });
        vscode.postMessage({ type: "apply-selected", props: selected });
      });
    })();
  </script>
</body>
</html>`;
}
