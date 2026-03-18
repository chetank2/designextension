import { describe, it, expect } from "vitest";
import { generateImplementationBrief } from "../brief.js";
import { computeRenderSchemaEdits } from "../canvas-utils.js";
import type { RenderSchemaEditsFile } from "../types.js";
import type { UISchemaDocument, UISchemaNode } from "../types.js";

/* ── Helpers ── */

function makeTextNode(id: string, text: string, overrides?: Partial<UISchemaNode>): UISchemaNode {
  return { type: "text" as const, id, text, ...overrides } as UISchemaNode;
}

function makeFrameNode(id: string, children: UISchemaNode[], overrides?: Record<string, unknown>): UISchemaNode {
  return { type: "frame" as const, id, children, ...overrides } as unknown as UISchemaNode;
}

function makeDocument(overrides?: Partial<UISchemaDocument>): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "TestComponent",
    sourceFile: "src/components/TestComponent.tsx",
    scenarioName: "Default",
    root: makeFrameNode("root", [
      makeTextNode("text-1", "Hello World"),
    ]),
    ...overrides,
  };
}

/* ── computeRenderSchemaEdits ── */

describe("computeRenderSchemaEdits", () => {
  it("returns empty array for identical documents", () => {
    const doc = makeDocument();
    const edits = computeRenderSchemaEdits(doc, doc);
    expect(edits).toEqual([]);
  });

  it("detects text content change", () => {
    const original = makeDocument();
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Updated Text"),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const textEdit = edits.find((e) => e.nodeId === "text-1" && e.kind === "text.content");
    expect(textEdit).toBeDefined();
    expect(textEdit!.before).toBe("Hello World");
    expect(textEdit!.after).toBe("Updated Text");
  });

  it("detects deleted nodes", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello"),
        makeTextNode("text-2", "World"),
      ]),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello"),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const deleted = edits.find((e) => e.nodeId === "text-2" && e.kind === "node.deleted");
    expect(deleted).toBeDefined();
    expect(deleted!.after).toBeNull();
  });

  it("detects created nodes", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello"),
      ]),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello"),
        makeTextNode("text-new", "New node"),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const created = edits.find((e) => e.nodeId === "text-new" && e.kind === "node.created");
    expect(created).toBeDefined();
    expect(created!.before).toBeNull();
  });

  it("detects node name change", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { name: "label" }),
      ]),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { name: "title" }),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const nameEdit = edits.find((e) => e.nodeId === "text-1" && e.kind === "node.name");
    expect(nameEdit).toBeDefined();
    expect(nameEdit!.before).toBe("label");
    expect(nameEdit!.after).toBe("title");
  });

  it("detects visibility change", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { visible: true }),
      ]),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { visible: false }),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const visEdit = edits.find((e) => e.nodeId === "text-1" && e.kind === "node.visible");
    expect(visEdit).toBeDefined();
    expect(visEdit!.before).toBe(true);
    expect(visEdit!.after).toBe(false);
  });

  it("detects layout direction change on frame nodes", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [], { layout: "vertical" }),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [], { layout: "horizontal" }),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const layoutEdit = edits.find((e) => e.nodeId === "root" && e.kind === "layout.direction");
    expect(layoutEdit).toBeDefined();
    expect(layoutEdit!.before).toBe("vertical");
    expect(layoutEdit!.after).toBe("horizontal");
  });

  it("detects font size change on text nodes", () => {
    const original = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { fontSize: 14 }),
      ]),
    });
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Hello", { fontSize: 18 }),
      ]),
    });
    const edits = computeRenderSchemaEdits(original, current);
    const sizeEdit = edits.find((e) => e.nodeId === "text-1" && e.kind === "text.fontSize");
    expect(sizeEdit).toBeDefined();
    expect(sizeEdit!.before).toBe(14);
    expect(sizeEdit!.after).toBe(18);
  });
});

/* ── generateImplementationBrief ── */

describe("generateImplementationBrief", () => {
  it("produces a brief string containing component and schema information", () => {
    const editsFile: RenderSchemaEditsFile = {
      generatedAt: "2026-03-16T00:00:00.000Z",
      componentId: "TestComponent",
      sourceFile: "src/components/TestComponent.tsx",
      scenarioName: "Default",
      schemaPath: "/workspace/.scenario/TestComponent.Default.render-schema.json",
      changes: [],
    };
    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("TestComponent.tsx");
    expect(brief).toContain("Default");
    expect(brief).toContain("TestComponent");
    expect(brief).toContain("Schema file:");
    expect(brief).toContain("Apply these changes:");
  });

  it("includes change descriptions in the brief", () => {
    const editsFile: RenderSchemaEditsFile = {
      generatedAt: "2026-03-16T00:00:00.000Z",
      componentId: "TestComponent",
      sourceFile: "src/components/TestComponent.tsx",
      scenarioName: "Default",
      schemaPath: "/workspace/.scenario/TestComponent.Default.render-schema.json",
      changes: [
        { nodeId: "text-1", kind: "text.content", before: "Hello", after: "World" },
        { nodeId: "root", kind: "layout.direction", before: "vertical", after: "horizontal" },
      ],
    };
    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("text-1");
    expect(brief).toContain("text.content");
    expect(brief).toContain('"Hello"');
    expect(brief).toContain('"World"');
    expect(brief).toContain("layout.direction");
  });

  it("includes constraint guidance", () => {
    const editsFile: RenderSchemaEditsFile = {
      generatedAt: "2026-03-16T00:00:00.000Z",
      componentId: "TestComponent",
      sourceFile: "src/components/TestComponent.tsx",
      scenarioName: "Default",
      schemaPath: "/workspace/.scenario/TestComponent.Default.render-schema.json",
      changes: [],
    };
    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("Preserve unrelated behavior");
    expect(brief).toContain("Keep public component APIs unchanged");
    expect(brief).toContain("conservative code changes");
  });

  it("derives the edits file name from the schema path", () => {
    const editsFile: RenderSchemaEditsFile = {
      generatedAt: "2026-03-16T00:00:00.000Z",
      componentId: "TestComponent",
      sourceFile: "src/components/TestComponent.tsx",
      scenarioName: "Default",
      schemaPath: "/workspace/.scenario/TestComponent.Default.render-schema.json",
      changes: [],
    };
    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("TestComponent.Default.render-schema.edits.json");
  });

  it("formats each change as a bullet point", () => {
    const editsFile: RenderSchemaEditsFile = {
      generatedAt: "2026-03-16T00:00:00.000Z",
      componentId: "Comp",
      sourceFile: "src/Comp.tsx",
      scenarioName: "Hover",
      schemaPath: "/workspace/Comp.Hover.json",
      changes: [
        { nodeId: "n1", kind: "text.content", before: "a", after: "b" },
      ],
    };
    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("- n1: text.content from");
  });
});

/* ── buildEditsFile (tested indirectly via computeRenderSchemaEdits + brief) ── */

describe("buildEditsFile integration", () => {
  it("roundtrips: edits from two docs feed into brief generation", () => {
    const original = makeDocument();
    const current = makeDocument({
      root: makeFrameNode("root", [
        makeTextNode("text-1", "Changed"),
      ]),
    });
    const changes = computeRenderSchemaEdits(original, current);

    const editsFile: RenderSchemaEditsFile = {
      generatedAt: new Date().toISOString(),
      componentId: current.componentId,
      sourceFile: current.sourceFile,
      scenarioName: current.scenarioName,
      schemaPath: "/workspace/TestComponent.Default.render-schema.json",
      changes,
    };

    const brief = generateImplementationBrief(editsFile);
    expect(brief).toContain("text.content");
    expect(brief).toContain('"Hello World"');
    expect(brief).toContain('"Changed"');
    expect(brief).toContain("TestComponent");
    expect(brief).toContain("Default");
  });
});
