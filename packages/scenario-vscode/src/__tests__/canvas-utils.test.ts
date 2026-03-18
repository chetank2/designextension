import { describe, it, expect } from "vitest";
import type { PropSchema, ComponentScenario } from "scenario-core";
import type {
  AxisConfig,
  UISchemaDocument,
  UISchemaNode,
  ComponentCanvasVariant,
} from "../types.js";
import {
  deriveAxisConfig,
  matchVariantToCell,
  computeRenderSchemaEdits,
  computeVariantConfidence,
  groupVariantsByAxes,
} from "../canvas-utils.js";

/* ── Helpers ── */

function makeDoc(overrides?: Partial<UISchemaDocument>): UISchemaDocument {
  return {
    version: "0.1",
    componentId: "Test",
    sourceFile: "test.tsx",
    scenarioName: "default",
    root: {
      id: "root-1",
      type: "frame",
      layout: "vertical",
      children: [],
    },
    ...overrides,
  };
}

function makeScenario(
  overrides?: Partial<ComponentScenario>,
): ComponentScenario {
  return {
    scenarioName: "default",
    derivedFrom: null,
    priority: "standard",
    description: "",
    conditions: {},
    props: {},
    mockData: {},
    visualChanges: [],
    preserveBehavior: [],
    conditionalLogic: [],
    notes: [],
    status: "draft",
    ...overrides,
  };
}

function makeVariant(
  mergedProps: Record<string, unknown>,
  overrides?: Partial<ComponentCanvasVariant>,
): ComponentCanvasVariant {
  return {
    scenarioName: "test",
    mergedProps,
    schema: makeDoc(),
    confidence: "unknown",
    ...overrides,
  };
}

/* ══════════════════════════════════════════════════════════════════
   deriveAxisConfig
   ══════════════════════════════════════════════════════════════════ */

describe("deriveAxisConfig", () => {
  it("two enum props: first goes to xAxis, second to yAxis", () => {
    const propSchema: PropSchema = {
      size: { type: "enum", values: ["sm", "md", "lg"] },
      variant: { type: "enum", values: ["primary", "secondary"] },
    };
    const scenarios = [
      makeScenario({ props: { size: "sm", variant: "primary" } }),
      makeScenario({ props: { size: "md", variant: "secondary" } }),
      makeScenario({ props: { size: "lg", variant: "primary" } }),
    ];

    const config = deriveAxisConfig(propSchema, scenarios);

    // size has 3 values, variant has 2 -> size is xAxis (sorted by count desc)
    expect(config.xAxis).not.toBeNull();
    expect(config.xAxis!.property).toBe("size");
    expect(config.xAxis!.values).toEqual(["sm", "md", "lg"]);

    expect(config.yAxis).not.toBeNull();
    expect(config.yAxis!.property).toBe("variant");
    expect(config.yAxis!.values).toEqual(["primary", "secondary"]);

    expect(config.additional).toEqual([]);
  });

  it("one enum prop + one boolean: enum on xAxis, boolean on yAxis", () => {
    const propSchema: PropSchema = {
      disabled: { type: "boolean" },
      size: { type: "enum", values: ["sm", "md", "lg"] },
    };
    const scenarios = [
      makeScenario({ props: { size: "sm", disabled: true } }),
      makeScenario({ props: { size: "md", disabled: false } }),
      makeScenario({ props: { size: "lg", disabled: true } }),
    ];

    const config = deriveAxisConfig(propSchema, scenarios);

    expect(config.xAxis).not.toBeNull();
    expect(config.xAxis!.property).toBe("size");
    expect(config.xAxis!.values).toEqual(["sm", "md", "lg"]);

    expect(config.yAxis).not.toBeNull();
    expect(config.yAxis!.property).toBe("disabled");
    expect(config.yAxis!.values).toEqual(["true", "false"]);
  });

  it("single enum prop: xAxis only, yAxis null", () => {
    const propSchema: PropSchema = {
      color: { type: "enum", values: ["red", "blue"] },
    };
    const scenarios = [
      makeScenario({ props: { color: "red" } }),
      makeScenario({ props: { color: "blue" } }),
    ];

    const config = deriveAxisConfig(propSchema, scenarios);

    expect(config.xAxis).not.toBeNull();
    expect(config.xAxis!.property).toBe("color");
    expect(config.yAxis).toBeNull();
    expect(config.additional).toEqual([]);
  });

  it("no enum/boolean props: both axes null", () => {
    const propSchema: PropSchema = {
      label: { type: "string" },
      count: { type: "number" },
    };
    const scenarios = [
      makeScenario({ props: { label: "hello", count: 5 } }),
    ];

    const config = deriveAxisConfig(propSchema, scenarios);

    expect(config.xAxis).toBeNull();
    expect(config.yAxis).toBeNull();
    expect(config.additional).toEqual([]);
  });

  it("three+ props: two on axes, rest in additional", () => {
    const propSchema: PropSchema = {
      size: { type: "enum", values: ["sm", "md", "lg"] },
      variant: { type: "enum", values: ["primary", "secondary"] },
      rounded: { type: "boolean" },
    };
    const scenarios = [
      makeScenario({
        props: { size: "sm", variant: "primary", rounded: true },
      }),
      makeScenario({
        props: { size: "md", variant: "secondary", rounded: false },
      }),
      makeScenario({
        props: { size: "lg", variant: "primary", rounded: true },
      }),
    ];

    const config = deriveAxisConfig(propSchema, scenarios);

    expect(config.xAxis).not.toBeNull();
    expect(config.yAxis).not.toBeNull();
    expect(config.additional).toHaveLength(1);

    // All three prop names should be covered
    const allProps = [
      config.xAxis!.property,
      config.yAxis!.property,
      ...config.additional.map((a) => a.property),
    ];
    expect(allProps).toContain("size");
    expect(allProps).toContain("variant");
    expect(allProps).toContain("rounded");
  });

  it("empty scenarios: no realized values, both axes null", () => {
    const propSchema: PropSchema = {
      size: { type: "enum", values: ["sm", "md", "lg"] },
      variant: { type: "enum", values: ["primary", "secondary"] },
    };

    const config = deriveAxisConfig(propSchema, []);

    expect(config.xAxis).toBeNull();
    expect(config.yAxis).toBeNull();
    expect(config.additional).toEqual([]);
  });
});

/* ══════════════════════════════════════════════════════════════════
   matchVariantToCell
   ══════════════════════════════════════════════════════════════════ */

describe("matchVariantToCell", () => {
  it("matches when variant mergedProps match both x and y values", () => {
    const variant = makeVariant({ size: "md", variant: "primary" });
    expect(matchVariantToCell(variant, "size", "md", "variant", "primary")).toBe(
      true,
    );
  });

  it("returns false when x value doesn't match", () => {
    const variant = makeVariant({ size: "sm", variant: "primary" });
    expect(matchVariantToCell(variant, "size", "md", "variant", "primary")).toBe(
      false,
    );
  });

  it("returns false when y value doesn't match", () => {
    const variant = makeVariant({ size: "md", variant: "secondary" });
    expect(matchVariantToCell(variant, "size", "md", "variant", "primary")).toBe(
      false,
    );
  });

  it("handles null xProp (no x axis): matches any", () => {
    const variant = makeVariant({ size: "md" });
    expect(matchVariantToCell(variant, null, null, "size", "md")).toBe(true);
  });

  it("handles null yProp (no y axis): matches any", () => {
    const variant = makeVariant({ size: "md" });
    expect(matchVariantToCell(variant, "size", "md", null, null)).toBe(true);
  });

  it("handles missing prop in variant's mergedProps", () => {
    const variant = makeVariant({});
    // Missing prop stringifies to "" which won't match "md"
    expect(matchVariantToCell(variant, "size", "md", null, null)).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════
   computeRenderSchemaEdits
   ══════════════════════════════════════════════════════════════════ */

describe("computeRenderSchemaEdits", () => {
  it("identical documents: empty edits array", () => {
    const doc = makeDoc();
    const edits = computeRenderSchemaEdits(doc, structuredClone(doc));
    expect(edits).toEqual([]);
  });

  it("changed node property (text content): returns edit with before/after", () => {
    const original = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-1", type: "text", text: "Hello" },
        ],
      },
    });
    const current = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-1", type: "text", text: "World" },
        ],
      },
    });

    const edits = computeRenderSchemaEdits(original, current);

    const textEdit = edits.find(
      (e) => e.nodeId === "text-1" && e.kind === "text.content",
    );
    expect(textEdit).toBeDefined();
    expect(textEdit!.before).toBe("Hello");
    expect(textEdit!.after).toBe("World");
  });

  it("added child node: returns 'node.created' edit", () => {
    const original = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [],
      },
    });
    const current = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-new", type: "text", text: "Added" },
        ],
      },
    });

    const edits = computeRenderSchemaEdits(original, current);

    const addEdit = edits.find(
      (e) => e.nodeId === "text-new" && e.kind === "node.created",
    );
    expect(addEdit).toBeDefined();
    expect(addEdit!.before).toBeNull();
    expect(addEdit!.after).toEqual({
      id: "text-new",
      type: "text",
      text: "Added",
    });
  });

  it("removed child node: returns 'node.deleted' edit", () => {
    const original = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-gone", type: "text", text: "Bye" },
        ],
      },
    });
    const current = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [],
      },
    });

    const edits = computeRenderSchemaEdits(original, current);

    const removeEdit = edits.find(
      (e) => e.nodeId === "text-gone" && e.kind === "node.deleted",
    );
    expect(removeEdit).toBeDefined();
    expect(removeEdit!.before).toEqual({
      id: "text-gone",
      type: "text",
      text: "Bye",
    });
    expect(removeEdit!.after).toBeNull();
  });

  it("multiple changes: returns all edits", () => {
    const original = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-1", type: "text", text: "Original" },
          { id: "text-2", type: "text", text: "Remove me" },
        ],
      },
    });
    const current = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        children: [
          { id: "text-1", type: "text", text: "Changed" },
          { id: "text-3", type: "text", text: "New node" },
        ],
      },
    });

    const edits = computeRenderSchemaEdits(original, current);

    // Should have: text-1 changed, text-2 deleted, text-3 created
    expect(
      edits.find(
        (e) => e.nodeId === "text-1" && e.kind === "text.content",
      ),
    ).toBeDefined();
    expect(
      edits.find(
        (e) => e.nodeId === "text-2" && e.kind === "node.deleted",
      ),
    ).toBeDefined();
    expect(
      edits.find(
        (e) => e.nodeId === "text-3" && e.kind === "node.created",
      ),
    ).toBeDefined();
  });

  it("changed root-level frame properties (no node changes)", () => {
    const original = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "vertical",
        gap: 8,
        children: [],
      },
    });
    const current = makeDoc({
      root: {
        id: "root-1",
        type: "frame",
        layout: "horizontal",
        gap: 16,
        children: [],
      },
    });

    const edits = computeRenderSchemaEdits(original, current);

    const layoutEdit = edits.find(
      (e) => e.nodeId === "root-1" && e.kind === "layout.direction",
    );
    expect(layoutEdit).toBeDefined();
    expect(layoutEdit!.before).toBe("vertical");
    expect(layoutEdit!.after).toBe("horizontal");

    const gapEdit = edits.find(
      (e) => e.nodeId === "root-1" && e.kind === "layout.gap",
    );
    expect(gapEdit).toBeDefined();
    expect(gapEdit!.before).toBe(8);
    expect(gapEdit!.after).toBe(16);
  });
});

/* ══════════════════════════════════════════════════════════════════
   computeVariantConfidence
   ══════════════════════════════════════════════════════════════════ */

function makeDesignSchema(rootConfidence: "exact" | "inferred" | "placeholder", children?: Array<{ confidence: "exact" | "inferred" | "placeholder" }>) {
  return {
    version: "0.1" as const,
    componentId: "Test",
    sourceFile: "test.tsx",
    scenarioName: "default",
    root: {
      id: "root",
      semanticName: "Root",
      role: "layout-container" as const,
      confidence: rootConfidence,
      type: "frame" as const,
      children: (children || []).map((c, i) => ({
        id: "child-" + i,
        semanticName: "Child " + i,
        role: "content-block" as const,
        confidence: c.confidence,
        type: "text" as const,
      })),
    },
  };
}

describe("computeVariantConfidence", () => {
  it("returns 'defined' when all nodes are exact", () => {
    const variant = makeVariant({}, {
      designSchema: makeDesignSchema("exact", [
        { confidence: "exact" },
        { confidence: "exact" },
      ]),
    });
    expect(computeVariantConfidence(variant)).toBe("defined");
  });

  it("returns 'partial' when mix of exact and inferred (>= 50% exact)", () => {
    const variant = makeVariant({}, {
      designSchema: makeDesignSchema("exact", [
        { confidence: "exact" },
        { confidence: "inferred" },
      ]),
    });
    // 3 nodes total: root=exact, child0=exact, child1=inferred => 2/3 exact
    expect(computeVariantConfidence(variant)).toBe("partial");
  });

  it("returns 'inferred' when mostly inferred/placeholder", () => {
    const variant = makeVariant({}, {
      designSchema: makeDesignSchema("inferred", [
        { confidence: "inferred" },
        { confidence: "placeholder" },
        { confidence: "inferred" },
      ]),
    });
    // 4 nodes total: 0 exact
    expect(computeVariantConfidence(variant)).toBe("inferred");
  });

  it("returns 'unknown' when no designSchema", () => {
    const variant = makeVariant({});
    expect(computeVariantConfidence(variant)).toBe("unknown");
  });

  it("returns 'defined' for single exact root with no children", () => {
    const variant = makeVariant({}, {
      designSchema: makeDesignSchema("exact"),
    });
    expect(computeVariantConfidence(variant)).toBe("defined");
  });
});

/* ══════════════════════════════════════════════════════════════════
   groupVariantsByAxes
   ══════════════════════════════════════════════════════════════════ */

describe("groupVariantsByAxes", () => {
  it("correctly splits variants into grid vs ungrouped", () => {
    const variants = [
      makeVariant({ size: "sm", color: "red" }, { scenarioName: "sm-red" }),
      makeVariant({ size: "md", color: "blue" }, { scenarioName: "md-blue" }),
      makeVariant({ other: "foo" }, { scenarioName: "no-match" }),
    ];
    const axisConfig: AxisConfig = {
      xAxis: { property: "size", values: ["sm", "md"] },
      yAxis: { property: "color", values: ["red", "blue"] },
      additional: [],
    };

    const result = groupVariantsByAxes(variants, axisConfig);

    expect(result.gridVariants).toHaveLength(2);
    expect(result.gridVariants[0].variant.scenarioName).toBe("sm-red");
    expect(result.gridVariants[0].xValue).toBe("sm");
    expect(result.gridVariants[0].yValue).toBe("red");
    expect(result.gridVariants[1].variant.scenarioName).toBe("md-blue");
    expect(result.gridVariants[1].xValue).toBe("md");
    expect(result.gridVariants[1].yValue).toBe("blue");

    expect(result.ungroupedVariants).toHaveLength(1);
    expect(result.ungroupedVariants[0].variant.scenarioName).toBe("no-match");
  });

  it("puts all variants in ungrouped when no axes", () => {
    const variants = [
      makeVariant({ a: 1 }, { scenarioName: "v1" }),
      makeVariant({ b: 2 }, { scenarioName: "v2" }),
    ];
    const axisConfig: AxisConfig = {
      xAxis: null,
      yAxis: null,
      additional: [],
    };

    const result = groupVariantsByAxes(variants, axisConfig);

    expect(result.gridVariants).toHaveLength(0);
    expect(result.ungroupedVariants).toHaveLength(2);
  });

  it("handles xAxis only (no yAxis)", () => {
    const variants = [
      makeVariant({ size: "sm" }, { scenarioName: "small" }),
      makeVariant({ size: "lg" }, { scenarioName: "large" }),
      makeVariant({ size: "xl" }, { scenarioName: "extra" }),
    ];
    const axisConfig: AxisConfig = {
      xAxis: { property: "size", values: ["sm", "lg"] },
      yAxis: null,
      additional: [],
    };

    const result = groupVariantsByAxes(variants, axisConfig);

    expect(result.gridVariants).toHaveLength(2);
    expect(result.ungroupedVariants).toHaveLength(1);
    expect(result.ungroupedVariants[0].variant.scenarioName).toBe("extra");
  });

  it("keeps unmatched variants in ungrouped even when one row has sparse cells", () => {
    const variants = [
      makeVariant({ size: "sm", tone: "info" }, { scenarioName: "sm-info" }),
      makeVariant({ size: "lg", tone: "info" }, { scenarioName: "lg-info" }),
      makeVariant({ tone: "critical" }, { scenarioName: "critical-only" }),
    ];
    const axisConfig: AxisConfig = {
      xAxis: { property: "size", values: ["sm", "md", "lg"] },
      yAxis: { property: "tone", values: ["info", "critical"] },
      additional: [],
    };

    const result = groupVariantsByAxes(variants, axisConfig);

    expect(result.gridVariants.map((entry) => entry.variant.scenarioName)).toEqual([
      "sm-info",
      "lg-info",
    ]);
    expect(result.ungroupedVariants.map((entry) => entry.variant.scenarioName)).toEqual([
      "critical-only",
    ]);
  });
});
