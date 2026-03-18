import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ComponentScenarioFile, PropSchemaField } from "scenario-core";
import { captureBridgeScriptTag, writeCaptureBridge } from "./capture-bridge.js";
import { loadJsonFile } from "./scanner.js";
import { inferPropValueFromSource } from "./mock-inference.js";

const HARNESS_HTML_FILE = "scenario-preview.html";
const HARNESS_DIR = path.join(".scenario", "live-preview");
const PREVIEW_APP_FILE = path.join(HARNESS_DIR, "preview-app.tsx");
const PREVIEW_CONFIG_FILE = path.join(HARNESS_DIR, "preview-config.tsx");
const PREVIEW_DATA_FILE = path.join(HARNESS_DIR, "preview-data.tsx");
export const PREVIEW_GENERATOR_VERSION = (() => {
  try {
    const packageJsonPath = path.resolve(__dirname, "..", "package.json");
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version?: string };
    return packageJson.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface DiagnosticEntry {
  prop: string;
  category: string;
  status: "provided" | "inferred" | "stubbed" | "missing";
  detail: string;
}

function diagnosticStatusIcon(status: string): string {
  switch (status) {
    case "provided": return "&#x2705;"; // check mark
    case "inferred": return "&#x1F7E1;"; // yellow circle
    case "stubbed": return "&#x1F7E0;"; // orange circle
    case "missing": return "&#x274C;"; // red cross
    default: return "&#x2753;"; // question mark
  }
}

function buildDiagnosticsTable(diagnostics: DiagnosticEntry[]): string {
  if (diagnostics.length === 0) return "";

  const rows = diagnostics.map((diag) => `
    <tr>
      <td>${diagnosticStatusIcon(diag.status)}</td>
      <td><strong>${escapeHtml(diag.prop)}</strong></td>
      <td><span class="badge badge-${escapeHtml(diag.category)}">${escapeHtml(diag.category)}</span></td>
      <td><span class="badge badge-${escapeHtml(diag.status)}">${escapeHtml(diag.status)}</span></td>
      <td>${escapeHtml(diag.detail)}</td>
    </tr>
  `).join("");

  return `
    <h2 style="margin-top:24px; font-size:20px;">Per-Prop Diagnostics</h2>
    <table class="diag-table">
      <thead>
        <tr>
          <th></th>
          <th>Prop</th>
          <th>Category</th>
          <th>Status</th>
          <th>Detail</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

export function buildPreviewDiagnosticsHtml(input: {
  componentId: string;
  scenarioName: string;
  reasons: string[];
  sidecarPath: string;
  diagnostics?: DiagnosticEntry[];
}): string {
  const nonce = String(Date.now());
  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Preview Diagnostics</title>
      <style>
        :root {
          color-scheme: dark;
          --bg: #081221;
          --panel: #0f1d36;
          --line: #243757;
          --ink: #e8f0fb;
          --muted: #91a5c5;
          --warn: #fde68a;
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: radial-gradient(circle at top left, #14305d 0%, var(--bg) 64%); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
        .shell { min-height: 100vh; padding: 28px; display: grid; place-items: center; }
        .card {
          width: min(860px, 100%);
          padding: 28px;
          border-radius: 24px;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(15, 29, 54, 0.92);
          box-shadow: 0 24px 60px rgba(0,0,0,0.28);
        }
        .eyebrow {
          display: inline-flex;
          padding: 6px 10px;
          border-radius: 999px;
          background: rgba(245,158,11,0.12);
          border: 1px solid rgba(245,158,11,0.24);
          color: var(--warn);
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.08em;
        }
        h1 { margin: 16px 0 8px; font-size: 34px; }
        p { margin: 0 0 14px; color: var(--muted); line-height: 1.6; }
        ul { margin: 18px 0; padding-left: 20px; color: var(--ink); }
        li { margin: 10px 0; line-height: 1.6; }
        code {
          display: block;
          margin-top: 16px;
          padding: 14px 16px;
          border-radius: 14px;
          border: 1px solid var(--line);
          background: rgba(8,18,33,0.72);
          color: #c7d8f4;
          word-break: break-word;
        }
        .diag-table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
        .diag-table th { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); color: var(--muted); font-weight: 600; }
        .diag-table td { padding: 8px 10px; border-bottom: 1px solid rgba(36, 55, 87, 0.5); }
        .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
        .badge-provided { background: rgba(34,197,94,0.15); color: #4ade80; }
        .badge-inferred { background: rgba(250,204,21,0.15); color: #facc15; }
        .badge-stubbed { background: rgba(251,146,60,0.15); color: #fb923c; }
        .badge-missing { background: rgba(239,68,68,0.15); color: #f87171; }
        .badge-discriminant { background: rgba(168,85,247,0.12); color: #c084fc; }
        .badge-callback { background: rgba(59,130,246,0.12); color: #93c5fd; }
        .badge-object { background: rgba(20,184,166,0.12); color: #5eead4; }
        .badge-collection { background: rgba(244,114,182,0.12); color: #f9a8d4; }
        .badge-scalar { background: rgba(148,163,184,0.12); color: #94a3b8; }
        .badge-enum-like { background: rgba(168,85,247,0.12); color: #c084fc; }
        .badge-unknown { background: rgba(148,163,184,0.12); color: #94a3b8; }
      </style>
    </head>
    <body>
      <div class="shell">
        <div class="card">
          <div class="eyebrow">Preview Blocked</div>
          <h1>${escapeHtml(input.componentId)} / ${escapeHtml(input.scenarioName)}</h1>
          <p>The extension did not open the isolated runtime preview because the scenario does not contain enough concrete data to mount this component safely.</p>
          <p>Preview shell version: ${escapeHtml(PREVIEW_GENERATOR_VERSION)}</p>
          <ul>
            ${input.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}
          </ul>
          ${buildDiagnosticsTable(input.diagnostics ?? [])}
          <p>Add explicit values for the missing required props in the sidecar, then rerun the preview.</p>
          <code>${escapeHtml(input.sidecarPath)}</code>
        </div>
      </div>
    </body>
  </html>`;
}

function toPosixPath(value: string): string {
  return value.split(path.sep).join(path.posix.sep);
}

function safeScenarioValue(propName: string, field: PropSchemaField | undefined): string {
  if (field?.type === "boolean") {
    return "false";
  }
  if (field?.type === "number") {
    return "0";
  }
  if (field?.type === "string") {
    return JSON.stringify(propName);
  }
  if (field?.type === "enum" && field.values?.[0]) {
    return JSON.stringify(field.values[0]);
  }
  if (field?.type === "array") {
    return "[]";
  }
  return `createUniversalStub(${JSON.stringify(propName)})`;
}

function looksLikeIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value);
}

function toExpression(value: unknown, keyPath = ""): string {
  if (value instanceof Date) {
    return `new Date(${JSON.stringify(value.toISOString())})`;
  }
  if (
    typeof value === "string" &&
    looksLikeIsoDate(value) &&
    /(date|start|end)$/i.test(keyPath)
  ) {
    return `new Date(${JSON.stringify(value)})`;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item, index) => toExpression(item, `${keyPath}[${index}]`)).join(", ")}]`;
  }
  if (value && typeof value === "object") {
    return `{
${Object.entries(value as Record<string, unknown>)
  .map(([key, child]) => `  ${JSON.stringify(key)}: ${toExpression(child, key)},`)
  .join("\n")}
}`;
  }
  return JSON.stringify(value);
}

function buildPropsExpression(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
): string {
  const scenario = sidecar.scenarios.find((candidate) => candidate.scenarioName === scenarioName);
  if (!scenario) {
    throw new Error(`Scenario "${scenarioName}" was not found in ${sidecar.componentId}.`);
  }

  const merged = {
    ...scenario.conditions,
    ...scenario.props,
  } as Record<string, unknown>;
  const mockData = scenario.mockData ?? {};

  const lines = Object.entries(sidecar.propSchema).map(([propName, field]) => {
    if (propName in merged) {
      return `  ${JSON.stringify(propName)}: ${toExpression(merged[propName])},`;
    }

    if (propName in mockData) {
      return `  ${JSON.stringify(propName)}: ${toExpression(mockData[propName])},`;
    }

    if (field.type === "object" || field.type === "unknown") {
      const inferredValue = inferPropValueFromSource(sourceText, propName, field);
      if (inferredValue !== undefined) {
        return `  ${JSON.stringify(propName)}: ${toExpression(inferredValue)},`;
      }
    }

    return `  ${JSON.stringify(propName)}: ${safeScenarioValue(propName, field)},`;
  });

  return `{
${lines.join("\n")}
}`;
}

function inferImportMode(sourceText: string, componentId: string): "default" | "named" {
  if (
    sourceText.includes(`export default function ${componentId}`) ||
    sourceText.includes(`export default ${componentId}`)
  ) {
    return "default";
  }

  return "named";
}

function collectCssImports(sourceText: string): string[] {
  const matches = Array.from(
    sourceText.matchAll(/import\s+['"]([^'"]+\.css)['"]/g),
  );
  const builtinCss = new Set([
    "ft-design-system/styles.css",
  ]);
  return Array.from(
    new Set(
      matches
        .map((match) => match[1] ?? "")
        .filter((specifier) => Boolean(specifier) && !builtinCss.has(specifier)),
    ),
  );
}

function collectProviderImports(sourceText: string): Array<{ name: string; specifier: string }> {
  const matches = Array.from(
    sourceText.matchAll(/import\s+\{\s*([^}]+)\s*\}\s+from\s+['"]([^'"]+)['"]/g),
  );

  const providers: Array<{ name: string; specifier: string }> = [];
  const builtinProviders = new Set([
    "QueryClientProvider",
    "MemoryRouter",
    "BrowserRouter",
    "RouterProvider",
    "StrictMode",
  ]);
  for (const match of matches) {
    const names = (match[1] ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const specifier = match[2] ?? "";

    for (const name of names) {
      if (name.endsWith("Provider") && !builtinProviders.has(name)) {
        providers.push({ name, specifier });
      }
    }
  }

  return providers.filter(
    (provider, index, items) =>
      items.findIndex(
        (candidate) =>
          candidate.name === provider.name &&
          candidate.specifier === provider.specifier,
      ) === index,
  );
}

function resolveImportSpecifier(input: {
  fromFile: string;
  toFileDir: string;
  specifier: string;
}): string {
  const { fromFile, toFileDir, specifier } = input;

  if (!specifier.startsWith(".")) {
    return specifier;
  }

  const absolutePath = path.resolve(path.dirname(fromFile), specifier);
  const relativePath = path.relative(toFileDir, absolutePath);
  const posixPath = toPosixPath(relativePath);
  return posixPath.startsWith(".") ? posixPath : `./${posixPath}`;
}

function buildPreviewDataSource(input: {
  componentImportPath: string;
  componentId: string;
  importMode: "default" | "named";
  sidecar: ComponentScenarioFile;
  scenarioName: string;
  sourceText: string;
}): string {
  const componentImport = input.importMode === "default"
    ? `import Component from ${JSON.stringify(input.componentImportPath)};`
    : `import { ${input.componentId} as Component } from ${JSON.stringify(input.componentImportPath)};`;

  return `// scenario-tools preview-data ${PREVIEW_GENERATOR_VERSION}
import React from "react";
${componentImport}

function createUniversalStub(label = "stub") {
  const fn = function universalStub() {
    return proxy;
  };
  const proxy = new Proxy(fn, {
    get(_target, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === "toString") return () => label;
      if (prop === "valueOf") return () => 0;
      if (prop === "length") return 0;
      if (prop === "map" || prop === "filter" || prop === "slice") return () => [];
      if (prop === "find") return () => undefined;
      if (prop === "some") return () => false;
      if (prop === "includes") return () => false;
      if (prop === "join") return () => "";
      if (prop === "forEach") return () => undefined;
      if (prop === "then") return undefined;
      return proxy;
    },
    apply() {
      return undefined;
    },
  });
  return proxy;
}

export const previewMeta = {
  componentId: ${JSON.stringify(input.sidecar.componentId)},
  scenarioName: ${JSON.stringify(input.scenarioName)},
  sourceFile: ${JSON.stringify(input.sidecar.filePath)},
};

export const previewProps = ${buildPropsExpression(input.sidecar, input.scenarioName, input.sourceText)};

export function PreviewComponent() {
  return <Component {...previewProps} />;
}
`;
}

function buildPreviewConfigSource(input: {
  mainPath: string;
  configDir: string;
  cssImports: string[];
  providerImports: Array<{ name: string; specifier: string }>;
}): string {
  const cssImportLines = Array.from(new Set(input.cssImports))
    .map((specifier) => `import ${JSON.stringify(specifier)};`)
    .join("\n");

  const providerImportLines = input.providerImports
    .map(({ name, specifier }) => `import { ${name} } from ${JSON.stringify(specifier)};`)
    .join("\n");

  const wrappers = input.providerImports.reduceRight((children, provider) => {
    return `<${provider.name}>${children}</${provider.name}>`;
  }, "{children}");

  return `// scenario-tools preview-config ${PREVIEW_GENERATOR_VERSION}
import React from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cssVariables } from "ft-design-system";
import "ft-design-system/styles.css";
${cssImportLines}
${providerImportLines}

const tokenStyleId = "ft-design-system-tokens";

export function applyPreviewDocumentStyles(): void {
  if (!document.getElementById(tokenStyleId)) {
    const style = document.createElement("style");
    style.id = tokenStyleId;
    style.textContent = cssVariables;
    document.head.appendChild(style);
  }

  document.body.style.margin = "0";
  document.body.style.background = "var(--bg-primary, #f8fafc)";
  document.body.style.fontFamily = "Inter, system-ui, sans-serif";
}

export function createPreviewQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 30000,
      },
    },
  });
}

export function wrapPreview(children: React.ReactNode): React.ReactNode {
  const queryClient = createPreviewQueryClient();
  return (
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          ${wrappers}
        </MemoryRouter>
      </QueryClientProvider>
    </React.StrictMode>
  );
}

export const previewFrameStyle: React.CSSProperties = {
  minHeight: "100vh",
  padding: "24px",
  boxSizing: "border-box",
};

export const previewShellVersion = ${JSON.stringify(PREVIEW_GENERATOR_VERSION)};
`;
}

function buildPreviewAppSource(): string {
  return `// scenario-tools preview-app ${PREVIEW_GENERATOR_VERSION}
import React from "react";
import ReactDOM from "react-dom/client";
import {
  applyPreviewDocumentStyles,
  previewFrameStyle,
  previewShellVersion,
  wrapPreview,
} from "./preview-config";
import { PreviewComponent, previewMeta } from "./preview-data";

applyPreviewDocumentStyles();
document.title = \`\${previewMeta.componentId} / \${previewMeta.scenarioName} Preview\`;

type PreviewRootState = {
  error?: string;
};

class PreviewErrorBoundary extends React.Component<
  React.PropsWithChildren,
  PreviewRootState
> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = {};
  }

  static getDerivedStateFromError(error: unknown): PreviewRootState {
    return {
      error: error instanceof Error ? error.stack || error.message : String(error),
    };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          maxWidth: "960px",
          margin: "32px auto",
          padding: "24px",
          borderRadius: "20px",
          border: "1px solid rgba(239, 68, 68, 0.24)",
          background: "rgba(255, 255, 255, 0.96)",
          boxShadow: "0 20px 48px rgba(15, 23, 42, 0.12)",
          color: "#0f172a",
        }}>
          <div style={{
            display: "inline-flex",
            padding: "6px 10px",
            borderRadius: "999px",
            background: "rgba(239, 68, 68, 0.1)",
            color: "#b91c1c",
            fontWeight: 700,
            marginBottom: "16px",
          }}>
            Preview runtime error
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: "28px" }}>{previewMeta.componentId}</h1>
          <p style={{ margin: "0 0 16px", color: "#475569" }}>
            The isolated preview shell loaded, but the component failed during runtime rendering.
          </p>
          <p style={{ margin: "0 0 12px", color: "#64748b", fontSize: "13px" }}>
            Preview shell version: {previewShellVersion}
          </p>
          <pre style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: "13px",
            lineHeight: 1.6,
            color: "#7f1d1d",
          }}>{this.state.error}</pre>
        </div>
      );
    }

    return this.props.children;
  }
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Preview root was not found.");
}

window.addEventListener("error", (event) => {
  console.error("[scenario-preview] runtime error", event.error || event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  console.error("[scenario-preview] unhandled rejection", event.reason);
});

ReactDOM.createRoot(root).render(
  <PreviewErrorBoundary>
    {wrapPreview(
      <div style={previewFrameStyle}>
        <div style={{
          display: "inline-flex",
          marginBottom: "12px",
          padding: "6px 10px",
          borderRadius: "999px",
          background: "rgba(15, 23, 42, 0.06)",
          color: "#64748b",
          fontSize: "12px",
          fontWeight: 700,
        }}>
          Preview shell ${PREVIEW_GENERATOR_VERSION}
        </div>
        <PreviewComponent />
      </div>,
    )}
  </PreviewErrorBoundary>,
);
`;
}

function buildHarnessHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Scenario Preview</title>
  </head>
  <body>
    <!-- scenario-tools preview-shell ${PREVIEW_GENERATOR_VERSION} -->
    <div id="root"></div>
    <script type="module" src="/${toPosixPath(PREVIEW_APP_FILE)}"></script>
    ${captureBridgeScriptTag()}
  </body>
</html>
`;
}

async function ensurePreviewShell(input: {
  workspaceRoot: string;
  mainPath: string;
  configPath: string;
  previewAppPath: string;
  cssImports: string[];
  providerImports: Array<{ name: string; specifier: string }>;
}): Promise<void> {
  const previewDir = path.dirname(input.configPath);
  await mkdir(previewDir, { recursive: true });

  const resolvedCssImports = input.cssImports.map((specifier) =>
    resolveImportSpecifier({
      fromFile: input.mainPath,
      toFileDir: previewDir,
      specifier,
    }),
  );

  const resolvedProviderImports = input.providerImports.map((provider) => ({
    name: provider.name,
    specifier: resolveImportSpecifier({
      fromFile: input.mainPath,
      toFileDir: previewDir,
      specifier: provider.specifier,
    }),
  }));

  await writeFile(
    input.configPath,
    buildPreviewConfigSource({
      mainPath: input.mainPath,
      configDir: previewDir,
      cssImports: resolvedCssImports,
      providerImports: resolvedProviderImports,
    }),
    "utf8",
  );

  await writeFile(input.previewAppPath, buildPreviewAppSource(), "utf8");
}

export async function generateIsolatedPreviewHarness(input: {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
}): Promise<string> {
  const sidecar = await loadJsonFile<ComponentScenarioFile>(input.sidecarPath);
  const componentPath = path.resolve(input.workspaceRoot, sidecar.filePath);
  const componentSource = await readFile(componentPath, "utf8");
  const importMode = inferImportMode(componentSource, sidecar.componentId);

  const mainPath = path.join(input.workspaceRoot, "src", "main.tsx");
  const mainSource = await readFile(mainPath, "utf8").catch(() => "");

  const previewDataPath = path.join(input.workspaceRoot, PREVIEW_DATA_FILE);
  const previewConfigPath = path.join(input.workspaceRoot, PREVIEW_CONFIG_FILE);
  const previewAppPath = path.join(input.workspaceRoot, PREVIEW_APP_FILE);
  const harnessHtmlPath = path.join(input.workspaceRoot, HARNESS_HTML_FILE);
  const previewDir = path.dirname(previewDataPath);
  await mkdir(previewDir, { recursive: true });

  await ensurePreviewShell({
    workspaceRoot: input.workspaceRoot,
    mainPath,
    configPath: previewConfigPath,
    previewAppPath,
    cssImports: collectCssImports(mainSource),
    providerImports: collectProviderImports(mainSource),
  });

  const actualComponentImportPath = toPosixPath(path.relative(previewDir, componentPath));
  const previewDataSource = buildPreviewDataSource({
    componentImportPath: actualComponentImportPath.startsWith(".")
      ? actualComponentImportPath
      : `./${actualComponentImportPath}`,
    componentId: sidecar.componentId,
    importMode,
    sidecar,
    scenarioName: input.scenarioName,
    sourceText: componentSource,
  });

  await writeFile(previewDataPath, previewDataSource, "utf8");
  await writeFile(harnessHtmlPath, buildHarnessHtml(), "utf8");
  await writeCaptureBridge(input.workspaceRoot, [sidecar.componentId]);

  return harnessHtmlPath;
}
