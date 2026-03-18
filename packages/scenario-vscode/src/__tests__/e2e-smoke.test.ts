import { describe, it, expect, vi } from "vitest";

vi.mock("vscode", async () => import("./__mocks__/vscode.js"));

import { buildVariantGenerationMessage } from "../canvas.js";
import { getComponentCanvasHtml } from "../component-canvas-html.js";
import {
  computeDesignOverrides,
  applyDesignOverridesToSchema,
} from "../variant-overrides.js";
import {
  assessNormalizationReliability,
  assessRendererReliability,
} from "../reliability.js";
import { normalizeSchema } from "ui-schema";
import type { ComponentCanvasDocument, DesignToken } from "../types.js";
import type { UISchemaDocument } from "ui-schema";
import {
  buildSchema,
  buildPassingSchema,
  buildAdvancedGridSchema,
  buildSimpleGridSchema,
  buildComplexPaintSchema,
} from "./helpers/schema-builders.js";

/* ── Fixture builders ── */

function makeToken(overrides?: Partial<DesignToken>): DesignToken {
  return {
    name: "--color-brand",
    value: "#2563eb",
    category: "color",
    source: "css-custom-property",
    filePath: "src/styles.css",
    ...overrides,
  };
}

function makeVariantSchema(
  scenarioName: string,
  textContent: string,
  nodeIdPrefix: string,
): UISchemaDocument {
  return buildSchema(
    {
      type: "frame",
      id: `${nodeIdPrefix}-root`,
      layout: "horizontal",
      children: [
        {
          type: "text",
          id: `${nodeIdPrefix}-label`,
          text: textContent,
          color: "#000000",
          fontFamily: "Inter",
          fontSize: 14,
        },
      ],
    },
    { scenarioName, componentId: "TestComponent", sourceFile: "src/TestComponent.tsx" },
  );
}

function makeCanvasDoc(overrides?: Partial<ComponentCanvasDocument>): ComponentCanvasDocument {
  return {
    componentId: "Button",
    filePath: "src/Button.tsx",
    propSchema: { variant: { type: "enum", values: ["primary", "secondary"] } },
    variantDrivers: ["variant"],
    variants: [
      {
        scenarioName: "primary",
        mergedProps: { variant: "primary" },
        schema: makeVariantSchema("primary", "Click me", "btn-p"),
        confidence: "defined",
        variantLabel: "Primary",
      },
      {
        scenarioName: "secondary",
        mergedProps: { variant: "secondary" },
        schema: makeVariantSchema("secondary", "Cancel", "btn-s"),
        confidence: "partial",
      },
    ],
    axisConfig: { xAxis: { property: "variant", values: ["primary", "secondary"] }, yAxis: null, additional: [] },
    tokens: [
      makeToken(),
      makeToken({ name: "--spacing-md", value: "16px", category: "spacing" }),
    ],
    ...overrides,
  };
}

const PREVIEW_URL = "http://localhost:5173";

/* ══════════════════════════════════════════════════════════════════
   1) Open Component Flow
   ══════════════════════════════════════════════════════════════════ */

describe("Open Component Flow", () => {
  it("generates valid HTML for a single-variant component", () => {
    const doc = makeCanvasDoc({
      variants: [
        {
          scenarioName: "default",
          mergedProps: {},
          schema: makeVariantSchema("default", "Solo", "solo"),
          confidence: "defined",
        },
      ],
    });
    const html = getComponentCanvasHtml(doc, [], PREVIEW_URL);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Component Canvas: Button");
    expect(html).toContain("Solo");
  });

  it("generates valid HTML for a multi-variant component (3+)", () => {
    const doc = makeCanvasDoc({
      variants: [
        { scenarioName: "a", mergedProps: {}, schema: makeVariantSchema("a", "A", "v-a"), confidence: "defined" },
        { scenarioName: "b", mergedProps: {}, schema: makeVariantSchema("b", "B", "v-b"), confidence: "defined" },
        { scenarioName: "c", mergedProps: {}, schema: makeVariantSchema("c", "C", "v-c"), confidence: "partial" },
      ],
    });
    const html = getComponentCanvasHtml(doc, [], PREVIEW_URL);
    expect(html).toContain("<!DOCTYPE html>");
    // All three scenario names should be embedded in the JSON
    expect(html).toContain('"scenarioName":"a"');
    expect(html).toContain('"scenarioName":"b"');
    expect(html).toContain('"scenarioName":"c"');
  });

  it("generates valid HTML for a component with no variants (empty)", () => {
    const doc = makeCanvasDoc({ variants: [] });
    const html = getComponentCanvasHtml(doc, [], PREVIEW_URL);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Component Canvas: Button");
  });

  it("generates HTML containing design tokens", () => {
    const tokens: DesignToken[] = [
      makeToken({ name: "--radius-lg", value: "12px", category: "radius" }),
      makeToken({ name: "--shadow-sm", value: "0 1px 2px rgba(0,0,0,.1)", category: "shadow" }),
    ];
    const doc = makeCanvasDoc({ tokens });
    const html = getComponentCanvasHtml(doc, [], PREVIEW_URL);
    expect(html).toContain("--radius-lg");
    expect(html).toContain("--shadow-sm");
  });

  it("generates HTML for a component with generation warnings", () => {
    const doc = makeCanvasDoc({
      generationWarnings: ["disabled: timeout", "loading: renderer crash"],
    });
    const html = getComponentCanvasHtml(doc, [], PREVIEW_URL);
    expect(html).toContain("<!DOCTYPE html>");
    // Warnings are embedded in the canvasDoc JSON
    expect(html).toContain("disabled: timeout");
    expect(html).toContain("loading: renderer crash");
  });
});

/* ══════════════════════════════════════════════════════════════════
   2) Variant Mutation Flow
   ══════════════════════════════════════════════════════════════════ */

describe("Variant Mutation Flow", () => {
  it("computes overrides when schema fields change", () => {
    const original = makeVariantSchema("default", "Original", "n");
    const edited = structuredClone(original);
    // Change the text node's text content
    if (edited.root.type === "frame") {
      const textNode = edited.root.children[0] as unknown as { text: string; color: string };
      textNode.text = "Modified";
      textNode.color = "#ff0000";
    }
    const overrides = computeDesignOverrides(original, edited);
    expect(overrides).toBeDefined();
    expect(overrides!.nodes["n-label"]).toBeDefined();
    expect(overrides!.nodes["n-label"].text).toBe("Modified");
    expect(overrides!.nodes["n-label"].color).toBe("#ff0000");
  });

  it("applies overrides and recomputes to verify round-trip persistence", () => {
    const original = makeVariantSchema("default", "Original", "n");
    const edited = structuredClone(original);
    if (edited.root.type === "frame") {
      const textNode = edited.root.children[0] as unknown as { fontSize: number };
      textNode.fontSize = 24;
    }
    // Compute overrides from the edit
    const overrides = computeDesignOverrides(original, edited);
    expect(overrides).toBeDefined();

    // Simulate save + reload: apply the overrides to the original schema
    const reloaded = applyDesignOverridesToSchema(original, overrides);
    if (reloaded.root.type === "frame") {
      const textNode = reloaded.root.children[0] as unknown as { fontSize: number };
      expect(textNode.fontSize).toBe(24);
    }

    // Re-computing overrides between the newly-applied schema and the edit should yield nothing
    const secondOverrides = computeDesignOverrides(reloaded, edited);
    expect(secondOverrides).toBeUndefined();
  });

  it("returns undefined for empty overrides (no-op)", () => {
    const original = makeVariantSchema("default", "Same", "n");
    const identical = structuredClone(original);
    const overrides = computeDesignOverrides(original, identical);
    expect(overrides).toBeUndefined();
  });

  it("applies overrides to nested nodes (deep changes)", () => {
    const schema = buildSchema(
      {
        type: "frame",
        id: "outer",
        layout: "vertical",
        children: [
          {
            type: "frame",
            id: "inner",
            layout: "horizontal",
            children: [
              { type: "text", id: "deep-text", text: "Deep", color: "#000", fontFamily: "Inter", fontSize: 12 },
            ],
          },
        ],
      },
    );
    const edited = structuredClone(schema);
    // Navigate to deep text and change it
    if (edited.root.type === "frame") {
      const innerFrame = edited.root.children[0];
      if (innerFrame.type === "frame") {
        const deepText = innerFrame.children[0] as unknown as { text: string; fontWeight: number };
        deepText.text = "DeepModified";
        deepText.fontWeight = 700;
      }
    }
    const overrides = computeDesignOverrides(schema, edited);
    expect(overrides).toBeDefined();
    expect(overrides!.nodes["deep-text"]).toBeDefined();
    expect(overrides!.nodes["deep-text"].text).toBe("DeepModified");
    expect(overrides!.nodes["deep-text"].fontWeight).toBe(700);

    // Apply and verify
    const result = applyDesignOverridesToSchema(schema, overrides);
    if (result.root.type === "frame") {
      const innerFrame = result.root.children[0];
      if (innerFrame.type === "frame") {
        const deepText = innerFrame.children[0] as unknown as { text: string; fontWeight: number };
        expect(deepText.text).toBe("DeepModified");
        expect(deepText.fontWeight).toBe(700);
      }
    }
  });
});

/* ══════════════════════════════════════════════════════════════════
   3) Page Switch Flow
   ══════════════════════════════════════════════════════════════════ */

describe("Page Switch Flow", () => {
  it("produces different HTML for different components", () => {
    const docA = makeCanvasDoc({ componentId: "Button", filePath: "src/Button.tsx" });
    const docB = makeCanvasDoc({
      componentId: "Card",
      filePath: "src/Card.tsx",
      variants: [
        { scenarioName: "default", mergedProps: {}, schema: makeVariantSchema("default", "Card body", "card"), confidence: "defined" },
        { scenarioName: "expanded", mergedProps: { expanded: true }, schema: makeVariantSchema("expanded", "Expanded card", "card-e"), confidence: "partial" },
        { scenarioName: "compact", mergedProps: { compact: true }, schema: makeVariantSchema("compact", "Compact card", "card-c"), confidence: "inferred" },
      ],
      tokens: [makeToken({ name: "--card-radius", value: "8px", category: "radius" })],
    });

    const htmlA = getComponentCanvasHtml(docA, [], PREVIEW_URL);
    const htmlB = getComponentCanvasHtml(docB, [], PREVIEW_URL);

    expect(htmlA).toContain("Component Canvas: Button");
    expect(htmlB).toContain("Component Canvas: Card");
    expect(htmlA).not.toContain("Component Canvas: Card");
    expect(htmlB).not.toContain("Component Canvas: Button");
  });

  it("variant count reflects the new component", () => {
    const docA = makeCanvasDoc(); // 2 variants
    const docB = makeCanvasDoc({
      componentId: "Card",
      filePath: "src/Card.tsx",
      variants: [
        { scenarioName: "a", mergedProps: {}, schema: makeVariantSchema("a", "A", "c-a"), confidence: "defined" },
        { scenarioName: "b", mergedProps: {}, schema: makeVariantSchema("b", "B", "c-b"), confidence: "defined" },
        { scenarioName: "c", mergedProps: {}, schema: makeVariantSchema("c", "C", "c-c"), confidence: "defined" },
      ],
    });

    const htmlA = getComponentCanvasHtml(docA, [], PREVIEW_URL);
    const htmlB = getComponentCanvasHtml(docB, [], PREVIEW_URL);

    // The new doc should have more variant references than the original
    const countA = (htmlA.match(/"scenarioName"/g) || []).length;
    const countB = (htmlB.match(/"scenarioName"/g) || []).length;
    expect(countB).toBeGreaterThan(countA);
  });

  it("tokens from the new component are embedded", () => {
    const docA = makeCanvasDoc({ tokens: [makeToken({ name: "--old-token", value: "1px" })] });
    const docB = makeCanvasDoc({
      componentId: "Card",
      filePath: "src/Card.tsx",
      tokens: [makeToken({ name: "--new-token", value: "2px" })],
    });

    const htmlA = getComponentCanvasHtml(docA, [], PREVIEW_URL);
    const htmlB = getComponentCanvasHtml(docB, [], PREVIEW_URL);

    expect(htmlA).toContain("--old-token");
    expect(htmlA).not.toContain("--new-token");
    expect(htmlB).toContain("--new-token");
    expect(htmlB).not.toContain("--old-token");
  });
});

/* ══════════════════════════════════════════════════════════════════
   4) Save Flow
   ══════════════════════════════════════════════════════════════════ */

describe("Save Flow", () => {
  it("returns undefined with 0 warnings", () => {
    expect(buildVariantGenerationMessage("Button", 3, 3, [])).toBeUndefined();
  });

  it("returns correct message with partial failures", () => {
    const msg = buildVariantGenerationMessage("Card", 2, 4, [
      "hover: renderer crash",
      "disabled: timeout",
    ]);
    expect(msg).toBeDefined();
    expect(msg).toContain("Generated 2/4 variants for Card");
    expect(msg).toContain("2 scenario(s) failed");
    expect(msg).toContain("hover: renderer crash");
    expect(msg).toContain("disabled: timeout");
  });

  it("returns correct message with all failures", () => {
    const msg = buildVariantGenerationMessage("Modal", 0, 3, [
      "default: parse error",
      "open: missing data",
      "closed: timeout",
    ]);
    expect(msg).toBeDefined();
    expect(msg).toContain("Generated 0/3 variants for Modal");
    expect(msg).toContain("3 scenario(s) failed");
  });

  it("truncates warnings to first 3", () => {
    const msg = buildVariantGenerationMessage("Widget", 1, 5, [
      "w1: err",
      "w2: err",
      "w3: err",
      "w4: err",
    ]);
    expect(msg).toContain("w1: err");
    expect(msg).toContain("w2: err");
    expect(msg).toContain("w3: err");
    expect(msg).not.toContain("w4: err");
  });
});

/* ══════════════════════════════════════════════════════════════════
   5) Toolbar State
   ══════════════════════════════════════════════════════════════════ */

describe("Toolbar State", () => {
  it("component ID appears in the HTML title", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    expect(html).toContain("Component Canvas: Button");
  });

  it("zoom controls are present", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    // Zoom fit button or zoom percentage indicator
    expect(html).toContain("zoom");
  });

  it("view mode buttons (Matrix/Strip/Detail) are present", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    expect(html).toContain("Matrix");
    expect(html).toContain("Strip");
    expect(html).toContain("Detail");
  });

  it("toggle buttons (Warnings/Placeholders/Raw Labels) are present", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    expect(html).toContain('data-toggle="warnings"');
    expect(html).toContain('data-toggle="placeholders"');
    expect(html).toContain('data-toggle="raw-labels"');
  });
});

/* ══════════════════════════════════════════════════════════════════
   6) Properties Panel Integration
   ══════════════════════════════════════════════════════════════════ */

describe("Properties Panel Integration", () => {
  it("contains selection-confidence element", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    expect(html).toContain('id="selection-confidence"');
  });

  it("contains save buttons", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    expect(html).toContain('id="save-variant-btn"');
    expect(html).toContain('id="save-as-new-variant-btn"');
  });

  it("contains variant action context menu triggers", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], PREVIEW_URL);
    // Variant actions should be in the cell via a context-menu/action button pattern
    expect(html).toContain(".variant-cell.selected .variant-actions");
  });
});

/* ══════════════════════════════════════════════════════════════════
   7) Reliability Integration
   ══════════════════════════════════════════════════════════════════ */

describe("Reliability Integration", () => {
  it("passing schema yields pass normalization score", () => {
    const schema = buildPassingSchema(3);
    const normalized = normalizeSchema(schema);
    const assessment = assessNormalizationReliability(normalized);
    expect(assessment.status).toBe("pass");
    expect(assessment.reasons).toHaveLength(0);
    expect(assessment.structuredReasons).toHaveLength(0);
  });

  it("advanced grid schema yields partial renderer status", () => {
    const schema = buildAdvancedGridSchema();
    const assessment = assessRendererReliability(schema);
    expect(assessment.status).toBe("partial");
    expect(assessment.reasons.length).toBeGreaterThan(0);
    expect(assessment.structuredReasons.some((r) => r.category === "renderer")).toBe(true);
  });

  it("simple grid schema yields pass renderer status with notes", () => {
    const schema = buildSimpleGridSchema();
    const assessment = assessRendererReliability(schema);
    expect(assessment.status).toBe("pass");
    expect(assessment.notes.length).toBeGreaterThan(0);
  });

  it("complex paint schema yields pass with notes about simplification", () => {
    const schema = buildComplexPaintSchema();
    const assessment = assessRendererReliability(schema);
    // Complex paint alone is non-severe
    expect(assessment.status).toBe("pass");
    expect(assessment.notes.some((n) => n.includes("complex fill/stroke"))).toBe(true);
  });

  it("full pipeline: build schema, normalize, assess normalization + renderer consistently", () => {
    const schema = buildPassingSchema(4);
    const normalized = normalizeSchema(schema);
    const normAssess = assessNormalizationReliability(normalized);
    const rendAssess = assessRendererReliability(schema);

    // Passing schema should pass both stages
    expect(normAssess.status).toBe("pass");
    expect(rendAssess.status).toBe("pass");

    // No blockers or degradation reasons
    expect(normAssess.structuredReasons.filter((r) => r.severity === "blocker")).toHaveLength(0);
    expect(rendAssess.structuredReasons.filter((r) => r.severity === "blocker")).toHaveLength(0);
  });

  it("full pipeline: advanced grid schema fails renderer but can still normalize", () => {
    const schema = buildAdvancedGridSchema();
    const normalized = normalizeSchema(schema);
    const normAssess = assessNormalizationReliability(normalized);
    const rendAssess = assessRendererReliability(schema);

    // Normalization may fail (empty children) but renderer should be partial
    expect(rendAssess.status).toBe("partial");
    // They should be independently assessed
    expect(normAssess.status).not.toBe(rendAssess.status);
  });
});
