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
  });
});
