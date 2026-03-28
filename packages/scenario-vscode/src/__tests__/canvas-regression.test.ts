import { describe, it, expect, vi } from "vitest";

vi.mock("vscode", async () => import("./__mocks__/vscode.js"));

import { buildVariantGenerationMessage } from "../canvas.js";
import { getComponentCanvasHtml } from "../component-canvas-html.js";
import type { ComponentCanvasDocument, DesignToken } from "../types.js";

/* ── Test fixture helper ── */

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
        schema: {
          version: "0.1",
          componentId: "Button",
          sourceFile: "src/Button.tsx",
          scenarioName: "primary",
          root: {
            id: "root-1",
            type: "frame",
            layout: "horizontal",
            fills: [{ type: "solid", color: "#2563eb", opacity: 0.8 }],
            strokes: [{ color: "#1d4ed8", width: 1, opacity: 0.5 }],
            children: [
              {
                id: "label-1",
                type: "text",
                text: "Click me",
                color: "#ffffff",
                fontFamily: "Inter",
                fontSize: 14,
                fontWeight: 600,
              },
            ],
          },
        },
        confidence: "defined",
        variantLabel: "Primary",
      },
      {
        scenarioName: "secondary",
        mergedProps: { variant: "secondary" },
        schema: {
          version: "0.1",
          componentId: "Button",
          sourceFile: "src/Button.tsx",
          scenarioName: "secondary",
          root: {
            id: "root-2",
            type: "frame",
            layout: "horizontal",
            children: [
              { id: "label-2", type: "text", text: "Cancel", color: "#374151", fontFamily: "Arial", fontSize: 14 },
            ],
          },
        },
        confidence: "partial",
      },
    ],
    axisConfig: { xAxis: { property: "variant", values: ["primary", "secondary"] }, yAxis: null, additional: [] },
    tokens: [
      { name: "--color-brand", value: "#2563eb", category: "color", source: "css-custom-property", filePath: "styles.css" },
      { name: "--spacing-md", value: "16px", category: "spacing", source: "css-custom-property", filePath: "styles.css" },
      { name: "--radius-sm", value: "4px", category: "radius", source: "css-custom-property", filePath: "styles.css" },
    ],
    ...overrides,
  };
}

/* ══════════════════════════════════════════════════════════════════
   A) Fill/stroke opacity rendering in generated HTML
   ══════════════════════════════════════════════════════════════════ */

describe("fill and stroke opacity rendering", () => {
  it("HTML contains applyColorOpacity function", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("function applyColorOpacity(");
  });

  it("fillColor function checks opacity", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("fills[0].opacity");
    expect(html).toContain("applyColorOpacity(color, opacity)");
  });

  it("stroke rendering applies opacity", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("nodeStroke.opacity");
    expect(html).toContain("applyColorOpacity(strokeColor, nodeStroke.opacity)");
  });
});

/* ══════════════════════════════════════════════════════════════════
   B) fontFamily rendering
   ══════════════════════════════════════════════════════════════════ */

describe("fontFamily rendering", () => {
  it("text node renderer applies fontFamily", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("node.fontFamily");
    expect(html).toContain("element.style.fontFamily");
  });
});

/* ══════════════════════════════════════════════════════════════════
   C) Variant selection after mutations (update-document handler)
   ══════════════════════════════════════════════════════════════════ */

describe("variant selection after mutations", () => {
  it("update-document handler accepts selectVariant", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("message.selectVariant");
    expect(html).toContain("v.scenarioName === message.selectVariant");
  });

  it("update-document rebuilds token lookup", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // After update-document, tokens should be rebuilt
    expect(html).toContain("canvasTokenList.length = 0");
    expect(html).toContain("Object.keys(canvasTokens).forEach");
  });
});

/* ══════════════════════════════════════════════════════════════════
   D) Toggle stability (no duplicate handlers)
   ══════════════════════════════════════════════════════════════════ */

describe("toolbar toggle stability", () => {
  it("has exactly one toolbar-toggle binding block", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    const matches = html.match(/querySelectorAll\("\.toolbar-toggle"\)\.forEach/g);
    expect(matches).toHaveLength(1);
  });

  it("Raw Labels toggle updates button text", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('showRawLabels ? "Raw Labels" : "Semantic Labels"');
  });
});

describe("layer tree icon rendering", () => {
  it("renders role icons as SVG markup instead of literal text", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('roleIcon.innerHTML = ROLE_ICONS[designNode.role] || ""');
    expect(html).not.toContain('roleIcon.textContent = ROLE_ICONS[designNode.role] || ""');
  });
});

describe("properties rail containment", () => {
  it("constrains the properties panel horizontally", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain(".prop-panel { padding: 0; overflow-y: auto; overflow-x: hidden;");
    expect(html).toContain(".prop-section { border-top: 1px solid var(--line); padding: 12px 16px; min-width: 0; overflow: hidden; }");
  });

  it("uses stack-safe property column wrappers for narrow rows", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('.prop-row-split { display: flex; gap: 12px; margin-bottom: 6px; min-width: 0; flex-direction: column; }');
    expect(html).toContain('<div class="prop-col"><div class="prop-sublabel">Opacity</div>');
  });
});

/* ══════════════════════════════════════════════════════════════════
   E) Read-only display fields
   ══════════════════════════════════════════════════════════════════ */

describe("read-only display fields", () => {
  it("component-set view fields are readonly", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // The component ID and file fields should have readonly
    expect(html).toContain("readonly tabindex");
  });
});

/* ══════════════════════════════════════════════════════════════════
   F) Decorative controls removed
   ══════════════════════════════════════════════════════════════════ */

describe("decorative controls removed", () => {
  it("no individual padding expand button", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).not.toContain('title="Individual padding"');
  });

  it("no individual margin expand button", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).not.toContain('title="Individual margin"');
  });

  it("no individual corners expand button", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).not.toContain('title="Individual corners"');
  });

  it("no fake variant-properties add button in component-set view", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // The old code had: Variant Properties <span class="section-add-btn">+</span>
    // Now it should be: Variant Properties</div> (no add button)
    expect(html).not.toContain('Variant Properties <span class="section-add-btn">');
  });
});

/* ══════════════════════════════════════════════════════════════════
   G) Effects rendering (blur, backdrop-blur, inner-shadow)
   ══════════════════════════════════════════════════════════════════ */

describe("effects rendering", () => {
  it("renderer handles blur effects", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('effect.type === "blur"');
    expect(html).toContain("element.style.filter");
  });

  it("renderer handles backdrop-blur effects", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('effect.type === "backdrop-blur"');
    expect(html).toContain("element.style.backdropFilter");
  });

  it("renderer handles inner-shadow effects", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('effect.type === "inner-shadow"');
    expect(html).toContain('"inset "');
  });

  it("properties panel shows blur/backdrop-blur with edit fields", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('"Blur"');
    expect(html).toContain('"BG Blur"');
    expect(html).toContain('"Inner Shadow"');
  });
});

/* ══════════════════════════════════════════════════════════════════
   H) Wrap/grid disabled
   ══════════════════════════════════════════════════════════════════ */

describe("flow controls", () => {
  it("wrap and grid buttons are disabled when unsupported", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // The flow buttons mark unsupported directions with "(not supported)" and disabled attribute
    expect(html).toContain("(not supported)");
    expect(html).toContain("disabled");
  });
});

/* ══════════════════════════════════════════════════════════════════
   I) Rename semantics
   ══════════════════════════════════════════════════════════════════ */

describe("rename variant semantics", () => {
  it("rename button says Label and uses inline rename", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('<span>Label</span>');
    expect(html).toContain("startInlineRename");
  });
});

/* ══════════════════════════════════════════════════════════════════
   J) Token integration
   ══════════════════════════════════════════════════════════════════ */

describe("token integration", () => {
  it("tokens from canvasDoc are loaded into lookup", () => {
    const doc = makeCanvasDoc();
    const html = getComponentCanvasHtml(doc, [], "http://localhost:5173");
    expect(html).toContain("--color-brand");
    expect(html).toContain("#2563eb");
  });

  it("tokensByCategory function filters by category", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("function tokensByCategory(category)");
    expect(html).toContain("return token.category === category");
  });
});

/* ══════════════════════════════════════════════════════════════════
   K) Zoom fit calculation
   ══════════════════════════════════════════════════════════════════ */

describe("zoom fit", () => {
  it("zoom-fit calculates content-based fit instead of hardcoded 100%", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // Should contain content measurement for smart fit
    expect(html).toContain("getBoundingClientRect");
    expect(html).toContain("fitScale");
    // The zoom-fit handler should measure content size, not just reset to 100%
    // It uses contentRect and areaRect to compute a proper scale
    expect(html).toContain("contentRect");
    expect(html).toContain("areaRect");
  });
});

/* ══════════════════════════════════════════════════════════════════
   L) Property mutation registry
   ══════════════════════════════════════════════════════════════════ */

describe("property mutation registry", () => {
  it("defines PROP_MUTATIONS registry object", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("var PROP_MUTATIONS = {");
  });

  it("has handlers for padding.horizontal, padding.vertical, padding.token", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('"padding.horizontal"');
    expect(html).toContain('"padding.vertical"');
    expect(html).toContain('"padding.token"');
  });

  it("has handlers for margin.horizontal, margin.vertical, margin.token", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('"margin.horizontal"');
    expect(html).toContain('"margin.vertical"');
    expect(html).toContain('"margin.token"');
  });

  it("has handler for gap.token and radius.token", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('"gap.token"');
    expect(html).toContain('"radius.token"');
  });

  it("has handler for opacity", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('"opacity"');
    expect(html).toContain("num / 100");
  });

  it("applyPropChange checks registry before fallback", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("var handler = PROP_MUTATIONS[prop]");
  });

  it("fill color edit clears stale styleHints.css background", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("delete node.styleHints.css.background");
    expect(html).toContain("delete node.styleHints.css.backgroundColor");
  });

  it("stroke color edit clears stale styleHints.css border", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("delete node.styleHints.css.border");
    expect(html).toContain("delete node.styleHints.css.borderColor");
  });

  it("padding clearFallback removes stale paddingLeft/paddingRight", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("delete node.styleHints.css.paddingLeft");
    expect(html).toContain("delete node.styleHints.css.paddingRight");
  });
});

/* ══════════════════════════════════════════════════════════════════
   M) Lucide icon system
   ══════════════════════════════════════════════════════════════════ */

describe("Lucide icon system", () => {
  it("defines canvasIcon function", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("function canvasIcon(name, size)");
  });

  it("defines CANVAS_ICONS lookup with core icons", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("var CANVAS_ICONS = {");
    // Spot-check a few key icons
    expect(html).toContain('"save"');
    expect(html).toContain('"matrix"');
    expect(html).toContain('"flip-h"');
    expect(html).toContain('"placeholder"');
  });

  it("toolbar uses SVG icons instead of Unicode glyphs", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // Matrix/Strip/Detail buttons should have SVG, not Unicode
    expect(html).toContain('viewBox="0 0 24 24"');
    // Should NOT contain the old Unicode toolbar glyphs
    expect(html).not.toContain("\u229e Matrix");
    expect(html).not.toContain("\u2550 Strip");
    expect(html).not.toContain("\u25a1 Detail");
  });

  it("canvasIcon returns SVG with correct attributes", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-linecap="round"');
  });

  it("panels use canvasIcon for flow direction buttons", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    // Flow buttons should use canvasIcon, not Unicode
    expect(html).toContain('canvasIcon("row", 14)');
    expect(html).toContain('canvasIcon("column", 14)');
    expect(html).toContain('canvasIcon("wrap", 14)');
  });

  it("panels use canvasIcon for flip/rotate buttons", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('canvasIcon("flip-h", 14)');
    expect(html).toContain('canvasIcon("flip-v", 14)');
    expect(html).toContain('canvasIcon("rotate", 12)');
  });

  it("panels use canvasIcon for text alignment", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('canvasIcon("align-left", 14)');
    expect(html).toContain('canvasIcon("align-center", 14)');
    expect(html).toContain('canvasIcon("align-right", 14)');
  });

  it("panels use canvasIcon for spacing labels", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('canvasIcon("padding-h", 12)');
    expect(html).toContain('canvasIcon("padding-v", 12)');
    expect(html).toContain('canvasIcon("gap", 12)');
  });

  it("placeholder icon uses canvasIcon instead of Unicode", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain('canvasIcon("placeholder", 14)');
    // Should NOT contain the old Unicode placeholder
    expect(html).not.toContain("\\u2298");
  });
});

/* ══════════════════════════════════════════════════════════════════
   N) Canvas control support matrix types
   ══════════════════════════════════════════════════════════════════ */

describe("canvas control support matrix", () => {
  it("renderer support matrix comment exists in generated script", () => {
    const html = getComponentCanvasHtml(makeCanvasDoc(), [], "http://localhost:5173");
    expect(html).toContain("RENDERER SUPPORT MATRIX");
    expect(html).toContain("Supported:");
    expect(html).toContain("Degraded:");
    expect(html).toContain("Unsupported:");
  });
});
