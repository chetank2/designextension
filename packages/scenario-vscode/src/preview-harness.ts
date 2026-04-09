import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { sourceCache } from "./source-cache.js";
import path from "node:path";
import type { ComponentScenarioFile, PropSchema, PropSchemaField } from "scenario-core";
import { captureBridgeScriptTag, writeCaptureBridge } from "./capture-bridge.js";
import { loadPreviewConfig } from "./preview/config.js";
import { loadJsonFile } from "./scanner.js";
import { classifyProp, inferPropValueFromSource, sanitizeSidecarProps } from "./mock-inference.js";
import {
  FALLBACK_COMPANY_A,
  FALLBACK_CONTACT,
  FALLBACK_DATE,
  FALLBACK_ID,
  FALLBACK_ITEM_DESCRIPTION,
  FALLBACK_LOCATION,
} from "./fallback-data.js";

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
    if (/^(open|isOpen|canPreview|visible|isVisible|show|isShown)$/i.test(propName)) {
      return "true";
    }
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
  if (field?.type === "function") {
    return `createUniversalStub(${JSON.stringify(propName)})`;
  }
  if (field?.type === "node") {
    return "null";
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepMergePreviewValue(base: unknown, override: unknown): unknown {
  if (Array.isArray(override)) {
    return override;
  }
  if (!isPlainRecord(base) || !isPlainRecord(override)) {
    return override === undefined ? base : override;
  }

  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    result[key] = key in result
      ? deepMergePreviewValue(result[key], value)
      : value;
  }
  return result;
}

function enrichProcessedItemPreview(value: Record<string, unknown>): Record<string, unknown> {
  const normalizeReconStatus = (input: unknown): "MATCH" | "SHORT" | "EXCESS" | "DAMAGED" => {
    if (typeof input !== "string") return "MATCH";
    const upper = input.toUpperCase();
    if (upper === "MATCH" || upper === "SHORT" || upper === "EXCESS" || upper === "DAMAGED") {
      return upper;
    }
    if (upper === "DELAYED" || upper === "WARNING" || upper === "REJECTED") return "SHORT";
    return "MATCH";
  };
  const normalizeReviewAction = (input: unknown): "PENDING" | "ACCEPTED" | "REJECTED" | "OVERRIDDEN" => {
    if (typeof input !== "string") return "PENDING";
    const upper = input.toUpperCase();
    if (upper === "PENDING" || upper === "ACCEPTED" || upper === "REJECTED" || upper === "OVERRIDDEN") {
      return upper;
    }
    return "PENDING";
  };
  const normalizeSeverity = (input: unknown): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" => {
    if (typeof input !== "string") return "MEDIUM";
    const upper = input.toUpperCase();
    if (upper === "LOW" || upper === "MEDIUM" || upper === "HIGH" || upper === "CRITICAL") {
      return upper;
    }
    return "MEDIUM";
  };
  const normalizeStatusLabel = (input: unknown): "Matched" | "Needs Review" | "Skipped" | "Unmapped" => {
    if (typeof input !== "string") return "Needs Review";
    if (input === "Matched" || input === "Needs Review" || input === "Skipped" || input === "Unmapped") {
      return input;
    }
    if (/match/i.test(input)) return "Matched";
    if (/skip/i.test(input)) return "Skipped";
    if (/unmapped/i.test(input)) return "Unmapped";
    return "Needs Review";
  };
  const statusLabel = normalizeStatusLabel(value.statusLabel);
  const lineItems = Array.isArray(value.lineItems)
    ? value.lineItems.map((line, index) => {
      const record = isPlainRecord(line) ? line : {};
      const sentQty = typeof record.sentQty === "number" ? record.sentQty : 6;
      const receivedQty = typeof record.receivedQty === "number" ? record.receivedQty : sentQty;
      const damagedQty = typeof record.damagedQty === "number" ? record.damagedQty : 0;
      return {
        id: typeof record.id === "string" ? record.id : `line-${index + 1}`,
        sku: typeof record.sku === "string" ? record.sku : null,
        description: typeof record.description === "string" ? record.description : FALLBACK_ITEM_DESCRIPTION,
        sentQty,
        receivedQty,
        damagedQty,
        difference: typeof record.difference === "number" ? record.difference : receivedQty - sentQty,
        reconStatus: normalizeReconStatus(record.reconStatus),
        reviewAction: normalizeReviewAction(record.reviewAction),
        note: typeof record.note === "string" ? record.note : null,
      };
    })
    : [];

  const awb = typeof value.awbNumber === "string"
    ? value.awbNumber
    : (typeof value.id === "string" ? value.id : FALLBACK_ID);
  const fromName = typeof value.fromName === "string" ? value.fromName : FALLBACK_COMPANY_A;
  const fromSubtext = typeof value.fromSubtext === "string" ? value.fromSubtext : FALLBACK_LOCATION;
  const toName = typeof value.toName === "string" ? value.toName : FALLBACK_CONTACT;
  const toSubtext = typeof value.toSubtext === "string" ? value.toSubtext : FALLBACK_LOCATION;
  const topLevelDescription = typeof value.description === "string" ? value.description : null;
  const topLevelRemarks = typeof value.remarks === "string" ? value.remarks : null;
  const topLevelConditionNotes = typeof value.conditionNotes === "string" ? value.conditionNotes : null;
  const confidenceLabel = typeof value.confidenceLabel === "string" ? value.confidenceLabel : "Low";
  const stampPresent = typeof value.stampPresent === "boolean" ? value.stampPresent : false;
  const signaturePresent = typeof value.signaturePresent === "boolean" ? value.signaturePresent : false;
  const receivedQty = typeof value.receivedQty === "number"
    ? value.receivedQty
    : (lineItems.length > 0 ? Number(lineItems.reduce((sum, line) => sum + Number((line as Record<string, unknown>).receivedQty ?? 0), 0)) : 6);
  const sentQty = typeof value.sentQty === "number"
    ? value.sentQty
    : (lineItems.length > 0 ? Number(lineItems.reduce((sum, line) => sum + Number((line as Record<string, unknown>).sentQty ?? 0), 0)) : receivedQty);

  const systemData = isPlainRecord(value.systemData) ? value.systemData : {};
  const ocrData = isPlainRecord(value.ocrData) ? value.ocrData : {};

  return {
    ...value,
    awbNumber: awb,
    shipmentId: typeof value.shipmentId === "string" ? value.shipmentId : `PTL-${awb}`,
    fromName,
    fromSubtext,
    toName,
    toSubtext,
    transporter: typeof value.transporter === "string" ? value.transporter : FALLBACK_COMPANY_A,
    consigneeName: typeof value.consigneeName === "string" ? value.consigneeName : toName,
    statusLabel,
    statusVariant: typeof value.statusVariant === "string"
      ? value.statusVariant
      : (statusLabel === "Matched" ? "success" : statusLabel === "Skipped" ? "secondary" : statusLabel === "Unmapped" ? "danger" : "warning"),
    reason: typeof value.reason === "string" ? value.reason : "No uploaded image mapped to this selected AWB",
    confidence: typeof value.confidence === "number" ? value.confidence : 65,
    confidenceLabel,
    stampPresent,
    signaturePresent,
    sentQty,
    receivedQty,
    difference: typeof value.difference === "number" ? value.difference : receivedQty - sentQty,
    finalDocumentDecision: typeof value.finalDocumentDecision === "string" ? value.finalDocumentDecision : null,
    deliveryReviewStatus: typeof value.deliveryReviewStatus === "string" ? value.deliveryReviewStatus : null,
    systemData: {
      awbNumber: typeof systemData.awbNumber === "string" ? systemData.awbNumber : awb,
      shipmentId: typeof systemData.shipmentId === "string" ? systemData.shipmentId : `PTL-${awb}`,
      fromName: typeof systemData.fromName === "string" ? systemData.fromName : fromName,
      fromSubtext: typeof systemData.fromSubtext === "string" ? systemData.fromSubtext : fromSubtext,
      toName: typeof systemData.toName === "string" ? systemData.toName : toName,
      toSubtext: typeof systemData.toSubtext === "string" ? systemData.toSubtext : toSubtext,
      transporter: typeof systemData.transporter === "string" ? systemData.transporter : FALLBACK_COMPANY_A,
      deliveredDate: typeof systemData.deliveredDate === "string" ? systemData.deliveredDate : FALLBACK_DATE,
      packages: typeof systemData.packages === "number" ? systemData.packages : sentQty,
    },
    ocrData: {
      extractedAwb: typeof ocrData.extractedAwb === "string" ? ocrData.extractedAwb : awb,
      extractedConsignee: typeof ocrData.extractedConsignee === "string" ? ocrData.extractedConsignee : (typeof value.extractedConsignee === "string" ? value.extractedConsignee : toName),
      extractedDeliveryDate: typeof ocrData.extractedDeliveryDate === "string" ? ocrData.extractedDeliveryDate : (typeof value.extractedDeliveryDate === "string" ? value.extractedDeliveryDate : FALLBACK_DATE),
      extractedFrom: typeof ocrData.extractedFrom === "string" ? ocrData.extractedFrom : (typeof value.extractedFrom === "string" ? value.extractedFrom : fromName),
      extractedTo: typeof ocrData.extractedTo === "string" ? ocrData.extractedTo : (typeof value.extractedTo === "string" ? value.extractedTo : toName),
      receivedQuantityNotes: typeof ocrData.receivedQuantityNotes === "string" ? ocrData.receivedQuantityNotes : lineItems.map((line) => String((line as Record<string, unknown>).receivedQty ?? 0)).join("\n"),
      stampPresent: typeof ocrData.stampPresent === "boolean" ? ocrData.stampPresent : stampPresent,
      signaturePresent: typeof ocrData.signaturePresent === "boolean" ? ocrData.signaturePresent : signaturePresent,
      remarks: typeof ocrData.remarks === "string" ? ocrData.remarks : topLevelRemarks,
      conditionNotes: typeof ocrData.conditionNotes === "string" ? ocrData.conditionNotes : topLevelConditionNotes,
      description: typeof ocrData.description === "string"
        ? ocrData.description
        : (topLevelDescription ?? lineItems.map((line) => String((line as Record<string, unknown>).description ?? "")).join("\n")),
      packages: typeof ocrData.packages === "number" ? ocrData.packages : receivedQty,
      rawFields: isPlainRecord(ocrData.rawFields) ? ocrData.rawFields : {},
    },
    lineItems,
    exceptions: Array.isArray(value.exceptions)
      ? value.exceptions.map((exception, index) => {
        const record = isPlainRecord(exception) ? exception : {};
        return {
          id: typeof record.id === "string" ? record.id : `ex-${index + 1}`,
          type: typeof record.type === "string" ? record.type : "default",
          severity: normalizeSeverity(record.severity),
          description: typeof record.description === "string" ? record.description : "description",
          resolved: typeof record.resolved === "boolean" ? record.resolved : false,
        };
      })
      : [],
    auditTrail: Array.isArray(value.auditTrail)
      ? value.auditTrail.map((event, index) => {
        const record = isPlainRecord(event) ? event : {};
        return {
          id: typeof record.id === "string" ? record.id : `audit-${index + 1}`,
          timestamp: typeof record.timestamp === "string" ? record.timestamp : "09:30",
          actor: typeof record.actor === "string" ? record.actor : "system",
          description: typeof record.description === "string" ? record.description : "description",
        };
      })
      : [],
    ocrFields: isPlainRecord(value.ocrFields) ? value.ocrFields : {},
  };
}

function enrichPreviewPropValue(propName: string, value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }

  if (
    propName === "item" ||
    (
      Array.isArray(value.lineItems) &&
      ("fileName" in value || "confidenceLabel" in value || "statusLabel" in value)
    )
  ) {
    return enrichProcessedItemPreview(value);
  }

  return value;
}

function buildPropsExpression(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): string {
  const scenario = sidecar.scenarios.find((candidate) => candidate.scenarioName === scenarioName);
  if (!scenario) {
    throw new Error(`Scenario "${scenarioName}" was not found in ${sidecar.componentId}.`);
  }

  const schema = propSchema ?? sidecar.propSchema;
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    schema,
  );
  const mockData = scenario.mockData ?? {};

  const lines = Object.entries(schema).map(([propName, field]) => {
    const category = classifyProp(propName, field);

    // Guard: never infer objects for callback or renderable props
    if (category === "callback") {
      if (propName in merged && typeof merged[propName] === "string") {
        return `  ${JSON.stringify(propName)}: ${toExpression(merged[propName], propName)},`;
      }
      return `  ${JSON.stringify(propName)}: createUniversalStub(${JSON.stringify(propName)}),`;
    }
    if (category === "node") {
      if (propName in merged) {
        const val = merged[propName];
        // Only pass through scalars and null — never pass objects as renderable content
        if (val === null || typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
          return `  ${JSON.stringify(propName)}: ${toExpression(val, propName)},`;
        }
      }
      return `  ${JSON.stringify(propName)}: null,`;
    }

    if (propName in merged) {
      const explicitValue = enrichPreviewPropValue(propName, merged[propName]);
      const inferredValue = inferPropValueFromSource(sourceText, propName, field);
      const mergedValue = isPlainRecord(explicitValue) && isPlainRecord(inferredValue)
        ? deepMergePreviewValue(inferredValue, explicitValue)
        : explicitValue;
      return `  ${JSON.stringify(propName)}: ${toExpression(mergedValue, propName)},`;
    }

    if (propName in mockData) {
      const explicitValue = enrichPreviewPropValue(propName, mockData[propName]);
      const inferredValue = inferPropValueFromSource(sourceText, propName, field);
      const mergedValue = isPlainRecord(explicitValue) && isPlainRecord(inferredValue)
        ? deepMergePreviewValue(inferredValue, explicitValue)
        : explicitValue;
      return `  ${JSON.stringify(propName)}: ${toExpression(mergedValue, propName)},`;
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
  return Array.from(
    new Set(
      matches
        .map((match) => match[1] ?? "")
        .filter((specifier) => Boolean(specifier)),
    ),
  );
}

function collectProviderImports(
  sourceText: string,
  configWrappers?: Array<string | { name: string; importFrom: string; props?: Record<string, unknown> }>,
): Array<{ name: string; specifier: string; props?: Record<string, unknown> }> {
  const matches = Array.from(
    sourceText.matchAll(/import\s+\{\s*([^}]+)\s*\}\s+from\s+['"]([^'"]+)['"]/g),
  );

  const providers: Array<{ name: string; specifier: string; props?: Record<string, unknown> }> = [];
  const seen = new Set<string>();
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
      if (name.endsWith("Provider") && !builtinProviders.has(name) && !seen.has(name)) {
        seen.add(name);
        providers.push({ name, specifier });
      }
    }
  }

  // Merge enriched wrappers from PreviewConfig
  if (configWrappers) {
    for (const wrapper of configWrappers) {
      if (typeof wrapper === "string") {
        // Simple string wrapper — only add if not already present
        if (!seen.has(wrapper) && !builtinProviders.has(wrapper)) {
          seen.add(wrapper);
          // Try to find import specifier from source text
          const importMatch = sourceText.match(
            new RegExp(`import\\s+\\{[^}]*\\b${wrapper}\\b[^}]*\\}\\s+from\\s+['"]([^'"]+)['"]`),
          );
          providers.push({ name: wrapper, specifier: importMatch?.[1] ?? wrapper });
        }
      } else {
        // Enriched wrapper object
        if (!seen.has(wrapper.name) && !builtinProviders.has(wrapper.name)) {
          seen.add(wrapper.name);
          providers.push({ name: wrapper.name, specifier: wrapper.importFrom, props: wrapper.props });
        }
      }
    }
  }

  return providers;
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

function computeDataConfidence(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  sourceText: string,
  propSchema?: PropSchema,
): "explicit" | "inferred" | "stubbed" {
  const scenario = sidecar.scenarios.find((candidate) => candidate.scenarioName === scenarioName);
  if (!scenario) return "stubbed";

  const schema = propSchema ?? sidecar.propSchema;
  const merged = sanitizeSidecarProps(
    { ...scenario.conditions, ...scenario.props },
    schema,
  );
  const mockData = scenario.mockData ?? {};

  let hasInferred = false;
  let hasStubbed = false;

  for (const [propName, field] of Object.entries(schema)) {
    const category = classifyProp(propName, field);

    if (category === "callback" || category === "node") {
      // These are always either provided or stubbed/null — check if explicitly provided
      if (propName in merged) continue;
      hasStubbed = true;
      continue;
    }

    if (propName in merged || propName in mockData) {
      // Explicitly provided
      continue;
    }

    if (field.type === "object" || field.type === "unknown") {
      const inferredValue = inferPropValueFromSource(sourceText, propName, field);
      if (inferredValue !== undefined) {
        hasInferred = true;
        continue;
      }
    }

    // Falls through to safeScenarioValue — stubbed
    hasStubbed = true;
  }

  if (hasStubbed) return "stubbed";
  if (hasInferred) return "inferred";
  return "explicit";
}

export function buildPreviewDataSource(input: {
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
  dataConfidence: ${JSON.stringify(computeDataConfidence(input.sidecar, input.scenarioName, input.sourceText))},
};

function applyPreviewVisibilityOverrides(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  var clone = { ...value };
  var visibilityKeys = ["open", "isOpen", "canPreview", "visible", "isVisible", "show", "isShown"];
  for (var i = 0; i < visibilityKeys.length; i++) {
    var key = visibilityKeys[i];
    if (Object.prototype.hasOwnProperty.call(clone, key) && typeof clone[key] === "boolean" && clone[key] === false) {
      clone[key] = true;
    }
  }
  return clone;
}

export const previewProps = applyPreviewVisibilityOverrides(${buildPropsExpression(input.sidecar, input.scenarioName, input.sourceText)});

if (typeof window !== "undefined") {
  window.__SCENARIO_PREVIEW_PROPS__ = {
    componentId: previewMeta.componentId,
    scenarioName: previewMeta.scenarioName,
    props: previewProps,
  };
}

export function PreviewComponent() {
  return (
    <div data-component={previewMeta.componentId} data-scenario-preview-root="true">
      <Component {...previewProps} />
    </div>
  );
}
`;
}

/** Generate stub mock props for Auth-like providers */
function generateProviderStubProps(providerName: string): Record<string, unknown> | undefined {
  const lower = providerName.toLowerCase();
  if (lower.includes("auth")) {
    return {
      user: { id: "preview-user", name: "Preview User", email: "preview@example.com" },
      isAuthenticated: true,
      login: "() => {}",
      logout: "() => {}",
    };
  }
  if (lower.includes("theme")) {
    return { theme: "light" };
  }
  return undefined;
}

export function buildPreviewConfigSource(input: {
  mainPath: string;
  configDir: string;
  cssImports: string[];
  providerImports: Array<{ name: string; specifier: string; props?: Record<string, unknown> }>;
}): string {
  const cssImportLines = Array.from(new Set(input.cssImports))
    .map((specifier) => `import ${JSON.stringify(specifier)};`)
    .join("\n");

  const providerImportLines = input.providerImports
    .map(({ name, specifier }) => `import { ${name} } from ${JSON.stringify(specifier)};`)
    .join("\n");

  const wrappers = input.providerImports.reduceRight((children, provider) => {
    const explicitProps = provider.props;
    const stubProps = generateProviderStubProps(provider.name);
    const mergedProps = explicitProps ?? stubProps;

    if (mergedProps) {
      const propsEntries = Object.entries(mergedProps)
        .map(([key, value]) => {
          if (typeof value === "string" && /^\(.*\)\s*=>/.test(value)) {
            return `${key}={${value}}`;
          }
          return `${key}={${JSON.stringify(value)}}`;
        })
        .join(" ");
      return `<${provider.name} ${propsEntries}>${children}</${provider.name}>`;
    }
    return `<${provider.name}>${children}</${provider.name}>`;
  }, "{children}");

  return `// scenario-tools preview-config ${PREVIEW_GENERATOR_VERSION}
import React from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cssVariables } from "ft-design-system";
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

function classifyRuntimeError(errorText: string): {
  label: string;
  hint: string;
  isComponentError: boolean;
} {
  // Check if the error stack references files outside the preview shell
  const stackLines = errorText.split("\\n");
  const sourcePattern = /at\\s+\\S+\\s+\\(?(https?:\\/\\/[^)]+)/;
  const externalSources = stackLines
    .map((line) => sourcePattern.exec(line))
    .filter(Boolean)
    .filter((match) => !match![1].includes("scenario-preview") && !match![1].includes("preview-harness"));

  if (externalSources.length > 0) {
    // Extract the project path from the first external source
    const url = externalSources[0]![1];
    const pathMatch = /\\/src\\/(.+?)(?::\\d+)?$/.exec(url);
    const sourcePath = pathMatch ? pathMatch[1] : url;
    return {
      label: "Component error",
      hint: "This error originates from the component source code, not from the preview shell. Source: " + sourcePath,
      isComponentError: true,
    };
  }

  return {
    label: "Preview shell error",
    hint: "This error originates from the preview shell itself.",
    isComponentError: false,
  };
}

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
      const errorInfo = classifyRuntimeError(this.state.error);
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
          <div style={{ display: "flex", gap: "8px", marginBottom: "16px" }}>
            <div style={{
              display: "inline-flex",
              padding: "6px 10px",
              borderRadius: "999px",
              background: "rgba(239, 68, 68, 0.1)",
              color: "#b91c1c",
              fontWeight: 700,
            }}>
              Preview runtime error
            </div>
            <div style={{
              display: "inline-flex",
              padding: "6px 10px",
              borderRadius: "999px",
              background: errorInfo.isComponentError ? "rgba(245, 158, 11, 0.1)" : "rgba(239, 68, 68, 0.1)",
              color: errorInfo.isComponentError ? "#92400e" : "#b91c1c",
              fontWeight: 700,
            }}>
              {errorInfo.label}
            </div>
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: "28px" }}>{previewMeta.componentId}</h1>
          <p style={{ margin: "0 0 8px", color: "#475569" }}>
            The isolated preview shell loaded, but the component failed during runtime rendering.
          </p>
          <p style={{ margin: "0 0 16px", color: errorInfo.isComponentError ? "#92400e" : "#475569", fontSize: "13px", fontWeight: 500 }}>
            {errorInfo.hint}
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
        <div style={{ display: "inline-flex", alignItems: "center", marginBottom: "12px", gap: "8px" }}>
          <div style={{
            display: "inline-flex",
            padding: "6px 10px",
            borderRadius: "999px",
            background: "rgba(15, 23, 42, 0.06)",
            color: "#64748b",
            fontSize: "12px",
            fontWeight: 700,
          }}>
            Preview shell ${PREVIEW_GENERATOR_VERSION}
          </div>
          <div style={{
            display: "inline-flex",
            padding: "6px 10px",
            borderRadius: "999px",
            background: previewMeta.dataConfidence === "explicit" ? "rgba(34, 197, 94, 0.1)" :
                        previewMeta.dataConfidence === "inferred" ? "rgba(245, 158, 11, 0.1)" :
                        "rgba(239, 68, 68, 0.1)",
            color: previewMeta.dataConfidence === "explicit" ? "#15803d" :
                   previewMeta.dataConfidence === "inferred" ? "#92400e" :
                   "#b91c1c",
            fontSize: "12px",
            fontWeight: 700,
          }}>
            Data: {previewMeta.dataConfidence}
          </div>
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
  providerImports: Array<{ name: string; specifier: string; props?: Record<string, unknown> }>;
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
    props: provider.props,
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
  const componentSource = await sourceCache.getSource(componentPath);
  const importMode = inferImportMode(componentSource, sidecar.componentId);

  const mainPath = path.join(input.workspaceRoot, "src", "main.tsx");
  const mainSource = await readFile(mainPath, "utf8").catch(() => "");
  const appSource = await readFile(path.join(input.workspaceRoot, "src", "App.tsx"), "utf8").catch(() => "");

  // Load preview config for cssEntries and wrappers
  const previewConfig = await loadPreviewConfig(input.workspaceRoot);

  const previewDataPath = path.join(input.workspaceRoot, PREVIEW_DATA_FILE);
  const previewConfigPath = path.join(input.workspaceRoot, PREVIEW_CONFIG_FILE);
  const previewAppPath = path.join(input.workspaceRoot, PREVIEW_APP_FILE);
  const harnessHtmlPath = path.join(input.workspaceRoot, HARNESS_HTML_FILE);
  const previewDir = path.dirname(previewDataPath);
  await mkdir(previewDir, { recursive: true });

  // Merge CSS from: config.cssEntries + main.tsx + App.tsx
  const allCss = new Set<string>();
  for (const css of previewConfig.cssEntries) allCss.add(css);
  for (const css of collectCssImports(mainSource)) allCss.add(css);
  for (const css of collectCssImports(appSource)) allCss.add(css);

  // Merge providers from source scanning + config wrappers
  const sourceProviders = collectProviderImports(
    mainSource + "\n" + appSource,
    previewConfig.preview.wrappers,
  );

  await ensurePreviewShell({
    workspaceRoot: input.workspaceRoot,
    mainPath,
    configPath: previewConfigPath,
    previewAppPath,
    cssImports: Array.from(allCss),
    providerImports: sourceProviders,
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
