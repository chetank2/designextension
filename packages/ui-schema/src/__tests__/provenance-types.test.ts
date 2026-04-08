import { describe, it, expect } from "vitest";
import type { UIBaseNode, UISchemaDocument } from "../types.js";

describe("Provenance type extensions", () => {
  it("UIBaseNode.source accepts dataConfidence field", () => {
    const node: Partial<UIBaseNode> = {
      id: "test-1",
      source: {
        component: "Button",
        schemaSource: "extracted",
        dataConfidence: "inferred",
      },
    };
    expect(node.source?.dataConfidence).toBe("inferred");
  });

  it("UIBaseNode.source accepts inferenceReason field", () => {
    const node: Partial<UIBaseNode> = {
      id: "test-2",
      source: {
        component: "Button",
        dataConfidence: "stubbed",
        inferenceReason: "No explicit value; used name-pattern fallback",
      },
    };
    expect(node.source?.inferenceReason).toBe("No explicit value; used name-pattern fallback");
  });

  it("UISchemaDocument.meta accepts propSchemaHash and staleness", () => {
    const doc: Partial<UISchemaDocument> = {
      version: "0.1",
      componentId: "Button",
      sourceFile: "Button.tsx",
      scenarioName: "Default",
      root: { type: "frame", id: "root", children: [] } as any,
      meta: {
        schemaSource: "extracted",
        propSchemaHash: "abc123",
        propSchemaStale: false,
      },
    };
    expect(doc.meta?.propSchemaHash).toBe("abc123");
    expect(doc.meta?.propSchemaStale).toBe(false);
  });
});
