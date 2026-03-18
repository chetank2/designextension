import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import type { ComponentScenarioFile } from "scenario-core";
import { getWorkspaceRoot, loadJsonFile, writeGeneratedSidecar } from "./scanner.js";

const CAPTURE_BRIDGE_FILE = path.join(".scenario", "live-preview", "capture-bridge.js");

export interface CaptureTarget {
  sidecarPath?: string;
  scenarioName?: string;
}

// ---------------------------------------------------------------------------
// Bridge JS source (plain JS, runs in the browser)
// ---------------------------------------------------------------------------

function buildCaptureBridgeSource(componentIds: string[]): string {
  const filterSet = JSON.stringify(componentIds);

  return `// scenario-tools runtime capture bridge — auto-generated, do not edit
(function scenarioCaptureBridge() {
  "use strict";

  var KNOWN = new Set(${filterSet});

  var PROVIDER_RE = /Provider$|^(Strict|Fragment|Suspense|ErrorBoundary|StrictMode)$/;
  var PROVIDER_NAMES = new Set([
    "ThemeModeProvider", "QueryClientProvider", "AuthProvider",
    "RouterProvider", "BrowserRouter", "MemoryRouter",
    "StoreProvider", "IntlProvider", "I18nextProvider",
  ]);
  var WRAPPER_PROPS = new Set(["children", "theme", "value", "store", "client"]);

  var captured = {};
  var MAX_PER_COMPONENT = 5;

  function isVisual(name, props) {
    if (!name || typeof name !== "string") return false;
    if (name[0] !== name[0].toUpperCase()) return false;
    if (PROVIDER_RE.test(name)) return false;
    if (PROVIDER_NAMES.has(name)) return false;
    var keys = Object.keys(props || {});
    if (keys.length === 0) return false;
    var meaningful = keys.filter(function(k) { return !WRAPPER_PROPS.has(k); });
    if (meaningful.length === 0) return false;
    return true;
  }

  function sanitize(props) {
    var result = {};
    var keys = Object.keys(props || {});
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (key === "children" || key === "ref" || key === "key") continue;
      var val = props[key];
      if (typeof val === "function") continue;
      if (typeof val === "symbol") continue;
      if (val === null || val === undefined) continue;
      try {
        if (val instanceof Element || val instanceof Event) continue;
      } catch (e) {}
      try {
        var s = JSON.stringify(val);
        if (s !== undefined) result[key] = JSON.parse(s);
      } catch (e) {}
    }
    return result;
  }

  function record(name, props) {
    if (!KNOWN.has(name)) return;
    if (!isVisual(name, props)) return;
    var list = captured[name] || [];
    if (list.length >= MAX_PER_COMPONENT) return;
    var clean = sanitize(props);
    if (Object.keys(clean).length === 0) return;
    list.push({ props: clean, capturedAt: new Date().toISOString() });
    captured[name] = list;
  }

  function getComponentName(type, elementType) {
    var candidates = [type, elementType];
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (!candidate) continue;
      if (typeof candidate === "function") {
        var direct = candidate.displayName || candidate.name || "";
        if (direct) return direct;
      }
      if (typeof candidate === "object") {
        var nestedType = candidate.type;
        if (nestedType && typeof nestedType === "function") {
          var nested = nestedType.displayName || nestedType.name || "";
          if (nested) return nested;
        }
        var display = candidate.displayName || candidate.name || "";
        if (display) return display;
      }
    }
    return "";
  }

  function walkFiber(fiber) {
    if (!fiber) return;
    try {
      var node = fiber;
      var visited = 0;
      while (node && visited < 10000) {
        visited++;
        if ((node.type || node.elementType) && node.memoizedProps) {
          var name = getComponentName(node.type, node.elementType);
          if (name) record(name, node.memoizedProps);
        }
        if (node.child) { node = node.child; continue; }
        while (node && !node.sibling) {
          node = node.return;
          if (node === fiber) { node = null; break; }
        }
        if (node) node = node.sibling;
      }
    } catch (e) {
      console.warn("[scenario-capture] fiber walk error:", e);
    }
  }

  function getFiberRoots() {
    var roots = [];
    var selectors = ["#root", "#app"];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el) roots.push(el);
    }
    var all = document.querySelectorAll("*");
    for (var j = 0; j < all.length; j++) {
      var el2 = all[j];
      var keys = Object.keys(el2 || {});
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].startsWith("__reactContainer$") || keys[k].startsWith("__reactFiber$")) {
          roots.push(el2);
          break;
        }
      }
    }
    return roots;
  }

  function captureFromDOM() {
    try {
      var roots = getFiberRoots();
      for (var i = 0; i < roots.length; i++) {
        var root = roots[i];
        var keys = Object.keys(root || {});
        for (var j = 0; j < keys.length; j++) {
          var key = keys[j];
          if (!key.startsWith("__reactContainer$") && !key.startsWith("__reactFiber$")) continue;
          var handle = root[key];
          if (!handle) continue;
          var fiber = handle.current || handle._internalRoot && handle._internalRoot.current || handle;
          if (fiber) walkFiber(fiber);
        }
      }
    } catch (e) {
      console.warn("[scenario-capture] DOM scan error:", e);
    }
  }

  var timer = null;
  function scheduleCapture() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(captureFromDOM, 1500);
  }

  if (document.readyState === "complete") {
    scheduleCapture();
  } else {
    window.addEventListener("load", scheduleCapture);
  }

  try {
    var obs = new MutationObserver(function() { scheduleCapture(); });
    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
  } catch (e) {}

  // Expose for console retrieval (fallback path)
  window.__SCENARIO_CAPTURED_PROPS__ = {
    get: function() { return JSON.parse(JSON.stringify(captured)); },
    getComponent: function(name) {
      var entries = captured[name];
      return entries ? JSON.parse(JSON.stringify(entries)) : null;
    },
    list: function() { return Object.keys(captured); },
    clear: function() { captured = {}; },
  };

  // postMessage bridge — parent window (VS Code webview) can request captures
  window.addEventListener("message", function(event) {
    if (!event.data || event.data.type !== "scenario-capture-request") return;
    captureFromDOM();
    var payload = JSON.parse(JSON.stringify(captured));
    var target = event.source || window.parent;
    try {
      target.postMessage({ type: "scenario-capture-response", captured: payload }, "*");
    } catch (e) {
      console.warn("[scenario-capture] postMessage reply failed:", e);
    }
  });

  console.log("[scenario-capture] bridge loaded, watching " + KNOWN.size + " components");
})();
`;
}

// ---------------------------------------------------------------------------
// Write the bridge JS file into the workspace
// ---------------------------------------------------------------------------

export async function writeCaptureBridge(
  workspaceRoot: string,
  componentIds: string[],
): Promise<string> {
  const bridgePath = path.join(workspaceRoot, CAPTURE_BRIDGE_FILE);
  await mkdir(path.dirname(bridgePath), { recursive: true });
  await writeFile(bridgePath, buildCaptureBridgeSource(componentIds), "utf8");
  return bridgePath;
}

/**
 * Returns the bridge <script> tag to inject into preview shell HTML.
 * Uses a plain JS file served by Vite from the repo root.
 */
export function captureBridgeScriptTag(): string {
  return `<script src="/${CAPTURE_BRIDGE_FILE.split(path.sep).join("/")}"></script>`;
}

// ---------------------------------------------------------------------------
// Capture quality scoring
// ---------------------------------------------------------------------------

interface CapturedEntry {
  props: Record<string, unknown>;
  capturedAt: string;
}

type CapturedData = Record<string, CapturedEntry[]>;

function measureDepth(value: unknown, current: number): number {
  if (current > 6) return current;
  if (Array.isArray(value)) {
    let max = current;
    for (const item of value) {
      max = Math.max(max, measureDepth(item, current + 1));
    }
    return max;
  }
  if (value && typeof value === "object") {
    let max = current;
    for (const child of Object.values(value)) {
      max = Math.max(max, measureDepth(child, current + 1));
    }
    return max;
  }
  return current;
}

function countPopulatedArrays(value: unknown): number {
  let count = 0;
  if (Array.isArray(value)) {
    if (value.length > 0) count++;
    for (const item of value) count += countPopulatedArrays(item);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) count += countPopulatedArrays(child);
  }
  return count;
}

const STUB_VALUES = new Set([
  "", "stub", "placeholder", "TODO", "undefined", "null",
  "Sample Name", "sample", "test", "example",
]);

function countStubValues(props: Record<string, unknown>): number {
  let stubs = 0;
  for (const value of Object.values(props)) {
    if (typeof value === "string" && STUB_VALUES.has(value)) stubs++;
    if (value === 0 || value === false) stubs++;
  }
  return stubs;
}

function scoreCapturedEntry(entry: CapturedEntry): number {
  const props = entry.props;
  const propCount = Object.keys(props).length;
  const depth = measureDepth(props, 0);
  const arrays = countPopulatedArrays(props);
  const stubs = countStubValues(props);

  return (propCount * 3) + (depth * 2) + (arrays * 4) - (stubs * 5);
}

function pickBestCapture(entries: CapturedEntry[]): Record<string, unknown> {
  if (entries.length === 0) return {};
  if (entries.length === 1) return entries[0].props;

  let best = entries[0];
  let bestScore = scoreCapturedEntry(best);

  for (let i = 1; i < entries.length; i++) {
    const score = scoreCapturedEntry(entries[i]);
    if (score > bestScore) {
      best = entries[i];
      bestScore = score;
    }
  }

  return best.props;
}

// ---------------------------------------------------------------------------
// Write captured data into sidecars
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Main capture command — postMessage path + paste fallback
// ---------------------------------------------------------------------------

export async function capturePropsFromApp(): Promise<void> {
  const workspaceRoot = await getWorkspaceRoot();

  const sidecarUris = await vscode.workspace.findFiles(
    ".scenario/sidecars/*.scenario.json",
    "**/{node_modules,dist,build,.git}/**",
  );

  if (sidecarUris.length === 0) {
    void vscode.window.showErrorMessage(
      "No sidecar files found. Run the scenario explorer first to generate sidecars.",
    );
    return;
  }

  const sidecars = await Promise.all(
    sidecarUris.map(async (uri) => ({
      uri,
      sidecar: await loadJsonFile<ComponentScenarioFile>(uri.fsPath),
    })),
  );

  const componentIds = sidecars.map((entry) => entry.sidecar.componentId);
  await writeCaptureBridge(workspaceRoot, componentIds);

  // Try file-based capture first (written by a prior manual export)
  const fileCaptured = await readCapturedPropsFromFile(workspaceRoot);
  if (fileCaptured && Object.keys(fileCaptured).length > 0) {
    const count = await applyCapturesToSidecars(workspaceRoot, sidecars, fileCaptured);
    void vscode.window.showInformationMessage(
      `Applied captured props to ${count} sidecar(s) from captured-props.json.`,
    );
    return;
  }

  // Paste-from-console fallback
  const manualInput = await vscode.window.showInputBox({
    title: "Paste captured props JSON",
    prompt: [
      "In the browser console run:",
      "  copy(JSON.stringify(window.__SCENARIO_CAPTURED_PROPS__.get()))",
      "Then paste here.",
    ].join("\n"),
    ignoreFocusOut: true,
  });

  if (!manualInput) {
    void vscode.window.showWarningMessage("No captured data provided.");
    return;
  }

  let parsed: CapturedData;
  try {
    parsed = JSON.parse(manualInput) as CapturedData;
  } catch {
    void vscode.window.showErrorMessage(
      "Invalid JSON. Copy the output from the browser console and try again.",
    );
    return;
  }

  const count = await applyCapturesToSidecars(workspaceRoot, sidecars, parsed);
  void vscode.window.showInformationMessage(
    count > 0
      ? `Applied captured props to ${count} sidecar(s). Refresh the explorer to see updated previews.`
      : "No matching components found in captured data.",
  );
}

/**
 * Called from the live-preview webview when it receives a postMessage
 * response from the preview iframe's capture bridge.
 */
export async function applyCapturedDataFromMessage(
  capturedData: CapturedData,
  target: CaptureTarget = {},
): Promise<number> {
  const workspaceRoot = await getWorkspaceRoot();

  const sidecarUris = target.sidecarPath
    ? [vscode.Uri.file(target.sidecarPath)]
    : await vscode.workspace.findFiles(
      ".scenario/sidecars/*.scenario.json",
      "**/{node_modules,dist,build,.git}/**",
    );

  const sidecars = await Promise.all(
    sidecarUris.map(async (uri) => ({
      uri,
      sidecar: await loadJsonFile<ComponentScenarioFile>(uri.fsPath),
    })),
  );

  return applyCapturesToSidecars(
    workspaceRoot,
    sidecars,
    capturedData,
    target.scenarioName,
  );
}

async function readCapturedPropsFromFile(
  workspaceRoot: string,
): Promise<CapturedData | undefined> {
  const filePath = path.join(workspaceRoot, ".scenario", "live-preview", "captured-props.json");
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as CapturedData;
  } catch {
    return undefined;
  }
}

async function applyCapturesToSidecars(
  workspaceRoot: string,
  sidecars: Array<{ uri: vscode.Uri; sidecar: ComponentScenarioFile }>,
  capturedData: CapturedData,
  targetScenarioName?: string,
): Promise<number> {
  let updatedCount = 0;

  for (const { sidecar } of sidecars) {
    const captures = capturedData[sidecar.componentId];
    if (!captures || captures.length === 0) {
      continue;
    }

    const realProps = pickBestCapture(captures);
    if (Object.keys(realProps).length === 0) {
      continue;
    }

    if (writeCapturedPropsToScenario(sidecar, realProps, targetScenarioName)) {
      await writeGeneratedSidecar(
        workspaceRoot,
        `${sidecar.componentId}.scenario.json`,
        sidecar,
      );
      updatedCount++;
    }
  }

  return updatedCount;
}

export function writeCapturedPropsToScenario(
  sidecar: ComponentScenarioFile,
  realProps: Record<string, unknown>,
  targetScenarioName?: string,
): boolean {
  let dirty = false;
  const scenarioList = targetScenarioName
    ? sidecar.scenarios.filter((scenario) => scenario.scenarioName === targetScenarioName)
    : sidecar.scenarios;

  if (targetScenarioName && scenarioList.length === 0) {
    return false;
  }

  for (const scenario of scenarioList) {
    if (!scenario.mockData) {
      scenario.mockData = {};
    }

    for (const [propName, value] of Object.entries(realProps)) {
      if (propName in scenario.props || propName in scenario.conditions) {
        continue;
      }

      const field = sidecar.propSchema[propName];

      if (field) {
        scenario.props[propName] = value;
        dirty = true;
      } else {
        scenario.mockData[propName] = value;
        dirty = true;
      }
    }
  }

  return dirty;
}
