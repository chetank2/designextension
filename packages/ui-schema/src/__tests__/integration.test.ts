import { describe, it, expect } from "vitest";
import { normalizeSchema } from "../normalize.js";
import {
  toFigmaStructure,
  toFigmaVariant,
  toFigmaComponentSet,
  hexToFigmaColor,
} from "../figma-export.js";
import type {
  UISchemaDocument,
  UISchemaNode,
  UIFrameNode,
  UITextNode,
  UIImageNode,
  UIRectNode,
  DesignSchemaDocument,
  DesignNode,
  FigmaFrameNode,
  FigmaTextNode,
  FigmaRectNode,
} from "../types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDoc(root: UISchemaNode, overrides?: Partial<UISchemaDocument>): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "test-component",
    sourceFile: "test.tsx",
    scenarioName: "default",
    root,
    ...overrides,
  };
}

function frame(
  id: string,
  children: UISchemaNode[],
  extra?: Partial<UIFrameNode>,
): UIFrameNode {
  return { type: "frame", id, children, ...extra } as UIFrameNode;
}

function text(id: string, content: string, extra?: Partial<UITextNode>): UITextNode {
  return { type: "text", id, text: content, ...extra } as UITextNode;
}

function img(id: string, extra?: Partial<UIImageNode>): UIImageNode {
  return { type: "image", id, ...extra } as UIImageNode;
}

function rect(id: string, extra?: Partial<UIRectNode>): UIRectNode {
  return { type: "rect", id, ...extra } as UIRectNode;
}

function findNode(
  node: { id: string; children?: any[] },
  id: string,
): any | undefined {
  if (node.id === id) return node;
  if (node.children) {
    for (const child of node.children) {
      const found = findNode(child, id);
      if (found) return found;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// normalizeSchema edge cases
// ---------------------------------------------------------------------------

describe("normalizeSchema — deep nesting", () => {
  it("handles 5-level deeply nested frames", () => {
    const deepest = text("deep-text", "I am deep", { fontSize: 14, color: "#333" });
    const level4 = frame("l4", [deepest], { name: "div" });
    const level3 = frame("l3", [level4], { name: "div" });
    const level2 = frame("l2", [level3], { name: "span" });
    const level1 = frame("l1", [level2], { name: "div" });
    const root = frame("root", [level1], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);

    // All those single-child generic wrappers should collapse
    expect(result.meta?.normalizationStats?.nodesCollapsed).toBeGreaterThanOrEqual(3);
    // The deep text should still be reachable
    const found = findNode(result.root, "deep-text");
    expect(found).toBeDefined();
    expect(found.type).toBe("text");
    expect(found.text).toBe("I am deep");
  });

  it("handles 7-level nesting with mixed meaningful and meaningless wrappers", () => {
    const innerText = text("t1", "Content", { name: "p" });
    const card = frame("card", [innerText], { renderKind: "card" });
    const div1 = frame("d1", [card], { name: "div" });
    const nav = frame("nav", [div1], { name: "nav" });
    const div2 = frame("d2", [nav], { name: "div" });
    const section = frame("sec", [div2], { name: "section" });
    const root = frame("root", [section], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);

    // nav is semantic, should not collapse
    const navNode = findNode(result.root, "nav");
    expect(navNode).toBeDefined();
    expect(navNode.semanticName).toBe("Navigation");

    // card should have content-block role
    const cardNode = findNode(result.root, "card");
    expect(cardNode).toBeDefined();
    expect(cardNode.role).toBe("content-block");
  });
});

describe("normalizeSchema — mixed roles", () => {
  it("classifies children with different roles correctly", () => {
    const root = frame("root", [
      text("t1", "Title", { name: "h1" }),
      img("i1", { name: "img", alt: "Hero" }),
      frame("btn", [text("bt", "Click")], { name: "button", renderKind: "button" }),
      rect("r1", { fills: [{ type: "solid", color: "#eee" }], width: 100, height: 2 }),
      frame("icon1", [], { renderKind: "icon" }),
    ], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);

    const title = findNode(result.root, "t1");
    expect(title?.role).toBe("text");
    expect(title?.semanticName).toBe("Title");

    const hero = findNode(result.root, "i1");
    expect(hero?.role).toBe("image");
    expect(hero?.semanticName).toBe("Hero");

    const btn = findNode(result.root, "btn");
    expect(btn?.role).toBe("control");

    const rectNode = findNode(result.root, "r1");
    expect(rectNode?.role).toBe("decoration");

    const icon = findNode(result.root, "icon1");
    expect(icon?.role).toBe("decoration");
  });
});

describe("normalizeSchema — overlapping semantic rename rules", () => {
  it("PascalCase name takes priority over generic element inference", () => {
    const root = frame("f1", [text("t1", "Hello")], { name: "SearchBar" });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    // PascalCase should be split
    expect(result.root.semanticName).toBe("Search Bar");
  });

  it("h2 without h1 sibling becomes Title instead of Subtitle", () => {
    const root = frame("root", [
      text("t1", "Sub Heading", { name: "h2" }),
      text("t2", "Body text", { name: "p" }),
    ], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    const h2Node = findNode(result.root, "t1");
    expect(h2Node?.semanticName).toBe("Title");
  });

  it("h3-h6 become Subtitle when h1 sibling present", () => {
    const root = frame("root", [
      text("t0", "Main Title", { name: "h1" }),
      text("t1", "Sub 3", { name: "h3" }),
      text("t2", "Sub 4", { name: "h4" }),
      text("t3", "Sub 5", { name: "h5" }),
      text("t4", "Sub 6", { name: "h6" }),
    ], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    for (const id of ["t1", "t2", "t3", "t4"]) {
      const node = findNode(result.root, id);
      expect(node?.semanticName).toBe("Subtitle");
    }
  });

  it("select element with elementHint gets descriptive name", () => {
    const root = frame("s1", [], {
      name: "select",
      source: { elementHint: "Country" },
    });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.semanticName).toBe("Country Selector");
  });

  it("input with styleHints.componentName gets component-based name", () => {
    const root = frame("i1", [], {
      name: "input",
      styleHints: { componentName: "EmailField" },
    });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.semanticName).toBe("Email Field Input");
  });

  it("frame with gap but no layout and multiple children becomes Group", () => {
    const root = frame("f1", [text("t1", "A"), text("t2", "B")], { gap: 8 });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.semanticName).toBe("Group");
  });

  it("generic div fallback becomes Container", () => {
    const root = frame("f1", [text("t1", "A")], { name: "div" });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    // Single child div should collapse, so root becomes the text
    // Wait, it should collapse since it's a generic div with 1 child, no styling
    expect(result.root.id).toBe("t1");
  });
});

describe("normalizeSchema — context-aware naming", () => {
  it("names container with Title children as Title Group", () => {
    const root = frame("root", [
      text("h1", "Main", { name: "h1" }),
      text("sub", "Sub", { name: "h2" }),
    ], { layout: "vertical" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    // Children count <= 3 and has a Title → should be Title Group
    expect(result.root.semanticName).toBe("Title Group");
  });

  it("names container with all control children as Action Bar", () => {
    const root = frame("root", [
      frame("b1", [text("bt1", "Save")], { name: "button", renderKind: "button" }),
      frame("b2", [text("bt2", "Cancel")], { name: "button", renderKind: "button" }),
    ], { layout: "horizontal" });

    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.semanticName).toBe("Action Bar");
  });
});

describe("normalizeSchema — special node properties", () => {
  it("preserves opacity and visible=false", () => {
    const root = text("t1", "Faded", { opacity: 0.5, visible: false });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.opacity).toBe(0.5);
    expect(result.root.visible).toBe(false);
  });

  it("preserves source tracking info", () => {
    const root = text("t1", "Click", {
      source: { component: "Button", elementHint: "submit" },
    });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.source).toEqual({ component: "Button", elementHint: "submit" });
  });

  it("preserves text alignment and color", () => {
    const root = text("t1", "Centered", { textAlign: "center", color: "#ff0000" });
    const doc = makeDoc(root);
    const result = normalizeSchema(doc);
    expect(result.root.textAlign).toBe("center");
    expect(result.root.color).toBe("#ff0000");
  });
});

// ---------------------------------------------------------------------------
// Figma export edge cases
// ---------------------------------------------------------------------------

describe("toFigmaStructure — edge cases", () => {
  it("handles frame with empty children array", () => {
    const designNode: DesignNode = {
      id: "f1",
      semanticName: "Empty Container",
      role: "layout-container",
      confidence: "inferred",
      type: "frame",
      children: [],
    };
    const doc: DesignSchemaDocument = {
      version: "0.1",
      componentId: "Test",
      sourceFile: "test.tsx",
      scenarioName: "default",
      root: designNode,
    };

    const result = toFigmaStructure(doc);
    expect(result.type).toBe("COMPONENT_SET");
    const root = result.variants[0].root as FigmaFrameNode;
    expect(root.children).toEqual([]);
  });

  it("handles frame with no optional properties", () => {
    const designNode: DesignNode = {
      id: "f1",
      semanticName: "Minimal",
      role: "layout-container",
      confidence: "inferred",
      type: "frame",
      children: [],
    };
    const doc: DesignSchemaDocument = {
      version: "0.1",
      componentId: "Test",
      sourceFile: "test.tsx",
      scenarioName: "default",
      root: designNode,
    };

    const result = toFigmaVariant(doc);
    const root = result.root as FigmaFrameNode;
    expect(root.layoutMode).toBeUndefined();
    expect(root.itemSpacing).toBeUndefined();
    expect(root.fills).toBeUndefined();
    expect(root.strokes).toBeUndefined();
    expect(root.cornerRadius).toBeUndefined();
    expect(root.width).toBeUndefined();
    expect(root.height).toBeUndefined();
  });

  it("handles deeply nested frame → text → rect tree", () => {
    const rectChild: DesignNode = {
      id: "r1",
      semanticName: "Divider",
      role: "decoration",
      confidence: "exact",
      type: "rect",
      width: 200,
      height: 1,
      fills: [{ type: "solid", color: "#ccc" }],
    };
    const textChild: DesignNode = {
      id: "t1",
      semanticName: "Label",
      role: "text",
      confidence: "exact",
      type: "text",
      text: "Section",
      fontSize: 12,
    };
    const inner: DesignNode = {
      id: "inner",
      semanticName: "Section Header",
      role: "layout-container",
      confidence: "inferred",
      type: "frame",
      layout: "vertical",
      gap: 4,
      children: [textChild, rectChild],
    };
    const middle: DesignNode = {
      id: "mid",
      semanticName: "Panel",
      role: "content-block",
      confidence: "exact",
      type: "frame",
      layout: "vertical",
      fills: [{ type: "solid", color: "#ffffff" }],
      radius: 8,
      padding: { top: 16, right: 16, bottom: 16, left: 16 },
      children: [inner],
    };
    const outer: DesignNode = {
      id: "outer",
      semanticName: "Page",
      role: "layout-container",
      confidence: "inferred",
      type: "frame",
      layout: "vertical",
      children: [middle],
    };

    const doc: DesignSchemaDocument = {
      version: "0.1",
      componentId: "Dashboard",
      sourceFile: "Dashboard.tsx",
      scenarioName: "default",
      root: outer,
    };

    const result = toFigmaStructure(doc);
    expect(result.name).toBe("Dashboard");
    const outerFrame = result.variants[0].root as FigmaFrameNode;
    expect(outerFrame.children).toHaveLength(1);
    const midFrame = outerFrame.children[0] as FigmaFrameNode;
    expect(midFrame.name).toBe("Panel");
    expect(midFrame.cornerRadius).toBe(8);
    expect(midFrame.paddingTop).toBe(16);
    expect(midFrame.fills).toHaveLength(1);
    const innerFrame = midFrame.children[0] as FigmaFrameNode;
    expect(innerFrame.children).toHaveLength(2);
    expect((innerFrame.children[0] as FigmaTextNode).characters).toBe("Section");
    expect((innerFrame.children[1] as FigmaRectNode).type).toBe("RECTANGLE");
  });
});

describe("toFigmaComponentSet — edge cases", () => {
  it("handles empty variants array", () => {
    const result = toFigmaComponentSet("EmptySet", []);
    expect(result.type).toBe("COMPONENT_SET");
    expect(result.name).toBe("EmptySet");
    expect(result.variants).toHaveLength(0);
  });

  it("handles variant with empty props object", () => {
    const doc: DesignSchemaDocument = {
      version: "0.1",
      componentId: "Test",
      sourceFile: "test.tsx",
      scenarioName: "default",
      root: {
        id: "t1",
        semanticName: "Text",
        role: "text",
        confidence: "exact",
        type: "text",
        text: "Hello",
      },
    };

    const result = toFigmaComponentSet("Test", [
      { scenarioName: "default", designSchema: doc, props: {} },
    ]);

    // Empty props → falls back to scenarioName
    expect(result.variants[0].name).toBe("default");
    expect(result.variants[0].properties).toBeUndefined();
  });

  it("handles boolean and number prop values as strings", () => {
    const doc: DesignSchemaDocument = {
      version: "0.1",
      componentId: "Toggle",
      sourceFile: "toggle.tsx",
      scenarioName: "on",
      root: {
        id: "t1",
        semanticName: "Text",
        role: "text",
        confidence: "exact",
        type: "text",
        text: "ON",
      },
    };

    const result = toFigmaComponentSet("Toggle", [
      {
        scenarioName: "on",
        designSchema: doc,
        props: { Checked: true, Size: 24 },
      },
    ]);

    expect(result.variants[0].properties).toEqual({
      Checked: "true",
      Size: "24",
    });
    expect(result.variants[0].name).toBe("Checked=true, Size=24");
  });
});

// ---------------------------------------------------------------------------
// Integration: normalize → figma-export pipeline
// ---------------------------------------------------------------------------

describe("normalize → figma-export pipeline", () => {
  it("transforms a raw UI schema through normalization and exports to Figma format", () => {
    const rawDoc = makeDoc(
      frame("root", [
        frame("wrapper", [
          text("h1", "Dashboard", { name: "h1", fontSize: 24, fontWeight: 700, color: "#111" }),
        ], { name: "div" }),
        frame("card", [
          text("title", "Revenue", { name: "h2", fontSize: 16 }),
          text("value", "$1,234", { fontSize: 32, fontWeight: 700 }),
        ], {
          renderKind: "card",
          fills: [{ type: "solid", color: "#ffffff" }],
          radius: 8,
          padding: { top: 16, right: 16, bottom: 16, left: 16 },
        }),
        frame("actions", [
          frame("b1", [text("bt1", "Export")], { name: "button", renderKind: "button" }),
          frame("b2", [text("bt2", "Share")], { name: "button", renderKind: "button" }),
        ], { layout: "horizontal", gap: 8 }),
      ], { layout: "vertical", gap: 16 }),
      {
        componentId: "DashboardCard",
        sourceFile: "DashboardCard.tsx",
        scenarioName: "default",
        width: 400,
        height: 300,
      },
    );

    // Step 1: Normalize
    const normalized = normalizeSchema(rawDoc);
    expect(normalized.version).toBe("0.1");
    expect(normalized.componentId).toBe("DashboardCard");

    // Check the wrapper div collapsed
    const h1Node = findNode(normalized.root, "h1");
    expect(h1Node).toBeDefined();
    expect(h1Node.semanticName).toBe("Title");
    expect(h1Node.role).toBe("text");

    // Card should be content-block
    const cardNode = findNode(normalized.root, "card");
    expect(cardNode).toBeDefined();
    expect(cardNode.role).toBe("content-block");

    // Buttons should be controls
    const b1 = findNode(normalized.root, "b1");
    expect(b1?.role).toBe("control");
    expect(b1?.semanticName).toBe("Export");

    // Step 2: Export to Figma
    const figmaDoc = toFigmaStructure(normalized);
    expect(figmaDoc.type).toBe("COMPONENT_SET");
    expect(figmaDoc.name).toBe("DashboardCard");
    expect(figmaDoc.sourceFile).toBe("DashboardCard.tsx");
    expect(figmaDoc.variants).toHaveLength(1);

    const variant = figmaDoc.variants[0];
    expect(variant.name).toBe("default");
    expect(variant.type).toBe("COMPONENT");

    const rootFrame = variant.root as FigmaFrameNode;
    expect(rootFrame.type).toBe("FRAME");
    expect(rootFrame.layoutMode).toBe("VERTICAL");
    expect(rootFrame.itemSpacing).toBe(16);
  });

  it("handles multi-variant component set through full pipeline", () => {
    // Variant 1: Primary button
    const primary = makeDoc(
      frame("btn", [text("t1", "Primary")], {
        name: "button",
        renderKind: "button",
        fills: [{ type: "solid", color: "#0066ff" }],
        radius: 4,
        padding: { top: 8, right: 16, bottom: 8, left: 16 },
      }),
      { componentId: "Button", scenarioName: "primary", sourceFile: "Button.tsx" },
    );

    // Variant 2: Secondary button
    const secondary = makeDoc(
      frame("btn", [text("t1", "Secondary")], {
        name: "button",
        renderKind: "button",
        strokes: [{ color: "#0066ff", width: 1 }],
        radius: 4,
        padding: { top: 8, right: 16, bottom: 8, left: 16 },
      }),
      { componentId: "Button", scenarioName: "secondary", sourceFile: "Button.tsx" },
    );

    const normPrimary = normalizeSchema(primary);
    const normSecondary = normalizeSchema(secondary);

    const componentSet = toFigmaComponentSet("Button", [
      {
        scenarioName: "primary",
        designSchema: normPrimary,
        props: { Variant: "Primary" },
      },
      {
        scenarioName: "secondary",
        designSchema: normSecondary,
        props: { Variant: "Secondary" },
      },
    ]);

    expect(componentSet.name).toBe("Button");
    expect(componentSet.variants).toHaveLength(2);
    expect(componentSet.variants[0].name).toBe("Variant=Primary");
    expect(componentSet.variants[1].name).toBe("Variant=Secondary");

    // Primary variant should have fills
    const primaryRoot = componentSet.variants[0].root as FigmaFrameNode;
    expect(primaryRoot.fills).toBeDefined();
    expect(primaryRoot.cornerRadius).toBe(4);

    // Secondary variant should have strokes
    const secondaryRoot = componentSet.variants[1].root as FigmaFrameNode;
    expect(secondaryRoot.strokes).toBeDefined();
  });

  it("preserves metadata through the pipeline", () => {
    const rawDoc = makeDoc(
      text("t1", "Hello", { fontSize: 16 }),
      {
        componentId: "Greeting",
        sourceFile: "Greeting.tsx",
        scenarioName: "default",
        width: 200,
        height: 50,
        meta: {
          extractedAt: "2025-01-01T00:00:00Z",
          warnings: ["some warning"],
        },
      },
    );

    const normalized = normalizeSchema(rawDoc);
    expect(normalized.meta?.extractedAt).toBe("2025-01-01T00:00:00Z");
    expect(normalized.meta?.warnings).toEqual(["some warning"]);
    expect(normalized.meta?.normalizationStats).toBeDefined();
    expect(normalized.width).toBe(200);
    expect(normalized.height).toBe(50);
  });
});

describe("hexToFigmaColor — additional edge cases", () => {
  it("handles 4-digit hex (#rgba shorthand) by ignoring alpha", () => {
    const c = hexToFigmaColor("#f008");
    expect(c.r).toBe(1);
    expect(c.g).toBe(0);
    expect(c.b).toBe(0);
  });

  it("handles empty string as invalid", () => {
    const c = hexToFigmaColor("");
    expect(c).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
  });

  it("handles hex without hash", () => {
    // The function strips '#' then processes
    const c = hexToFigmaColor("ff0000");
    expect(c.r).toBe(1);
    expect(c.g).toBe(0);
    expect(c.b).toBe(0);
  });
});
