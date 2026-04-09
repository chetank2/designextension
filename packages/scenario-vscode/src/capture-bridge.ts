import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import type { ComponentScenarioFile, PropSchema } from "scenario-core";
import { getWorkspaceRoot, loadJsonFile, writeGeneratedSidecar } from "./scanner.js";
import { saveRuntimeCaptureArtifact, saveRuntimeCaptureErrorArtifact } from "./runtime-capture.js";
import type { RuntimeCaptureArtifact, RuntimeCaptureErrorArtifact } from "./types.js";

const CAPTURE_BRIDGE_FILE = path.join(".scenario", "live-preview", "capture-bridge.js");

export interface CaptureTarget {
  sidecarPath?: string;
  scenarioName?: string;
  componentId?: string;
}

export interface RuntimeCaptureSaveResult {
  ok: boolean;
  path?: string;
  failure?: RuntimeCaptureErrorArtifact["failure"];
  message?: string;
}

export function normalizeCapturedComponentName(name: string): string {
  return name
    .replace(/\bMemo\((.+)\)/g, "$1")
    .replace(/\bForwardRef\((.+)\)/g, "$1")
    .replace(/\bwith[A-Z][A-Za-z0-9_]*\((.+)\)/g, "$1")
    .replace(/\bConnect\((.+)\)/g, "$1")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toLowerCase();
}

export function matchCapturedComponentName(
  componentIds: string[],
  capturedName: string,
): string | undefined {
  if (componentIds.includes(capturedName)) return capturedName;
  const normalizedCaptured = normalizeCapturedComponentName(capturedName);
  if (!normalizedCaptured) return undefined;

  const normalizedIds = componentIds
    .map((id) => ({ id, normalized: normalizeCapturedComponentName(id) }))
    .filter((entry) => entry.normalized.length > 0);

  const exact = normalizedIds.find((entry) => entry.normalized === normalizedCaptured);
  if (exact) return exact.id;

  const fuzzy = normalizedIds
    .filter((entry) =>
      normalizedCaptured.includes(entry.normalized) || entry.normalized.includes(normalizedCaptured),
    )
    .sort((a, b) => b.normalized.length - a.normalized.length)[0];

  return fuzzy?.id;
}

// ---------------------------------------------------------------------------
// Bridge JS source (plain JS, runs in the browser)
// ---------------------------------------------------------------------------

export function buildCaptureBridgeSource(componentIds: string[]): string {
  const filterSet = JSON.stringify(componentIds);

  return `// scenario-tools runtime capture bridge — auto-generated, do not edit
(function scenarioCaptureBridge() {
  "use strict";

  var KNOWN = new Set(${filterSet});
  var NORMALIZED_KNOWN = {};
  Array.from(KNOWN).forEach(function(name) {
    var normalized = normalizeName(name);
    if (normalized && !NORMALIZED_KNOWN[normalized]) NORMALIZED_KNOWN[normalized] = name;
  });

  var PROVIDER_RE = /Provider$|^(Strict|Fragment|Suspense|ErrorBoundary|StrictMode)$/;
  var PROVIDER_NAMES = new Set([
    "ThemeModeProvider", "QueryClientProvider", "AuthProvider",
    "RouterProvider", "BrowserRouter", "MemoryRouter",
    "StoreProvider", "IntlProvider", "I18nextProvider",
  ]);
  var WRAPPER_PROPS = new Set(["children", "theme", "value", "store", "client"]);

  var captured = {};
  var MAX_PER_COMPONENT = 5;
  var MAX_RUNTIME_NODES = 800;

  function normalizeName(name) {
    return String(name || "")
      .replace(/\\bMemo\\((.+)\\)/g, "$1")
      .replace(/\\bForwardRef\\((.+)\\)/g, "$1")
      .replace(/\\bwith[A-Z][A-Za-z0-9_]*\\((.+)\\)/g, "$1")
      .replace(/\\bConnect\\((.+)\\)/g, "$1")
      .replace(/[^a-zA-Z0-9]+/g, "")
      .toLowerCase();
  }

  function resolveKnownName(name) {
    if (!name) return "";
    if (KNOWN.has(name)) return name;
    var normalized = normalizeName(name);
    if (!normalized) return "";
    if (NORMALIZED_KNOWN[normalized]) return NORMALIZED_KNOWN[normalized];
    var keys = Object.keys(NORMALIZED_KNOWN);
    keys.sort(function(a, b) { return b.length - a.length; });
    for (var i = 0; i < keys.length; i++) {
      var candidate = keys[i];
      if (normalized.indexOf(candidate) !== -1 || candidate.indexOf(normalized) !== -1) {
        return NORMALIZED_KNOWN[candidate];
      }
    }
    return "";
  }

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
    var resolvedName = resolveKnownName(name);
    if (!resolvedName) return;
    if (!isVisual(name, props)) return;
    var list = captured[resolvedName] || [];
    if (list.length >= MAX_PER_COMPONENT) return;
    var clean = sanitize(props);
    if (Object.keys(clean).length === 0) return;
    list.push({ props: clean, capturedAt: new Date().toISOString() });
    captured[resolvedName] = list;
  }

  function seedFromPreviewHarness() {
    try {
      var seeded = window.__SCENARIO_PREVIEW_PROPS__;
      if (!seeded || !seeded.componentId || !seeded.props) return;
      record(String(seeded.componentId), seeded.props);
    } catch (e) {
      console.warn("[scenario-capture] preview prop seed error:", e);
    }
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

  function inferSemanticKind(el) {
    var tag = (el.tagName || "").toLowerCase();
    var role = el.getAttribute("role") || "";
    if (role === "tablist") return "tablist";
    if (role === "tab" || tag === "button" && el.getAttribute("aria-selected") != null) return "tab";
    if (role === "alert" || role === "status") return "alert";
    if (tag === "input") return "input";
    if (tag === "textarea") return "textarea";
    if (tag === "select") return "select";
    if (tag === "table") return "table";
    if (tag === "tr") return "row";
    if (tag === "th") return "header-cell";
    if (tag === "td") return "cell";
    if (tag === "svg" || role === "img") return "icon";
    var cls = ((el.className && String(el.className)) || "").toLowerCase();
    if (/badge|chip|pill|status/.test(cls)) return "badge";
    return undefined;
  }

  function readStyles(style) {
    return {
      display: style.display,
      position: style.position,
      flexDirection: style.flexDirection,
      flexWrap: style.flexWrap,
      justifyContent: style.justifyContent,
      alignItems: style.alignItems,
      gridTemplateColumns: style.gridTemplateColumns,
      gridTemplateRows: style.gridTemplateRows,
      gap: style.gap,
      rowGap: style.rowGap,
      columnGap: style.columnGap,
      paddingTop: style.paddingTop,
      paddingRight: style.paddingRight,
      paddingBottom: style.paddingBottom,
      paddingLeft: style.paddingLeft,
      marginTop: style.marginTop,
      marginRight: style.marginRight,
      marginBottom: style.marginBottom,
      marginLeft: style.marginLeft,
      borderRadius: style.borderRadius,
      border: style.border,
      borderTop: style.borderTop,
      borderRight: style.borderRight,
      borderBottom: style.borderBottom,
      borderLeft: style.borderLeft,
      backgroundColor: style.backgroundColor,
      color: style.color,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      fontFamily: style.fontFamily,
      textAlign: style.textAlign,
      boxShadow: style.boxShadow,
      opacity: style.opacity,
      textDecoration: style.textDecoration,
      textTransform: style.textTransform,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
      wordBreak: style.wordBreak,
      fontStyle: style.fontStyle,
      backgroundImage: style.backgroundImage,
      backgroundSize: style.backgroundSize,
      backgroundPosition: style.backgroundPosition,
      backgroundRepeat: style.backgroundRepeat,
      borderTopLeftRadius: style.borderTopLeftRadius,
      borderTopRightRadius: style.borderTopRightRadius,
      borderBottomLeftRadius: style.borderBottomLeftRadius,
      borderBottomRightRadius: style.borderBottomRightRadius,
      overflow: style.overflow,
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      width: style.width,
      height: style.height,
      minWidth: style.minWidth,
      maxWidth: style.maxWidth,
      minHeight: style.minHeight,
      maxHeight: style.maxHeight,
      flexGrow: style.flexGrow,
      flexShrink: style.flexShrink,
      flexBasis: style.flexBasis,
      alignSelf: style.alignSelf,
      justifySelf: style.justifySelf,
      gridColumn: style.gridColumn,
      gridRow: style.gridRow,
      gridAutoFlow: style.gridAutoFlow,
      gridAutoColumns: style.gridAutoColumns,
      filter: style.filter,
      backdropFilter: style.backdropFilter,
      mixBlendMode: style.mixBlendMode,
      transform: style.transform,
      transformOrigin: style.transformOrigin,
      transition: style.transition,
      cursor: style.cursor,
      pointerEvents: style.pointerEvents,
      outline: style.outline,
      outlineOffset: style.outlineOffset,
      top: style.top,
      left: style.left,
      zIndex: style.zIndex,
      visibility: style.visibility,
      objectFit: style.objectFit
    };
  }

  function visibleText(el) {
    var text = (el.innerText || el.textContent || "").trim();
    if (!text) return "";
    return text.length > 240 ? text.slice(0, 240) : text;
  }

  function scoreRuntimeRoot(el) {
    if (!el || !(el instanceof Element)) return -1;
    var style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return -1;
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    var area = rect.width * rect.height;
    var textLen = ((el.innerText || el.textContent || "").trim().length);
    var interactive = el.querySelectorAll("button, input, textarea, select, [role='tab'], [role='dialog'], table").length;
    var portalBias = el.matches("[role='dialog'], [aria-modal='true'], [data-radix-portal] *, [data-headlessui-portal] *, [class*='drawer'], [class*='modal']") ? 500000 : 0;
    return portalBias + area + (interactive * 4000) + (Math.min(textLen, 600) * 20);
  }

  function pickRuntimeRoots() {
    var candidates = [];
    var seen = new Set();
    var selectors = [
      "[data-scenario-preview-root='true']",
      "[role='dialog'][aria-modal='true']",
      "[role='dialog']",
      "[aria-modal='true']",
      "[data-radix-portal] > *",
      "[data-headlessui-portal] > *",
      "[class*='drawer']",
      "[class*='modal']"
    ];
    selectors.forEach(function(selector) {
      document.querySelectorAll(selector).forEach(function(node) {
        if (node instanceof Element && !seen.has(node)) {
          seen.add(node);
          candidates.push(node);
        }
      });
    });
    var root = document.getElementById("root");
    if (root && root.firstElementChild && !seen.has(root.firstElementChild)) {
      seen.add(root.firstElementChild);
      candidates.push(root.firstElementChild);
    }
    if (root && !seen.has(root)) {
      seen.add(root);
      candidates.push(root);
    }
    if (document.body && !seen.has(document.body)) {
      seen.add(document.body);
      candidates.push(document.body);
    }
    if (candidates.length === 0) {
      return { main: document.body || document.documentElement, portals: [] };
    }
    candidates.sort(function(a, b) { return scoreRuntimeRoot(b) - scoreRuntimeRoot(a); });
    var mainRoot = candidates[0];

    // Scan document.body direct children for portal content outside the main root
    var portalSelectors = "[data-radix-portal], [role='dialog'], [role='alertdialog'], .MuiModal-root, [data-portal]";
    var portals = [];
    var portalSeen = new Set();
    portalSeen.add(mainRoot);
    if (document.body) {
      Array.prototype.forEach.call(document.body.children, function(child) {
        if (!(child instanceof Element)) return;
        if (portalSeen.has(child)) return;
        // Check if this child IS the main root or contains/is contained by it
        if (child.contains(mainRoot) || mainRoot.contains(child)) return;
        var isPortal = false;
        try {
          isPortal = child.matches(portalSelectors) || child.querySelector(portalSelectors) != null;
        } catch (e) {}
        if (!isPortal) {
          // Check for position fixed/absolute as a fallback signal
          try {
            var cs = window.getComputedStyle(child);
            if (cs.position === "fixed" || cs.position === "absolute") isPortal = true;
          } catch (e) {}
        }
        if (isPortal) {
          portalSeen.add(child);
          portals.push(child);
        }
      });
    }
    return { main: mainRoot, portals: portals };
  }

  function serializeRuntimeNode(el, state) {
    if (!el || state.count >= MAX_RUNTIME_NODES) return null;
    if (!(el instanceof Element)) return null;
    var style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return null;
    var rect = el.getBoundingClientRect();
    state.count++;
    var attrs = {};
    ["aria-label", "aria-selected", "aria-expanded", "aria-disabled", "placeholder", "src", "alt", "type"].forEach(function(name) {
      var value = el.getAttribute(name);
      if (value != null) attrs[name] = value;
    });
    var children = [];
    Array.prototype.forEach.call(el.children || [], function(child) {
      var mapped = serializeRuntimeNode(child, state);
      if (mapped) children.push(mapped);
    });
    return {
      id: "runtime-" + state.count,
      tagName: (el.tagName || "div").toLowerCase(),
      role: el.getAttribute("role") || undefined,
      componentName: el.getAttribute("data-component") || undefined,
      className: typeof el.className === "string" ? el.className : undefined,
      text: visibleText(el),
      value: "value" in el && typeof el.value === "string" ? el.value : undefined,
      placeholder: "placeholder" in el && typeof el.placeholder === "string" ? el.placeholder : undefined,
      disabled: !!el.disabled,
      checked: !!el.checked,
      selected: el.getAttribute("aria-selected") === "true" || !!el.selected,
      expanded: el.getAttribute("aria-expanded") === "true",
      hidden: false,
      attrs: attrs,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      styles: readStyles(style),
      semantic: {
        kind: inferSemanticKind(el),
        tableRole: ["table","thead","tbody","tr","th","td"].includes((el.tagName || "").toLowerCase()) ? (el.tagName || "").toLowerCase() : undefined
      },
      children: children
    };
  }

  var MAIN_ROOT_BUDGET = 500;
  var PORTAL_BUDGET = 150;

  function captureRuntime() {
    try {
      seedFromPreviewHarness();
      var roots = pickRuntimeRoots();
      if (!roots.main) return null;

      // If the main root has zero dimensions (common for modal/portal components),
      // look for the actual visible content elsewhere in the DOM
      var mainRect = roots.main.getBoundingClientRect ? roots.main.getBoundingClientRect() : { width: 0, height: 0 };
      if (mainRect.width === 0 && mainRect.height === 0) {
        // Try portal roots first
        if (roots.portals.length > 0) {
          var bestPortal = roots.portals[0];
          for (var pi = 0; pi < roots.portals.length; pi++) {
            var pr = roots.portals[pi].getBoundingClientRect();
            if (pr.width > 0 && pr.height > 0) { bestPortal = roots.portals[pi]; break; }
          }
          roots.main = bestPortal;
          roots.portals = [];
        } else {
          // Search for any visible dialog/modal in the entire document
          var dialogCandidates = document.querySelectorAll("[role='dialog'], [aria-modal='true'], [data-radix-portal], [class*='modal'], [class*='drawer']");
          for (var di = 0; di < dialogCandidates.length; di++) {
            var dr = dialogCandidates[di].getBoundingClientRect();
            if (dr.width > 50 && dr.height > 50) {
              roots.main = dialogCandidates[di];
              roots.portals = [];
              break;
            }
          }
        }
      }

      var mainState = { count: 0 };
      var savedMax = MAX_RUNTIME_NODES;
      MAX_RUNTIME_NODES = MAIN_ROOT_BUDGET;
      var serialized = serializeRuntimeNode(roots.main, mainState);
      MAX_RUNTIME_NODES = savedMax;
      if (!serialized) return null;

      var warnings = [];
      if (mainState.count >= MAIN_ROOT_BUDGET) {
        warnings.push("Main root capture truncated at node limit.");
      }

      // Capture portal roots and merge as children of the main root
      for (var p = 0; p < roots.portals.length; p++) {
        var portalState = { count: 0 };
        MAX_RUNTIME_NODES = PORTAL_BUDGET;
        var portalSerialized = serializeRuntimeNode(roots.portals[p], portalState);
        MAX_RUNTIME_NODES = savedMax;
        if (portalSerialized) {
          portalSerialized.attrs = portalSerialized.attrs || {};
          portalSerialized.attrs["data-scenario-portal"] = "true";
          serialized.children.push(portalSerialized);
          if (portalState.count >= PORTAL_BUDGET) {
            warnings.push("Portal capture truncated at node limit.");
          }
        }
      }

      // Compute viewport from the actual captured root dimensions if window dimensions are zero
      var vw = window.innerWidth || document.documentElement.clientWidth || 0;
      var vh = window.innerHeight || document.documentElement.clientHeight || 0;
      if (vw === 0 && serialized.rect) { vw = Math.round(serialized.rect.width || 0); }
      if (vh === 0 && serialized.rect) { vh = Math.round(serialized.rect.height || 0); }

      return {
        generatedAt: new Date().toISOString(),
        sourceUrl: String(window.location.href || ""),
        viewport: { width: vw, height: vh },
        root: serialized,
        warnings: warnings.length > 0 ? warnings : []
      };
    } catch (e) {
      console.warn("[scenario-capture] runtime capture error:", e);
      return { generatedAt: new Date().toISOString(), warnings: ["Runtime capture failed."], root: null };
    }
  }

  var timer = null;
  function scheduleCapture() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function() {
      seedFromPreviewHarness();
      captureFromDOM();
    }, 1500);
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
    getRuntime: function() { return JSON.parse(JSON.stringify(captureRuntime())); },
    getComponent: function(name) {
      var entries = captured[name];
      return entries ? JSON.parse(JSON.stringify(entries)) : null;
    },
    list: function() { return Object.keys(captured); },
    clear: function() { captured = {}; },
  };

  function waitForSettle(callback) {
    var lastCount = document.querySelectorAll('*').length;
    var checks = 0;
    var interval = setInterval(function() {
      var currentCount = document.querySelectorAll('*').length;
      checks++;
      if (currentCount === lastCount || checks > 10) {
        clearInterval(interval);
        callback();
      }
      lastCount = currentCount;
    }, 200);
  }

  // postMessage bridge — parent window (VS Code webview) can request captures
  window.addEventListener("message", function(event) {
    if (!event.data) return;
    // Re-announce readiness on ping (handles race where ready signal was missed)
    if (event.data.type === "scenario-bridge-ping") {
      try {
        (window.parent || window).postMessage({ type: "scenario-bridge-ready" }, "*");
      } catch (e) {}
      return;
    }
    if (event.data.type !== "scenario-capture-request") return;
    var requestId = typeof event.data.requestId === "string" ? event.data.requestId : undefined;
    waitForSettle(function() {
      seedFromPreviewHarness();
      captureFromDOM();
      var payload = JSON.parse(JSON.stringify(captured));
      var runtimePayload = captureRuntime();
      var target = event.source || window.parent;
      try {
        target.postMessage({
          type: "scenario-capture-response",
          requestId: requestId,
          captured: payload,
          runtimeCapture: runtimePayload
        }, "*");
      } catch (e) {
        console.warn("[scenario-capture] postMessage reply failed:", e);
      }
    });
  });

  try {
    (window.parent || window).postMessage({ type: "scenario-bridge-ready" }, "*");
  } catch (e) {
    console.warn("[scenario-capture] ready handshake failed:", e);
  }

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

export async function saveRuntimeCaptureFromMessage(
  runtimeCapture: Omit<RuntimeCaptureArtifact, "componentId" | "scenarioName">,
  target: CaptureTarget,
  requestId?: string,
): Promise<RuntimeCaptureSaveResult> {
  const workspaceRoot = await getWorkspaceRoot();
  const componentId = target.componentId;
  const scenarioName = target.scenarioName;
  const buildFailure = async (
    failure: RuntimeCaptureErrorArtifact["failure"],
    message: string,
  ): Promise<RuntimeCaptureSaveResult> => {
    if (componentId && scenarioName) {
      await saveRuntimeCaptureErrorArtifact(workspaceRoot, {
        generatedAt: new Date().toISOString(),
        componentId,
        scenarioName,
        failure,
        message,
        requestId,
        sourceUrl: runtimeCapture.sourceUrl,
      });
    }
    return { ok: false, failure, message };
  };

  if (!componentId) {
    return buildFailure("missing-component", "Runtime capture could not be saved because the component id was missing.");
  }
  if (!scenarioName) {
    return buildFailure("missing-scenario", "Runtime capture could not be saved because the scenario name was missing.");
  }
  if (!runtimeCapture.root) {
    return buildFailure("missing-root", "Runtime capture completed without a serializable DOM root.");
  }

  try {
    const outputPath = await saveRuntimeCaptureArtifact(workspaceRoot, {
      ...runtimeCapture,
      componentId,
      scenarioName,
    } as RuntimeCaptureArtifact);
    return { ok: true, path: outputPath };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return buildFailure("save-failed", `Runtime capture could not be written: ${message}`);
  }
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
  propSchema?: PropSchema,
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

      const field = (propSchema ?? sidecar.propSchema)[propName];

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
