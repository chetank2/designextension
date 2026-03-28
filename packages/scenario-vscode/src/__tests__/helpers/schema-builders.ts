import type { UISchemaDocument } from "ui-schema";

/**
 * Build a UISchemaDocument with sensible defaults.
 */
export function buildSchema(
  root: UISchemaDocument["root"],
  overrides?: Partial<Omit<UISchemaDocument, "root">>,
): UISchemaDocument {
  return {
    version: "0.1",
    componentId: overrides?.componentId ?? "TestComponent",
    sourceFile: overrides?.sourceFile ?? "src/TestComponent.tsx",
    scenarioName: overrides?.scenarioName ?? "default",
    width: overrides?.width,
    height: overrides?.height,
    meta: overrides?.meta,
    root,
  };
}

/**
 * Build a simple frame with text children — the minimal passing normalization case.
 */
export function buildPassingSchema(childCount = 2): UISchemaDocument {
  const children: UISchemaDocument["root"][] = [];
  for (let i = 0; i < childCount; i++) {
    children.push({
      type: "text",
      id: `text-${i}`,
      name: `label-${i}`,
      text: `Text ${i}`,
    });
  }
  return buildSchema({
    type: "frame",
    id: "root",
    name: "header",
    layout: "horizontal",
    children,
  });
}

/**
 * Build a schema with an empty frame (fails normalization).
 */
export function buildEmptyFrameSchema(): UISchemaDocument {
  return buildSchema({
    type: "frame",
    id: "root",
    children: [],
  });
}

/**
 * Build a schema with advanced grid layout (partial renderer reliability).
 */
export function buildAdvancedGridSchema(): UISchemaDocument {
  return buildSchema({
    type: "frame",
    id: "root",
    styleHints: { css: { display: "grid", gridAutoFlow: "dense" } },
    children: [],
  });
}

/**
 * Build a schema with simple grid layout (passes renderer with notes).
 */
export function buildSimpleGridSchema(): UISchemaDocument {
  return buildSchema({
    type: "frame",
    id: "root",
    styleHints: { css: { display: "grid" } },
    children: [],
  });
}

/**
 * Build a schema with unsupported effects.
 */
export function buildUnsupportedEffectsSchema(): UISchemaDocument {
  return buildSchema({
    type: "frame",
    id: "root",
    children: [
      {
        type: "rect",
        id: "shape",
        effects: [{ type: "glow" as never, value: "10px" }],
      } as unknown as UISchemaDocument["root"],
    ],
  });
}

/**
 * Build a schema with complex fill stacks.
 */
export function buildComplexPaintSchema(): UISchemaDocument {
  return buildSchema({
    type: "frame",
    id: "root",
    children: [
      {
        type: "rect",
        id: "shape",
        fills: [
          { type: "solid", color: "#111" },
          { type: "solid", color: "#222" },
          { type: "solid", color: "#333" },
        ],
      } as UISchemaDocument["root"],
    ],
  });
}
