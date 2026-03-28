import { describe, it, expect, vi } from "vitest";

vi.mock("vscode", async () => import("./__mocks__/vscode.js"));

import { buildVariantGenerationMessage } from "../canvas.js";
import { getCanvasHtml } from "../canvas-html.js";
import { getComponentCanvasHtml } from "../component-canvas-html.js";

describe("buildVariantGenerationMessage", () => {
  it("returns undefined when there are no generation warnings", () => {
    expect(buildVariantGenerationMessage("Button", 2, 2, [])).toBeUndefined();
  });

  it("summarizes partial generation failures with scenario details", () => {
    const message = buildVariantGenerationMessage("Button", 2, 3, [
      "disabled: missing captured props",
      "loading: renderer crashed",
      "compact: timeout",
      "ghost: extra warning",
    ]);

    expect(message).toContain("Generated 2/3 variants for Button. 4 scenario(s) failed.");
    expect(message).toContain("disabled: missing captured props");
    expect(message).toContain("loading: renderer crashed");
    expect(message).toContain("compact: timeout");
    expect(message).not.toContain("ghost: extra warning");
  });
});

describe("getCanvasHtml", () => {
  it("marks design metadata dirty after edits and falls back until re-normalized", () => {
    const html = getCanvasHtml();

    expect(html).toContain("let designStateDirty = false;");
    expect(html).toContain("designStateDirty = true;");
    expect(html).toContain("if (designState && !designStateDirty)");
    expect(html).toContain("designStateDirty = false;");
    expect(html).toContain('data-toggle="warnings"');
    expect(html).toContain('data-toggle="placeholders"');
    expect(html).toContain('data-toggle="raw-labels"');
  });
});

describe("getComponentCanvasHtml", () => {
  it("uses canvasDoc tokens instead of a hardcoded token map and removes fake panel controls", () => {
    const html = getComponentCanvasHtml(
      {
        componentId: "Card",
        filePath: "src/Card.tsx",
        propSchema: {},
        variantDrivers: [],
        variants: [],
        axisConfig: { xAxis: null, yAxis: null, additional: [] },
        tokens: [{ name: "--color-brand", value: "#2563eb", category: "color", source: "css-custom-property", filePath: "src/styles.css" }],
      },
      [],
      "http://localhost:5173",
    );

    expect(html).toContain("const canvasTokenList = Array.isArray(canvasDoc.tokens) ? canvasDoc.tokens : [];");
    expect(html).toContain("function tokensByCategory(category)");
    expect(html).toContain('data-toggle="warnings"');
    expect(html).toContain('data-toggle="placeholders"');
    expect(html).toContain('data-toggle="raw-labels"');
    expect(html).toContain("selection-confidence");
    expect(html).not.toContain("Border box");
    expect(html).not.toContain("Linear");
    expect(html).not.toContain("Radial");
    expect(html).not.toContain("Distribute");
    expect(html).not.toContain("Export<span");
    expect(html).toContain('id="selection-confidence"');
    expect(html).toContain('id="save-variant-btn"');
    expect(html).toContain('id="save-as-new-variant-btn"');
    expect(html).not.toContain('id="variant-count-badge"');
    expect(html).not.toContain('id="add-variant-btn"');
    expect(html).not.toContain('id="add-state-btn"');
    expect(html).not.toContain('id="duplicate-variant-btn"');
    expect(html).not.toContain('id="rename-variant-btn"');
    expect(html).not.toContain('id="delete-variant-btn"');
    expect(html).toContain('.variant-cell.selected .variant-actions');
    expect(html).toContain('const chipKinds = ["chart","icon","component"];');
    expect(html).toContain('(!node.children || node.children.length === 0)');
    expect(html).toContain('data-toggle="warnings"');
    expect(html).toContain('data-toggle="placeholders"');
    expect(html).toContain('data-toggle="raw-labels"');
    expect(html).toContain("scheduleAutoRuntimeCapture");
    expect(html).toContain("variant-badge-render-source");
    expect(html).toContain("variant-fidelity-state");
  });

  it("boots the component canvas webview and renders pages, layers, and canvas content", async () => {
    const { JSDOM, VirtualConsole } = require("jsdom") as any;
    const html = getComponentCanvasHtml(
      {
        componentId: "Card",
        filePath: "src/Card.tsx",
        propSchema: {},
        variantDrivers: [],
        variants: [
          {
            scenarioName: "Default",
            mergedProps: {},
            schema: {
              version: "0.1",
              componentId: "Card",
              sourceFile: "src/Card.tsx",
              scenarioName: "Default",
              width: 320,
              height: 120,
              root: {
                id: "root",
                type: "frame",
                layout: "horizontal",
                children: [{ id: "label", type: "text", text: "Hello" }],
              },
            },
            designSchema: {
              version: "0.1",
              componentId: "Card",
              sourceFile: "src/Card.tsx",
              scenarioName: "Default",
              root: {
                id: "root",
                type: "frame",
                semanticName: "Card",
                rawName: "div",
                role: "layout-container",
                confidence: "exact",
                children: [
                  {
                    id: "label",
                    type: "text",
                    semanticName: "Label",
                    rawName: "span",
                    role: "text",
                    confidence: "exact",
                    children: [],
                  },
                ],
              },
            },
            confidence: "defined",
            variantLabel: "Default",
          },
        ],
        axisConfig: { xAxis: null, yAxis: null, additional: [] },
        tokens: [],
      },
      [{ componentId: "Card", sidecarPath: "/tmp/Card.scenario.json" }],
      "http://localhost:5173",
    );

    const startupErrors: string[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", (error: unknown) => {
      const message = String((error as { message?: unknown })?.message ?? error);
      if (!message.includes("Could not load iframe")) {
        startupErrors.push(message);
      }
    });

    const dom = new JSDOM(html, {
      runScripts: "dangerously",
      resources: "usable",
      url: "http://localhost",
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(window: any) {
        window.acquireVsCodeApi = () => ({ postMessage: () => undefined });
        window.confirm = () => true;
        window.prompt = () => null;
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(startupErrors).toEqual([]);
    expect(dom.window.document.getElementById("pages-list")?.children.length).toBeGreaterThan(0);
    expect(dom.window.document.getElementById("layer-tree")?.children.length).toBeGreaterThan(0);
    expect(dom.window.document.getElementById("canvas-root")?.children.length).toBeGreaterThan(0);
  });

  it("renders runtime-backed variants as concrete DOM controls instead of placeholder blocks", async () => {
    const { JSDOM, VirtualConsole } = require("jsdom") as any;
    const html = getComponentCanvasHtml(
      {
        componentId: "ShipmentDrawer",
        filePath: "src/ShipmentDrawer.tsx",
        propSchema: {},
        variantDrivers: [],
        variants: [
          {
            scenarioName: "Default",
            mergedProps: {},
            schemaSource: "runtime",
            fidelityScore: 92,
            schema: {
              version: "0.1",
              componentId: "ShipmentDrawer",
              sourceFile: "src/ShipmentDrawer.tsx",
              scenarioName: "Default",
              width: 360,
              height: 220,
              meta: { schemaSource: "runtime", fidelityScore: 92, fidelityWarnings: [] },
              root: {
                id: "root",
                type: "frame",
                layout: "vertical",
                source: { schemaSource: "runtime", runtimeTag: "section" },
                styleHints: { css: { display: "flex", flexDirection: "column", gap: "12px", backgroundColor: "#ffffff", padding: "16px" } },
                children: [
                  {
                    id: "tab",
                    type: "frame",
                    renderKind: "button",
                    source: { schemaSource: "runtime", runtimeTag: "button", runtimeRole: "tab" },
                    styleHints: { css: { borderBottom: "2px solid #334155", padding: "8px 12px" }, runtimeTextContent: "Overview" },
                    children: [{ id: "tab-text", type: "text", text: "Overview", source: { schemaSource: "runtime", runtimeTag: "span", textSource: "runtime" } }],
                  },
                  {
                    id: "input",
                    type: "frame",
                    renderKind: "input",
                    source: { schemaSource: "runtime", runtimeTag: "input" },
                    styleHints: {
                      css: { border: "1px solid #cbd5e1", borderRadius: "12px", padding: "10px 14px" },
                      runtimeValue: "4927574",
                      runtimePlaceholder: "Enter AWB number",
                      runtimeInputType: "text",
                    },
                    children: [],
                  },
                ],
              },
            },
            designSchema: {
              version: "0.1",
              componentId: "ShipmentDrawer",
              sourceFile: "src/ShipmentDrawer.tsx",
              scenarioName: "Default",
              root: {
                id: "root",
                type: "frame",
                semanticName: "Shipment Drawer",
                role: "layout-container",
                confidence: "exact",
                children: [],
              },
            },
            confidence: "defined",
            variantLabel: "Default",
          },
        ],
        axisConfig: { xAxis: null, yAxis: null, additional: [] },
        tokens: [],
      },
      [{ componentId: "ShipmentDrawer", sidecarPath: "/tmp/ShipmentDrawer.scenario.json" }],
      "http://localhost:5173",
    );

    const startupErrors: string[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", (error: unknown) => {
      const message = String((error as { message?: unknown })?.message ?? error);
      if (!message.includes("Could not load iframe")) startupErrors.push(message);
    });

    const dom = new JSDOM(html, {
      runScripts: "dangerously",
      resources: "usable",
      url: "http://localhost",
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(window: any) {
        window.acquireVsCodeApi = () => ({ postMessage: () => undefined });
        window.confirm = () => true;
        window.prompt = () => null;
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(startupErrors).toEqual([]);
    expect(dom.window.document.querySelector(".variant-artboard button[role='tab']")?.textContent).toContain("Overview");
    expect(((dom.window.document.querySelector(".variant-artboard input") as { value?: string } | null)?.value)).toBe("4927574");
    expect(dom.window.document.querySelectorAll(".variant-artboard .placeholder-chip").length).toBe(0);
  });
});
