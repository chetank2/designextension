import { describe, it, expect } from "vitest";
import { generatePatchIntent } from "../writeback.js";
import { generateWritebackBrief } from "../writeback-brief.js";
import type { UISchemaDocument } from "ui-schema";
import type { PatchIntentFile } from "../types.js";

function makeDoc(overrides?: Partial<UISchemaDocument>): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "Button",
    sourceFile: "src/Button.tsx",
    scenarioName: "default",
    root: {
      type: "frame",
      id: "root",
      layout: "horizontal",
      gap: 8,
      children: [
        { type: "text", id: "label", text: "Click me", fontSize: 14, color: "#000" },
      ],
    },
    ...overrides,
  };
}

describe("generatePatchIntent", () => {
  it("returns undefined when schemas are identical", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    expect(generatePatchIntent(base, edited, "/path/to/sidecar.json")).toBeUndefined();
  });

  it("detects text changes", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame" && edited.root.children[0].type === "text") {
      edited.root.children[0].text = "Submit";
    }
    const intent = generatePatchIntent(base, edited, "/path/to/sidecar.json");
    expect(intent).toBeDefined();
    expect(intent!.changeSet).toHaveLength(1);
    expect(intent!.changeSet[0].nodeId).toBe("label");
    expect(intent!.changeSet[0].changeKind).toBe("text");
    expect(intent!.changeSet[0].field).toBe("text");
    expect(intent!.changeSet[0].before).toBe("Click me");
    expect(intent!.changeSet[0].after).toBe("Submit");
  });

  it("detects style changes", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame" && edited.root.children[0].type === "text") {
      edited.root.children[0].color = "#ff0000";
    }
    const intent = generatePatchIntent(base, edited, "/sidecar.json");
    expect(intent).toBeDefined();
    expect(intent!.changeSet[0].changeKind).toBe("style");
    expect(intent!.changeSet[0].field).toBe("color");
  });

  it("detects layout changes", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame") {
      edited.root.gap = 16;
    }
    const intent = generatePatchIntent(base, edited, "/sidecar.json");
    expect(intent).toBeDefined();
    expect(intent!.changeSet[0].changeKind).toBe("layout");
    expect(intent!.changeSet[0].field).toBe("gap");
    expect(intent!.changeSet[0].before).toBe(8);
    expect(intent!.changeSet[0].after).toBe(16);
  });

  it("detects multiple changes across nodes", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame") {
      edited.root.gap = 24;
      if (edited.root.children[0].type === "text") {
        edited.root.children[0].text = "OK";
        edited.root.children[0].fontSize = 18;
      }
    }
    const intent = generatePatchIntent(base, edited, "/sidecar.json");
    expect(intent).toBeDefined();
    expect(intent!.changeSet.length).toBe(3);
  });

  it("classifies token references as deterministic", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame" && edited.root.children[0].type === "text") {
      edited.root.children[0].color = "var(--color-primary)";
    }
    const intent = generatePatchIntent(base, edited, "/sidecar.json");
    expect(intent).toBeDefined();
    expect(intent!.changeSet[0].suggestedTarget).toBe("token-reference");
    expect(intent!.changeSet[0].suggestedStrategy).toBe("deterministic");
  });

  it("populates componentId, scenarioName, sourceFile from edited schema", () => {
    const base = makeDoc();
    const edited = structuredClone(base);
    if (edited.root.type === "frame" && edited.root.children[0].type === "text") {
      edited.root.children[0].text = "New";
    }
    const intent = generatePatchIntent(base, edited, "/my/sidecar.json");
    expect(intent!.componentId).toBe("Button");
    expect(intent!.scenarioName).toBe("default");
    expect(intent!.sourceFile).toBe("src/Button.tsx");
    expect(intent!.sidecarPath).toBe("/my/sidecar.json");
  });
});

describe("generateWritebackBrief", () => {
  it("generates markdown with component context", () => {
    const intent: PatchIntentFile = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      componentId: "Button",
      scenarioName: "default",
      sourceFile: "src/Button.tsx",
      sidecarPath: "/path/sidecar.json",
      changeSet: [
        {
          nodeId: "label",
          changeKind: "text",
          field: "text",
          before: "Click",
          after: "Submit",
          confidence: "medium",
          suggestedTarget: "component-props",
          suggestedStrategy: "llm-recommended",
          reason: "Text change may map to a component prop",
        },
      ],
    };
    const brief = generateWritebackBrief(intent);
    expect(brief).toContain("# Change Brief: Button");
    expect(brief).toContain("src/Button.tsx");
    expect(brief).toContain("Submit");
    expect(brief).toContain("Click");
    expect(brief).toContain("LLM-recommended");
    expect(brief).toContain("Constraints");
  });

  it("groups changes by kind in summary", () => {
    const intent: PatchIntentFile = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      componentId: "Card",
      scenarioName: "hover",
      sourceFile: "src/Card.tsx",
      sidecarPath: "/path/sidecar.json",
      changeSet: [
        {
          nodeId: "bg", changeKind: "style", field: "color", before: "#000", after: "#fff",
          confidence: "medium", suggestedTarget: "className-style-literal",
          suggestedStrategy: "llm-recommended", reason: "test",
        },
        {
          nodeId: "bg", changeKind: "style", field: "opacity", before: 1, after: 0.5,
          confidence: "medium", suggestedTarget: "className-style-literal",
          suggestedStrategy: "llm-recommended", reason: "test",
        },
        {
          nodeId: "title", changeKind: "text", field: "text", before: "A", after: "B",
          confidence: "medium", suggestedTarget: "component-props",
          suggestedStrategy: "llm-recommended", reason: "test",
        },
      ],
    };
    const brief = generateWritebackBrief(intent);
    expect(brief).toContain("**style**: 2 changes");
    expect(brief).toContain("**text**: 1 change");
  });

  it("includes storybook file hint when target includes storybook-args", () => {
    const intent: PatchIntentFile = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      componentId: "Input",
      scenarioName: "default",
      sourceFile: "src/Input.tsx",
      sidecarPath: "/path/sidecar.json",
      changeSet: [
        {
          nodeId: "field", changeKind: "text", field: "text", before: "old", after: "new",
          confidence: "medium", suggestedTarget: "storybook-args",
          suggestedStrategy: "deterministic", reason: "test",
        },
      ],
    };
    const brief = generateWritebackBrief(intent);
    expect(brief).toContain("*.stories.tsx");
  });

  it("separates deterministic, llm-recommended, and manual-review sections", () => {
    const intent: PatchIntentFile = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      componentId: "X",
      scenarioName: "default",
      sourceFile: "src/X.tsx",
      sidecarPath: "/path/sidecar.json",
      changeSet: [
        {
          nodeId: "a", changeKind: "style", field: "color", before: "#000", after: "var(--blue)",
          confidence: "high", suggestedTarget: "token-reference",
          suggestedStrategy: "deterministic", reason: "token",
        },
        {
          nodeId: "b", changeKind: "text", field: "text", before: "x", after: "y",
          confidence: "medium", suggestedTarget: "component-props",
          suggestedStrategy: "llm-recommended", reason: "prop",
        },
        {
          nodeId: "c", changeKind: "style", field: "fills", before: [], after: [{}, {}],
          confidence: "low", suggestedTarget: "className-style-literal",
          suggestedStrategy: "manual-review", reason: "complex",
        },
      ],
    };
    const brief = generateWritebackBrief(intent);
    expect(brief).toContain("Auto-applicable (1)");
    expect(brief).toContain("LLM-recommended (1)");
    expect(brief).toContain("Manual review (1)");
  });
});
