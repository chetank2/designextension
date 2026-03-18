import { describe, it, expect } from "vitest";
import {
  toFigmaStructure,
  toFigmaVariant,
  toFigmaComponentSet,
  hexToFigmaColor,
  toFigmaSize,
} from "../figma-export.js";
import type {
  DesignSchemaDocument,
  DesignNode,
  FigmaFrameNode,
  FigmaTextNode,
  FigmaRectNode,
  FigmaImageNode,
} from "../types.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeDesignDoc(
  root: DesignNode,
  overrides?: Partial<DesignSchemaDocument>,
): DesignSchemaDocument {
  return {
    version: "0.1",
    componentId: "TestComponent",
    sourceFile: "Test.tsx",
    scenarioName: "default",
    root,
    ...overrides,
  };
}

function textNode(
  id: string,
  text: string,
  extra?: Partial<DesignNode>,
): DesignNode {
  return {
    id,
    semanticName: "Text",
    role: "text",
    confidence: "exact",
    type: "text",
    text,
    ...extra,
  };
}

function frameNode(
  id: string,
  children: DesignNode[],
  extra?: Partial<DesignNode>,
): DesignNode {
  return {
    id,
    semanticName: "Container",
    role: "layout-container",
    confidence: "inferred",
    type: "frame",
    children,
    ...extra,
  };
}

function rectNode(id: string, extra?: Partial<DesignNode>): DesignNode {
  return {
    id,
    semanticName: "Rectangle",
    role: "decoration",
    confidence: "exact",
    type: "rect",
    ...extra,
  };
}

function imageNode(id: string, extra?: Partial<DesignNode>): DesignNode {
  return {
    id,
    semanticName: "Image",
    role: "image",
    confidence: "exact",
    type: "image",
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 1. Simple text node conversion
// ---------------------------------------------------------------------------

describe("text node conversion", () => {
  it("converts characters, fontSize, and fills from color", () => {
    const node = textNode("t1", "Hello World", {
      semanticName: "Title",
      fontSize: 24,
      fontWeight: 700,
      color: "#ff0000",
      textAlign: "center",
    });
    const doc = makeDesignDoc(node);
    const result = toFigmaVariant(doc);
    const root = result.root as FigmaTextNode;

    expect(root.type).toBe("TEXT");
    expect(root.characters).toBe("Hello World");
    expect(root.fontSize).toBe(24);
    expect(root.fontWeight).toBe(700);
    expect(root.textAlignHorizontal).toBe("CENTER");
    expect(root.fills).toEqual([
      { type: "SOLID", color: { r: 1, g: 0, b: 0 } },
    ]);
    expect(root.name).toBe("Title");
  });

  it("handles string fontSize and fontWeight", () => {
    const node = textNode("t2", "Text", {
      fontSize: "16px",
      fontWeight: "600",
    });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaTextNode;
    expect(root.fontSize).toBe(16);
    expect(root.fontWeight).toBe(600);
  });
});

// ---------------------------------------------------------------------------
// 2. Frame with children, layout, gap, padding
// ---------------------------------------------------------------------------

describe("frame node conversion", () => {
  it("converts layout, gap, padding, fills, strokes, radius, and children", () => {
    const child = textNode("c1", "Child text");
    const node = frameNode("f1", [child], {
      semanticName: "Card",
      layout: "vertical",
      gap: 16,
      padding: { top: 12, right: 16, bottom: 12, left: 16 },
      fills: [{ type: "solid", color: "#ffffff" }],
      strokes: [{ color: "#cccccc", width: 1 }],
      radius: 8,
      width: "fill",
      height: "hug",
    });
    const doc = makeDesignDoc(node);
    const result = toFigmaVariant(doc);
    const root = result.root as FigmaFrameNode;

    expect(root.type).toBe("FRAME");
    expect(root.name).toBe("Card");
    expect(root.layoutMode).toBe("VERTICAL");
    expect(root.itemSpacing).toBe(16);
    expect(root.paddingTop).toBe(12);
    expect(root.paddingRight).toBe(16);
    expect(root.paddingBottom).toBe(12);
    expect(root.paddingLeft).toBe(16);
    expect(root.fills).toEqual([
      { type: "SOLID", color: { r: 1, g: 1, b: 1 } },
    ]);
    expect(root.strokes).toEqual([
      { type: "SOLID", color: expect.objectContaining({ r: 0.8, g: 0.8, b: 0.8 }), weight: 1 },
    ]);
    expect(root.cornerRadius).toBe(8);
    expect(root.width).toBe("FILL");
    expect(root.height).toBe("HUG");
    expect(root.children).toHaveLength(1);
    expect((root.children[0] as FigmaTextNode).characters).toBe("Child text");
  });

  it("converts horizontal layout", () => {
    const node = frameNode("f2", [], { layout: "horizontal" });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaFrameNode;
    expect(root.layoutMode).toBe("HORIZONTAL");
  });

  it("converts absolute layout to NONE", () => {
    const node = frameNode("f3", [], { layout: "absolute" });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaFrameNode;
    expect(root.layoutMode).toBe("NONE");
  });
});

// ---------------------------------------------------------------------------
// 3. Color conversion
// ---------------------------------------------------------------------------

describe("hexToFigmaColor", () => {
  it("converts 6-digit hex", () => {
    expect(hexToFigmaColor("#ff0000")).toEqual({ r: 1, g: 0, b: 0 });
  });

  it("converts 3-digit hex shorthand", () => {
    expect(hexToFigmaColor("#f00")).toEqual({ r: 1, g: 0, b: 0 });
  });

  it("converts 8-digit hex (ignores alpha)", () => {
    const c = hexToFigmaColor("#ff000080");
    expect(c.r).toBe(1);
    expect(c.g).toBe(0);
    expect(c.b).toBe(0);
  });

  it("converts rgb() format", () => {
    expect(hexToFigmaColor("rgb(255,0,0)")).toEqual({ r: 1, g: 0, b: 0 });
  });

  it("converts rgb() with spaces", () => {
    expect(hexToFigmaColor("rgb( 128, 128, 0 )")).toEqual({
      r: 128 / 255,
      g: 128 / 255,
      b: 0,
    });
  });

  it("converts rgba() format", () => {
    const c = hexToFigmaColor("rgba(255, 0, 0, 0.5)");
    expect(c.r).toBe(1);
    expect(c.g).toBe(0);
    expect(c.b).toBe(0);
  });

  it("returns gray fallback for var() tokens", () => {
    expect(hexToFigmaColor("var(--brand-color)")).toEqual({
      r: 0.5,
      g: 0.5,
      b: 0.5,
    });
  });

  it("returns gray fallback for invalid input", () => {
    expect(hexToFigmaColor("not-a-color")).toEqual({
      r: 0.5,
      g: 0.5,
      b: 0.5,
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Size conversion
// ---------------------------------------------------------------------------

describe("toFigmaSize", () => {
  it("returns undefined for undefined", () => {
    expect(toFigmaSize(undefined)).toBeUndefined();
  });

  it("passes through numbers", () => {
    expect(toFigmaSize(42)).toBe(42);
  });

  it("converts 'fill' to FILL", () => {
    expect(toFigmaSize("fill")).toBe("FILL");
  });

  it("converts 'hug' to HUG", () => {
    expect(toFigmaSize("hug")).toBe("HUG");
  });

  it("converts px string", () => {
    expect(toFigmaSize("24px")).toBe(24);
  });

  it("converts rem string", () => {
    expect(toFigmaSize("2rem")).toBe(32);
  });

  it("resolves known spacing tokens", () => {
    expect(toFigmaSize("var(--spacing-x4)")).toBe(16);
    expect(toFigmaSize("var(--spacing-x8)")).toBe(32);
  });

  it("returns undefined for unknown tokens", () => {
    expect(toFigmaSize("var(--unknown-token)")).toBeUndefined();
  });

  it("converts plain number strings", () => {
    expect(toFigmaSize("100")).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// 5. Nested tree preserves structure
// ---------------------------------------------------------------------------

describe("nested tree conversion", () => {
  it("preserves nested frame → text hierarchy", () => {
    const inner = frameNode("inner", [textNode("t1", "Deep text")], {
      semanticName: "Inner Frame",
      layout: "horizontal",
    });
    const outer = frameNode("outer", [inner], {
      semanticName: "Outer Frame",
      layout: "vertical",
    });
    const doc = makeDesignDoc(outer);
    const result = toFigmaVariant(doc);
    const root = result.root as FigmaFrameNode;

    expect(root.type).toBe("FRAME");
    expect(root.children).toHaveLength(1);
    const child = root.children[0] as FigmaFrameNode;
    expect(child.type).toBe("FRAME");
    expect(child.name).toBe("Inner Frame");
    expect(child.layoutMode).toBe("HORIZONTAL");
    expect(child.children).toHaveLength(1);
    expect((child.children[0] as FigmaTextNode).characters).toBe("Deep text");
  });
});

// ---------------------------------------------------------------------------
// 6. Component set with multiple variants
// ---------------------------------------------------------------------------

describe("toFigmaComponentSet", () => {
  it("creates a COMPONENT_SET with multiple variants", () => {
    const doc1 = makeDesignDoc(textNode("t1", "Primary"), {
      scenarioName: "primary",
    });
    const doc2 = makeDesignDoc(textNode("t2", "Secondary"), {
      scenarioName: "secondary",
    });

    const result = toFigmaComponentSet("Button", [
      { scenarioName: "primary", designSchema: doc1 },
      { scenarioName: "secondary", designSchema: doc2 },
    ]);

    expect(result.type).toBe("COMPONENT_SET");
    expect(result.name).toBe("Button");
    expect(result.variants).toHaveLength(2);
    expect(result.variants[0].name).toBe("primary");
    expect(result.variants[1].name).toBe("secondary");
    expect(result.variants[0].type).toBe("COMPONENT");
  });
});

// ---------------------------------------------------------------------------
// 7. Variant naming with property=value format
// ---------------------------------------------------------------------------

describe("variant naming with properties", () => {
  it("uses Property=Value naming when props provided", () => {
    const doc = makeDesignDoc(textNode("t1", "Click"));

    const result = toFigmaComponentSet("Button", [
      {
        scenarioName: "primary-large",
        designSchema: doc,
        props: { Variant: "Primary", Size: "Large" },
      },
    ]);

    expect(result.variants[0].name).toBe("Variant=Primary, Size=Large");
    expect(result.variants[0].properties).toEqual({
      Variant: "Primary",
      Size: "Large",
    });
  });

  it("falls back to scenarioName when no props", () => {
    const doc = makeDesignDoc(textNode("t1", "Click"));

    const result = toFigmaComponentSet("Button", [
      { scenarioName: "default", designSchema: doc },
    ]);

    expect(result.variants[0].name).toBe("default");
    expect(result.variants[0].properties).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 8. Image node conversion
// ---------------------------------------------------------------------------

describe("image node conversion", () => {
  it("converts to RECTANGLE type with image metadata", () => {
    const node = imageNode("img1", {
      semanticName: "Avatar",
      width: 48,
      height: 48,
      radius: 24,
      source: { component: "avatar-placeholder" },
    });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaImageNode;

    expect(root.type).toBe("RECTANGLE");
    expect(root.name).toBe("Avatar");
    expect(root.width).toBe(48);
    expect(root.height).toBe(48);
    expect(root.cornerRadius).toBe(24);
    expect(root.imageRef).toBe("avatar-placeholder");
  });
});

// ---------------------------------------------------------------------------
// 9. Rect node conversion
// ---------------------------------------------------------------------------

describe("rect node conversion", () => {
  it("converts rect with fills, strokes, and radius", () => {
    const node = rectNode("r1", {
      semanticName: "Divider",
      width: 200,
      height: 1,
      fills: [{ type: "solid", color: "#e0e0e0" }],
      strokes: [{ color: "#000000", width: 2 }],
      radius: 0,
    });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaRectNode;

    expect(root.type).toBe("RECTANGLE");
    expect(root.name).toBe("Divider");
    expect(root.width).toBe(200);
    expect(root.height).toBe(1);
    expect(root.fills).toHaveLength(1);
    expect(root.fills![0].type).toBe("SOLID");
    expect(root.strokes).toHaveLength(1);
    expect(root.strokes![0].weight).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 10. Stroke conversion
// ---------------------------------------------------------------------------

describe("stroke conversion", () => {
  it("converts string width to number", () => {
    const node = rectNode("r2", {
      strokes: [{ color: "#333333", width: "1.5px" }],
    });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaRectNode;

    expect(root.strokes).toHaveLength(1);
    expect(root.strokes![0].weight).toBe(1.5);
    expect(root.strokes![0].type).toBe("SOLID");
  });

  it("defaults weight to 1 for unparseable width", () => {
    const node = rectNode("r3", {
      strokes: [{ color: "#000000", width: "thin" }],
    });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaRectNode;

    expect(root.strokes![0].weight).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// toFigmaStructure wrapper
// ---------------------------------------------------------------------------

describe("toFigmaStructure", () => {
  it("wraps document as COMPONENT_SET with one variant", () => {
    const doc = makeDesignDoc(textNode("t1", "Hello"), {
      componentId: "MyCard",
      scenarioName: "default",
      sourceFile: "Card.tsx",
    });
    const result = toFigmaStructure(doc);

    expect(result.type).toBe("COMPONENT_SET");
    expect(result.name).toBe("MyCard");
    expect(result.sourceFile).toBe("Card.tsx");
    expect(result.variants).toHaveLength(1);
    expect(result.variants[0].name).toBe("default");
    expect(result.variants[0].type).toBe("COMPONENT");
  });
});

// ---------------------------------------------------------------------------
// Visibility and opacity
// ---------------------------------------------------------------------------

describe("visibility and opacity", () => {
  it("propagates visible=false", () => {
    const node = textNode("t1", "Hidden", { visible: false });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaTextNode;
    expect(root.visible).toBe(false);
  });

  it("propagates non-1 opacity", () => {
    const node = textNode("t1", "Faded", { opacity: 0.5 });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaTextNode;
    expect(root.opacity).toBe(0.5);
  });

  it("omits opacity when 1", () => {
    const node = textNode("t1", "Normal", { opacity: 1 });
    const doc = makeDesignDoc(node);
    const root = toFigmaVariant(doc).root as FigmaTextNode;
    expect(root.opacity).toBeUndefined();
  });
});
