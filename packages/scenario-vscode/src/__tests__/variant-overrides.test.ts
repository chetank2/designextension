import { describe, expect, it } from "vitest";
import type { UIFrameNode, UISchemaDocument, UITextNode } from "ui-schema";
import {
  applyDesignOverridesToSchema,
  computeDesignOverrides,
} from "../variant-overrides.js";

function buildDocument(): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "Card",
    sourceFile: "src/Card.tsx",
    scenarioName: "Default",
    root: {
      id: "root",
      type: "frame",
      layout: "vertical",
      gap: 12,
      padding: { top: 12, right: 12, bottom: 12, left: 12 },
      children: [
        {
          id: "title",
          type: "text",
          text: "Hello",
          color: "#111827",
          fontSize: 16,
        },
      ],
    },
  };
}

describe("variant overrides", () => {
  it("computes overrides only for supported changed fields", () => {
    const original = buildDocument();
    const current = structuredClone(original);
    (current.root as UIFrameNode).gap = 20;
    ((current.root as UIFrameNode).children[0] as UITextNode).color = "#2563eb";

    const overrides = computeDesignOverrides(original, current);

    expect(overrides).toEqual({
      nodes: {
        root: { gap: 20 },
        title: { color: "#2563eb" },
      },
    });
  });

  it("reapplies saved overrides to a fresh schema", () => {
    const original = buildDocument();
    const current = structuredClone(original);
    (current.root as UIFrameNode).padding = { top: 24, right: 16, bottom: 24, left: 16 };
    ((current.root as UIFrameNode).children[0] as UITextNode).text = "Updated";

    const overrides = computeDesignOverrides(original, current);
    const reapplied = applyDesignOverridesToSchema(original, overrides);

    expect((reapplied.root as UIFrameNode).padding).toEqual({ top: 24, right: 16, bottom: 24, left: 16 });
    expect(((reapplied.root as UIFrameNode).children[0] as UITextNode).text).toBe("Updated");
    expect(((original.root as UIFrameNode).children[0] as UITextNode).text).toBe("Hello");
  });

  it("ignores empty override payloads", () => {
    const original = buildDocument();
    expect(applyDesignOverridesToSchema(original, undefined)).toEqual(original);
    expect(computeDesignOverrides(original, original)).toBeUndefined();
  });
});
