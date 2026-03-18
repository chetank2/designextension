import type { RepoHealthReport } from "./diagnostics.js";

function statusBadge(
  status: "ok" | "warn" | "error",
  label: string,
): string {
  const colors: Record<string, { bg: string; fg: string }> = {
    ok: { bg: "#1a7f37", fg: "#ffffff" },
    warn: { bg: "#d29922", fg: "#1c2128" },
    error: { bg: "#cf222e", fg: "#ffffff" },
  };
  const c = colors[status] ?? colors.error!;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:${c.bg};color:${c.fg};font-size:12px;font-weight:600;">${label}</span>`;
}

function card(
  title: string,
  badge: string,
  content: string,
): string {
  return `
    <div style="background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border);border-radius:8px;padding:16px;margin-bottom:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <h3 style="margin:0;font-size:14px;color:var(--vscode-foreground);">${title}</h3>
        ${badge}
      </div>
      <div style="font-size:13px;color:var(--vscode-descriptionForeground);line-height:1.5;">
        ${content}
      </div>
    </div>`;
}

export function buildDiagnosticsHtml(
  report: RepoHealthReport,
): string {
  const overallBadge =
    report.overallHealth === "ready"
      ? statusBadge("ok", "Ready")
      : report.overallHealth === "needs-config"
        ? statusBadge("warn", "Needs Config")
        : statusBadge("error", "Blocked");

  // Runtime card
  const runtimeBadge = report.runtime.available
    ? statusBadge("ok", report.runtime.detected ?? "unknown")
    : statusBadge("error", "Not detected");

  const runtimeContent = report.runtime.available
    ? `Build tool <strong>${report.runtime.detected}</strong> detected and available.`
    : "No supported build tool detected. Scenario Tools needs Vite, Next.js, CRA, or Webpack.";

  // CSS card
  const cssBadge = report.css.framework
    ? statusBadge("ok", report.css.framework)
    : report.css.entries.length > 0
      ? statusBadge("ok", "CSS files found")
      : statusBadge("warn", "No CSS detected");

  const cssLines: string[] = [];
  if (report.css.framework) {
    cssLines.push(`Framework: <strong>${report.css.framework}</strong>`);
  }
  if (report.css.entries.length > 0) {
    cssLines.push(
      `Entries: ${report.css.entries.map((e) => `<code>${e}</code>`).join(", ")}`,
    );
  } else {
    cssLines.push("No CSS entry files detected.");
  }
  const cssContent = cssLines.join("<br>");

  // Components card
  const totalComps = report.components.total;
  const compBadge =
    totalComps > 0
      ? statusBadge("ok", `${totalComps} components`)
      : statusBadge("warn", "No components");

  const sidecarPct =
    totalComps > 0
      ? Math.round((report.components.withSidecars / totalComps) * 100)
      : 0;

  const compContent = `
    <table style="width:100%;border-collapse:collapse;">
      <tr><td>Total</td><td style="text-align:right;font-weight:600;">${report.components.total}</td></tr>
      <tr><td>Visual</td><td style="text-align:right;font-weight:600;">${report.components.visual}</td></tr>
      <tr><td>Providers</td><td style="text-align:right;font-weight:600;">${report.components.providers}</td></tr>
      <tr><td>Wrappers</td><td style="text-align:right;font-weight:600;">${report.components.wrappers}</td></tr>
      <tr><td>With Sidecars</td><td style="text-align:right;font-weight:600;">${report.components.withSidecars} (${sidecarPct}%)</td></tr>
      <tr><td>Blocked</td><td style="text-align:right;font-weight:600;">${report.components.blocked}</td></tr>
    </table>`;

  // Storybook card
  const storybookBadge = report.storybook.detected
    ? statusBadge("ok", `${report.storybook.storyCount} stories`)
    : statusBadge("warn", "Not detected");

  const storybookContent = report.storybook.detected
    ? `Storybook detected with <strong>${report.storybook.storyCount}</strong> story file(s).`
    : "No Storybook configuration found.";

  // Preview config card
  const previewBadge = report.preview.configExists
    ? report.preview.configValid
      ? statusBadge("ok", "Valid")
      : statusBadge("warn", "Has issues")
    : statusBadge("error", "Missing");

  let previewContent: string;
  if (!report.preview.configExists) {
    previewContent =
      'No preview config found. Click <strong>Run Setup</strong> to create one.';
  } else if (report.preview.configValid) {
    previewContent = "Preview configuration is valid.";
  } else {
    previewContent =
      "Issues found:<br>" +
      report.preview.issues.map((i) => `<code>${i}</code>`).join("<br>");
  }

  const setupButton =
    report.overallHealth !== "ready"
      ? `<button id="run-setup" style="
          margin-top:16px;padding:8px 20px;
          background:var(--vscode-button-background);
          color:var(--vscode-button-foreground);
          border:none;border-radius:4px;cursor:pointer;
          font-size:13px;font-weight:600;
        ">Run Setup Wizard</button>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Repo Health</title>
  <style>
    body {
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
      padding: 20px;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
    }
    h2 { margin: 0 0 16px 0; font-size: 18px; }
    table td { padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
  </style>
</head>
<body>
  <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
    <h2>Repo Health Dashboard</h2>
    ${overallBadge}
  </div>

  ${card("Runtime", runtimeBadge, runtimeContent)}
  ${card("CSS", cssBadge, cssContent)}
  ${card("Components", compBadge, compContent)}
  ${card("Storybook", storybookBadge, storybookContent)}
  ${card("Preview Config", previewBadge, previewContent)}

  ${setupButton}

  <script>
    const vscode = acquireVsCodeApi();
    const btn = document.getElementById("run-setup");
    if (btn) {
      btn.addEventListener("click", () => {
        vscode.postMessage({ type: "run-setup" });
      });
    }
  </script>
</body>
</html>`;
}
