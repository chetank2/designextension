import { describe, it, expect } from "vitest";
import { normalizeSchema } from "../normalize.js";
import type {
  UISchemaDocument,
  UISchemaNode,
  UIFrameNode,
  UITextNode,
  UIImageNode,
  UIRectNode,
} from "../types.js";

// ---------------------------------------------------------------------------
// Test helpers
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("normalizeSchema", () => {
  // 1. Wrapper collapsing
  describe("wrapper collapsing", () => {
    it("collapses a meaningless div wrapper around a Card", () => {
      const raw = makeDoc(
        frame("outer", [
          frame("wrapper", [
            frame("card", [text("t1", "Hello")], { renderKind: "card" }),
          ], { name: "div" }),
        ], { name: "div", layout: "vertical" }),
      );

      const result = normalizeSchema(raw);
      // The outer div has 1 child (wrapper), wrapper has 1 child (card)
      // Outer div should collapse to wrapper, wrapper should collapse to card
      // But outer div has layout: vertical — still generic div with 1 child
      // The root collapses through wrapper straight to card
      expect(result.root.children).toBeDefined();
      // Find the card — it should be directly accessible
      const card = findNode(result.root, "card");
      expect(card).toBeDefined();
      expect(result.meta?.normalizationStats?.nodesCollapsed).toBeGreaterThan(0);
    });

    it("does NOT collapse a wrapper with fills", () => {
      const raw = makeDoc(
        frame("wrapper", [
          frame("card", [text("t1", "Hello")], { renderKind: "card" }),
        ], { name: "div", fills: [{ type: "solid", color: "#fff" }] }),
      );

      const result = normalizeSchema(raw);
      // wrapper has fills, so it should NOT collapse
      expect(result.root.id).toBe("wrapper");
      expect(result.root.children?.length).toBe(1);
    });

    it("does NOT collapse a wrapper with padding", () => {
      const raw = makeDoc(
        frame("wrapper", [
          frame("card", [text("t1", "Hello")], { renderKind: "card" }),
        ], { name: "div", padding: { top: 16, right: 16, bottom: 16, left: 16 } }),
      );

      const result = normalizeSchema(raw);
      expect(result.root.id).toBe("wrapper");
    });

    it("does NOT collapse a PascalCase component wrapper", () => {
      const raw = makeDoc(
        frame("wrapper", [
          text("t1", "Hello"),
        ], { name: "CardWrapper" }),
      );

      const result = normalizeSchema(raw);
      expect(result.root.id).toBe("wrapper");
      expect(result.root.semanticName).toBe("Card Wrapper");
    });
  });

  // 2. Semantic renaming
  describe("semantic renaming", () => {
    it("renames h1 to Title", () => {
      const raw = makeDoc(text("t1", "Dashboard", { name: "h1" }));
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Title");
    });

    it("renames h2 to Subtitle when h1 exists among siblings", () => {
      const raw = makeDoc(
        frame("root", [
          text("t1", "Dashboard", { name: "h1" }),
          text("t2", "Overview", { name: "h2" }),
        ], { layout: "vertical" }),
      );

      const result = normalizeSchema(raw);
      const subtitle = result.root.children?.find((c) => c.id === "t2");
      expect(subtitle?.semanticName).toBe("Subtitle");
    });

    it("renames img with alt text to the alt text", () => {
      const raw = makeDoc(img("i1", { name: "img", alt: "Company Logo" }));
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Company Logo");
    });

    it("renames img without alt to 'Image'", () => {
      const raw = makeDoc(img("i1", { name: "img" }));
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Image");
    });

    it("renames PascalCase component names to spaced words", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "hello")], { name: "SearchInput" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Search Input");
    });

    it("favors renderKind-based names when provided", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "Hello")], { renderKind: "card", name: "div" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Card");
    });

    it("renames button to its text content", () => {
      const raw = makeDoc(
        frame("b1", [text("t1", "Submit")], { name: "button" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Submit");
    });

    it("renames horizontal frames to Row", () => {
      const raw = makeDoc(
        frame("f1", [
          text("t1", "A"),
          text("t2", "B"),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Row");
    });

    it("renames nav to Navigation", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "Home")], { name: "nav" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Navigation");
    });

    it("renames p to Body Text", () => {
      const raw = makeDoc(text("t1", "Lorem ipsum", { name: "p" }));
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Body Text");
    });
  });

  // 3. Role classification
  describe("role classification", () => {
    it("classifies button as control", () => {
      const raw = makeDoc(
        frame("b1", [text("t1", "Click")], { name: "button", renderKind: "button" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("control");
    });

    it("classifies card as content-block", () => {
      const raw = makeDoc(
        frame("c1", [text("t1", "Title"), text("t2", "Body")], { renderKind: "card" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("content-block");
    });

    it("classifies plain frame with children as layout-container", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "A"), text("t2", "B")], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("layout-container");
    });

    it("classifies text as text", () => {
      const raw = makeDoc(text("t1", "Hello"));
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("text");
    });

    it("classifies image as image", () => {
      const raw = makeDoc(img("i1"));
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("image");
    });

    it("classifies icon as decoration", () => {
      const raw = makeDoc(
        frame("d1", [], { renderKind: "icon" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("decoration");
    });

    it("classifies placeholder component with no children", () => {
      const raw = makeDoc(
        frame("p1", [], { renderKind: "component" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("placeholder");
    });

    it("classifies styled frame with >1 child as content-block", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "A"), text("t2", "B")], {
          fills: [{ type: "solid", color: "#eee" }],
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("content-block");
    });

    it("classifies input element as control", () => {
      const raw = makeDoc(
        frame("i1", [], { name: "input" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.role).toBe("control");
    });
  });

  // 4. Confidence assignment
  describe("confidence assignment", () => {
    it("assigns exact to node with fills", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "X")], {
          fills: [{ type: "solid", color: "#fff" }],
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("exact");
    });

    it("assigns exact to text with font properties", () => {
      const raw = makeDoc(text("t1", "Hello", { fontSize: 16, fontWeight: 700 }));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("exact");
    });

    it("assigns exact to layout frames with explicit layout metadata", () => {
      const raw = makeDoc(
        frame("f1", [text("t1", "A")], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("exact");
    });

    it("assigns placeholder to component with no children", () => {
      const raw = makeDoc(
        frame("p1", [], { renderKind: "component" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("placeholder");
    });

    it("assigns placeholder to node with placeholderKind", () => {
      const raw = makeDoc(
        frame("p1", [text("t1", "...")], {
          styleHints: { placeholderKind: "skeleton" },
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("placeholder");
    });

    it("assigns placeholder to Lorem ipsum text", () => {
      const raw = makeDoc(text("t1", "Lorem ipsum dolor sit amet"));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("placeholder");
    });

    it("assigns placeholder to '...' text", () => {
      const raw = makeDoc(text("t1", "..."));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("placeholder");
    });

    it("assigns placeholder to empty string text", () => {
      const raw = makeDoc(text("t1", ""));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("placeholder");
    });

    it("assigns inferred to expression text", () => {
      const raw = makeDoc(text("t1", "{user.name}"));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("inferred");
    });

    it("does not upgrade inferred to exact for expression text with styles", () => {
      // Expression text should remain inferred even if it has font styles
      // because the text content is computed
      const raw = makeDoc(text("t1", "${count}", { fontSize: 16 }));
      const result = normalizeSchema(raw);
      expect(result.root.confidence).toBe("inferred");
    });
  });

  // 5. Repeated structure detection
  describe("repeated structure detection", () => {
    it("names parent of 3+ cards as Card Grid", () => {
      const raw = makeDoc(
        frame("list", [
          frame("c1", [text("t1", "A")], { renderKind: "card" }),
          frame("c2", [text("t2", "B")], { renderKind: "card" }),
          frame("c3", [text("t3", "C")], { renderKind: "card" }),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Card Grid");
    });

    it("names parent of 3+ text nodes as Text List", () => {
      const raw = makeDoc(
        frame("list", [
          text("t1", "Item 1"),
          text("t2", "Item 2"),
          text("t3", "Item 3"),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Text List");
    });
  });

  // 6. Label+value pair wrapping
  describe("label+value pair wrapping", () => {
    it("wraps label: value text pairs in a field group", () => {
      const raw = makeDoc(
        frame("root", [
          text("l1", "Status:"),
          text("v1", "Active"),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      // Should have a single "Status Field" wrapper
      const field = result.root.children?.find(
        (c) => c.semanticName === "Status Field",
      );
      expect(field).toBeDefined();
      expect(field?.children?.length).toBe(2);
    });
  });

  // 7. DashboardHeader-like structure
  describe("DashboardHeader-like structure", () => {
    it("normalizes a header with title and filter controls", () => {
      const raw = makeDoc(
        frame("header", [
          frame("row", [
            text("h1", "Dashboard", { name: "h1" }),
            frame("filters", [
              frame("search", [], { name: "SearchInput" }),
              frame("loc", [], { name: "LocationSelector" }),
            ], { layout: "horizontal" }),
          ], { layout: "horizontal" }),
        ], { name: "div", layout: "vertical" }),
      );

      const result = normalizeSchema(raw);

      // The outer div should collapse (single child, no style, generic name)
      // The row should have Title + Filter Controls area
      const row = result.root;
      expect(row.layout).toBe("horizontal");

      // Find the title
      const title = findNode(result.root, "h1");
      expect(title?.semanticName).toBe("Title");

      // Find the filters container
      const filters = findNode(result.root, "filters");
      expect(filters).toBeDefined();

      // Find the individual filter controls
      const search = findNode(result.root, "search");
      expect(search?.semanticName).toBe("Search Input");

      const loc = findNode(result.root, "loc");
      expect(loc?.semanticName).toBe("Location Selector");
    });
  });

  describe("context-aware semantic groups", () => {
    it("labels tab controls as a Tab Bar", () => {
      const raw = makeDoc(
        frame("tabs", [
          frame("tab1", [text("t1", "Summary")], { name: "button", renderKind: "button" }),
          frame("tab2", [text("t2", "Delayed")], { name: "button", renderKind: "button" }),
          frame("tab3", [text("t3", "Orders")], { name: "button", renderKind: "button" }),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Tab Bar");
    });

    it("labels empty-state compositions as Empty State", () => {
      const raw = makeDoc(
        frame("empty", [
          img("illustration", { name: "img", alt: "Inbox" }),
          text("title", "Nothing here", { name: "h1" }),
          text("body", "Try adjusting filters", { name: "p" }),
          frame("cta", [text("label", "Retry")], { name: "button", renderKind: "button" }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Empty State");
    });
  });

  // 8. Stats tracking
  describe("stats tracking", () => {
    it("tracks nodesCollapsed, nodesRenamed, nodesClassified", () => {
      const raw = makeDoc(
        frame("outer", [
          frame("wrapper", [
            text("t1", "Hello", { name: "h1" }),
          ], { name: "div" }),
        ], { name: "div", layout: "vertical" }),
      );

      const result = normalizeSchema(raw);
      const stats = result.meta?.normalizationStats;
      expect(stats).toBeDefined();
      expect(stats!.nodesCollapsed).toBeGreaterThan(0);
      expect(stats!.nodesRenamed).toBeGreaterThan(0);
      expect(stats!.nodesClassified).toBeGreaterThan(0);
    });
  });

  // 9. Document-level properties are preserved
  describe("document properties", () => {
    it("preserves componentId, sourceFile, scenarioName", () => {
      const raw = makeDoc(text("t1", "Hi"), {
        componentId: "my-comp",
        sourceFile: "foo.tsx",
        scenarioName: "hover",
        width: 800,
        height: 600,
      });

      const result = normalizeSchema(raw);
      expect(result.componentId).toBe("my-comp");
      expect(result.sourceFile).toBe("foo.tsx");
      expect(result.scenarioName).toBe("hover");
      expect(result.width).toBe(800);
      expect(result.height).toBe(600);
      expect(result.version).toBe("0.1");
    });
  });

  // ==========================================================================
  // NEW TESTS: Expanded semantic naming heuristics
  // ==========================================================================

  describe("card pattern detection", () => {
    it("detects card with title + body text + image + actions", () => {
      const raw = makeDoc(
        frame("card1", [
          img("hero", { name: "img", alt: "Hero" }),
          text("title", "Product Name", { name: "h2" }),
          text("body", "A great product description", { name: "p" }),
          frame("actions", [text("btn", "Buy Now")], { name: "button", renderKind: "button" }),
        ], {
          layout: "vertical",
          fills: [{ type: "solid", color: "#fff" }],
          radius: 8,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Card");
    });

    it("detects card with title + body + stroke border", () => {
      const raw = makeDoc(
        frame("card2", [
          text("title", "Notification", { name: "h3" }),
          text("body", "You have a new message", { name: "p" }),
        ], {
          layout: "vertical",
          strokes: [{ color: "#ccc", width: 1 }],
          radius: 4,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Card");
    });
  });

  describe("badge detection", () => {
    it("detects badge with short text, background, and radius", () => {
      const raw = makeDoc(
        frame("badge1", [
          text("label", "NEW"),
        ], {
          fills: [{ type: "solid", color: "#e74c3c" }],
          radius: 12,
          width: 48,
          height: 24,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Badge");
    });

    it("detects badge with numeric count", () => {
      const raw = makeDoc(
        frame("badge2", [
          text("count", "5"),
        ], {
          fills: [{ type: "solid", color: "#3498db" }],
          radius: 10,
          width: 20,
          height: 20,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Badge");
    });
  });

  describe("stat/metric detection", () => {
    it("detects stat with large number + small label", () => {
      const raw = makeDoc(
        frame("stat1", [
          text("number", "1,234", { fontSize: 32 }),
          text("label", "Active Users", { fontSize: 14 }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Stat");
    });

    it("detects stat with percentage", () => {
      const raw = makeDoc(
        frame("stat2", [
          text("number", "98.5%", { fontSize: 28 }),
          text("label", "Uptime", { fontSize: 12 }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Stat");
    });

    it("detects stat with dollar amount", () => {
      const raw = makeDoc(
        frame("stat3", [
          text("number", "$4,500", { fontSize: 24 }),
          text("label", "Revenue", { fontSize: 12 }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Stat");
    });
  });

  describe("form field group detection", () => {
    it("detects repeated label+input pairs as Form Fields", () => {
      const raw = makeDoc(
        frame("form", [
          frame("f1", [
            text("l1", "Name"),
            frame("i1", [], { name: "input" }),
          ], { layout: "vertical" }),
          frame("f2", [
            text("l2", "Email"),
            frame("i2", [], { name: "input" }),
          ], { layout: "vertical" }),
          frame("f3", [
            text("l3", "Phone"),
            frame("i3", [], { name: "input" }),
          ], { layout: "vertical" }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Form Fields");
    });
  });

  describe("aggressive wrapper collapsing chains", () => {
    it("collapses 3+ deep single-child wrapper chains", () => {
      const raw = makeDoc(
        frame("l1", [
          frame("l2", [
            frame("l3", [
              frame("l4", [
                text("t1", "Deep content", { name: "h1" }),
              ], { name: "div" }),
            ], { name: "div" }),
          ], { name: "div" }),
        ], { name: "div" }),
      );
      const result = normalizeSchema(raw);
      // Should collapse all wrappers to the text node
      expect(result.root.semanticName).toBe("Title");
      expect(result.root.id).toBe("t1");
    });

    it("preserves wrapper with visual styling in a chain", () => {
      const raw = makeDoc(
        frame("l1", [
          frame("l2", [
            frame("styled", [
              text("t1", "Content"),
            ], { name: "div", fills: [{ type: "solid", color: "#eee" }] }),
          ], { name: "div" }),
        ], { name: "div" }),
      );
      const result = normalizeSchema(raw);
      // Should collapse to the styled div, not past it
      expect(result.root.id).toBe("styled");
      expect(result.root.fills).toBeDefined();
    });

    it("collapses wrappers that only add trivial CSS", () => {
      const raw = makeDoc(
        frame("wrapper", [
          text("t1", "Hello"),
        ], {
          name: "div",
          styleHints: { css: { color: "red", cursor: "pointer" } },
        }),
      );
      const result = normalizeSchema(raw);
      // Should collapse because color and cursor are trivial
      expect(result.root.id).toBe("t1");
    });

    it("does NOT collapse wrapper with non-trivial CSS", () => {
      const raw = makeDoc(
        frame("wrapper", [
          text("t1", "Hello"),
        ], {
          name: "div",
          styleHints: { css: { display: "flex", "justify-content": "center" } },
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.id).toBe("wrapper");
    });
  });

  describe("breadcrumb detection", () => {
    it("detects horizontal text items separated by /", () => {
      const raw = makeDoc(
        frame("breadcrumb", [
          text("b1", "Home"),
          text("sep1", "/"),
          text("b2", "Products"),
          text("sep2", "/"),
          text("b3", "Details"),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Breadcrumb");
    });

    it("detects breadcrumb with > separators", () => {
      const raw = makeDoc(
        frame("breadcrumb", [
          text("b1", "Dashboard"),
          text("sep1", ">"),
          text("b2", "Settings"),
          text("sep2", ">"),
          text("b3", "Profile"),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Breadcrumb");
    });
  });

  describe("divider detection", () => {
    it("detects hr element as Divider", () => {
      const raw = makeDoc(
        frame("container", [
          text("t1", "Above"),
          frame("hr1", [], { name: "hr" }),
          text("t2", "Below"),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      const hr = findNode(result.root, "hr1");
      expect(hr?.semanticName).toBe("Divider");
    });

    it("detects thin rect as Divider", () => {
      const raw = makeDoc(
        rect("divider", {
          width: 400,
          height: 1,
          fills: [{ type: "solid", color: "#ccc" }],
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Divider");
    });
  });

  describe("mixed repeated structure detection (tabs with icons)", () => {
    it("detects tab-like structures with text + icon pairs", () => {
      const raw = makeDoc(
        frame("tabbar", [
          frame("tab1", [
            frame("icon1", [], { renderKind: "icon" }),
            text("t1", "Home"),
          ], { layout: "horizontal" }),
          frame("tab2", [
            frame("icon2", [], { renderKind: "icon" }),
            text("t2", "Search"),
          ], { layout: "horizontal" }),
          frame("tab3", [
            frame("icon3", [], { renderKind: "icon" }),
            text("t3", "Profile"),
          ], { layout: "horizontal" }),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Tab List");
    });
  });

  describe("avatar detection", () => {
    it("detects small circular frame with image as Avatar", () => {
      const raw = makeDoc(
        frame("avatar1", [
          img("photo", { width: 36, height: 36 }),
        ], {
          width: 40,
          height: 40,
          radius: 20,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Avatar");
    });

    it("detects small circular frame with initials as Avatar", () => {
      const raw = makeDoc(
        frame("avatar2", [
          text("initials", "JD"),
        ], {
          width: 40,
          height: 40,
          radius: 20,
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Avatar");
    });
  });

  describe("progress bar detection", () => {
    it("detects thin frame with inner filled frame as Progress Bar", () => {
      const raw = makeDoc(
        frame("progress", [
          frame("fill", [], {
            width: 150,
            height: 8,
            fills: [{ type: "solid", color: "#3498db" }],
          }),
        ], {
          width: 300,
          height: 8,
          fills: [{ type: "solid", color: "#eee" }],
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Progress Bar");
    });
  });

  describe("skeleton/loading detection", () => {
    it("detects frame where all children are placeholders as Skeleton", () => {
      const raw = makeDoc(
        frame("skeleton", [
          frame("line1", [], { renderKind: "component" }),
          frame("line2", [], { renderKind: "component" }),
          frame("line3", [], { renderKind: "component" }),
        ], { layout: "vertical" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Skeleton");
    });
  });

  describe("toggle/switch detection", () => {
    it("detects small frame with sliding indicator as Toggle", () => {
      const raw = makeDoc(
        frame("toggle", [
          frame("indicator", [], {
            width: 16,
            height: 16,
            radius: 8,
          }),
        ], {
          width: 40,
          height: 20,
          radius: 10,
          fills: [{ type: "solid", color: "#4caf50" }],
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Toggle");
    });
  });

  describe("stat grid detection", () => {
    it("detects repeated stat items as Stat Grid", () => {
      const raw = makeDoc(
        frame("metrics", [
          frame("s1", [
            text("n1", "1,234", { fontSize: 32 }),
            text("l1", "Users", { fontSize: 14 }),
          ], { layout: "vertical" }),
          frame("s2", [
            text("n2", "567", { fontSize: 32 }),
            text("l2", "Orders", { fontSize: 14 }),
          ], { layout: "vertical" }),
          frame("s3", [
            text("n3", "$89K", { fontSize: 32 }),
            text("l3", "Revenue", { fontSize: 14 }),
          ], { layout: "vertical" }),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Stat Grid");
    });
  });

  describe("dialog detection", () => {
    it("detects styled frame with title + actions as Dialog", () => {
      const raw = makeDoc(
        frame("dialog", [
          text("title", "Confirm Delete", { name: "h2" }),
          text("body", "Are you sure?", { name: "p" }),
          frame("actions", [
            frame("cancel", [text("ct", "Cancel")], { name: "button", renderKind: "button" }),
            frame("confirm", [text("dt", "Delete")], { name: "button", renderKind: "button" }),
          ], { layout: "horizontal" }),
        ], {
          layout: "vertical",
          fills: [{ type: "solid", color: "#fff" }],
          radius: 12,
          width: 400,
          height: 250,
          padding: { top: 24, right: 24, bottom: 24, left: 24 },
        }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Dialog");
    });
  });

  describe("tag list detection", () => {
    it("detects repeated small items with backgrounds as Tag List", () => {
      const raw = makeDoc(
        frame("tags", [
          frame("tag1", [text("t1", "React")], {
            fills: [{ type: "solid", color: "#e3f2fd" }],
            radius: 4,
          }),
          frame("tag2", [text("t2", "TypeScript")], {
            fills: [{ type: "solid", color: "#e8f5e9" }],
            radius: 4,
          }),
          frame("tag3", [text("t3", "Node.js")], {
            fills: [{ type: "solid", color: "#fff3e0" }],
            radius: 4,
          }),
        ], { layout: "horizontal" }),
      );
      const result = normalizeSchema(raw);
      expect(result.root.semanticName).toBe("Tag List");
    });
  });
});

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function findNode(
  node: { id: string; children?: { id: string; children?: any[] }[] },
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
