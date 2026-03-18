import type { PropSchema, ComponentScenario } from "scenario-core";
import type { DesignNode } from "ui-schema";
import type {
  AxisConfig,
  ComponentCanvasVariant,
  RenderSchemaEdit,
  UISchemaDocument,
  UISchemaNode,
} from "./types.js";

function walkNodes(node: UISchemaNode, visit: (node: UISchemaNode) => void): void {
  visit(node);

  if (node.type === "frame") {
    for (const child of node.children) {
      walkNodes(child, visit);
    }
  }
}

function flattenNodes(document: UISchemaDocument): Map<string, UISchemaNode> {
  const nodes = new Map<string, UISchemaNode>();
  walkNodes(document.root, (node) => {
    nodes.set(node.id, node);
  });
  return nodes;
}

function compareSimpleField(
  edits: RenderSchemaEdit[],
  nodeId: string,
  kind: string,
  before: unknown,
  after: unknown,
): void {
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    edits.push({ nodeId, kind, before, after });
  }
}

function diffNode(
  original: UISchemaNode,
  current: UISchemaNode,
  edits: RenderSchemaEdit[],
): void {
  compareSimpleField(edits, original.id, "node.name", original.name ?? null, current.name ?? null);
  compareSimpleField(edits, original.id, "node.visible", original.visible ?? true, current.visible ?? true);

  if (original.type !== current.type) {
    edits.push({
      nodeId: original.id,
      kind: "node.type",
      before: original.type,
      after: current.type,
    });
    return;
  }

  if (original.type === "frame" && current.type === "frame") {
    compareSimpleField(edits, original.id, "layout.direction", original.layout ?? "vertical", current.layout ?? "vertical");
    compareSimpleField(edits, original.id, "layout.gap", original.gap ?? 0, current.gap ?? 0);
    compareSimpleField(edits, original.id, "layout.padding", original.padding ?? null, current.padding ?? null);
    compareSimpleField(edits, original.id, "style.fill", original.fills ?? [], current.fills ?? []);
    compareSimpleField(edits, original.id, "style.stroke", original.strokes ?? [], current.strokes ?? []);
    compareSimpleField(edits, original.id, "style.radius", original.radius ?? 0, current.radius ?? 0);
    compareSimpleField(edits, original.id, "layout.width", original.width ?? null, current.width ?? null);
    compareSimpleField(edits, original.id, "layout.height", original.height ?? null, current.height ?? null);
  }

  if (original.type === "text" && current.type === "text") {
    compareSimpleField(edits, original.id, "text.content", original.text, current.text);
    compareSimpleField(edits, original.id, "text.fontSize", original.fontSize ?? null, current.fontSize ?? null);
    compareSimpleField(edits, original.id, "text.fontWeight", original.fontWeight ?? null, current.fontWeight ?? null);
    compareSimpleField(edits, original.id, "text.color", original.color ?? null, current.color ?? null);
    compareSimpleField(edits, original.id, "text.align", original.textAlign ?? "left", current.textAlign ?? "left");
  }

  if (original.type === "rect" && current.type === "rect") {
    compareSimpleField(edits, original.id, "style.fill", original.fills ?? [], current.fills ?? []);
    compareSimpleField(edits, original.id, "style.stroke", original.strokes ?? [], current.strokes ?? []);
    compareSimpleField(edits, original.id, "style.radius", original.radius ?? 0, current.radius ?? 0);
    compareSimpleField(edits, original.id, "layout.width", original.width ?? null, current.width ?? null);
    compareSimpleField(edits, original.id, "layout.height", original.height ?? null, current.height ?? null);
  }

  if (original.type === "image" && current.type === "image") {
    compareSimpleField(edits, original.id, "image.src", original.src ?? null, current.src ?? null);
    compareSimpleField(edits, original.id, "image.alt", original.alt ?? null, current.alt ?? null);
    compareSimpleField(edits, original.id, "style.radius", original.radius ?? 0, current.radius ?? 0);
    compareSimpleField(edits, original.id, "layout.width", original.width ?? null, current.width ?? null);
    compareSimpleField(edits, original.id, "layout.height", original.height ?? null, current.height ?? null);
  }
}

export function computeRenderSchemaEdits(
  original: UISchemaDocument,
  current: UISchemaDocument,
): RenderSchemaEdit[] {
  const edits: RenderSchemaEdit[] = [];
  const originalNodes = flattenNodes(original);
  const currentNodes = flattenNodes(current);

  for (const [nodeId, originalNode] of originalNodes.entries()) {
    const currentNode = currentNodes.get(nodeId);
    if (!currentNode) {
      edits.push({
        nodeId,
        kind: "node.deleted",
        before: originalNode,
        after: null,
      });
      continue;
    }

    diffNode(originalNode, currentNode, edits);
  }

  for (const [nodeId, currentNode] of currentNodes.entries()) {
    if (!originalNodes.has(nodeId)) {
      edits.push({
        nodeId,
        kind: "node.created",
        before: null,
        after: currentNode,
      });
    }
  }

  return edits;
}

/* ── Axis derivation for variant matrix ── */

export function deriveAxisConfig(
  propSchema: PropSchema,
  scenarios: ComponentScenario[],
): AxisConfig {
  const drivers: Array<{ property: string; values: string[] }> = [];

  for (const [propName, field] of Object.entries(propSchema)) {
    if (field.type !== "enum" && field.type !== "boolean") {
      continue;
    }

    const realizedValues = Array.from(
      new Set(
        scenarios
          .map((scenario) => {
            const merged = { ...scenario.conditions, ...scenario.props } as Record<string, unknown>;
            const value = merged[propName];
            if (value === undefined || value === null) {
              return undefined;
            }
            return String(value);
          })
          .filter((value): value is string => Boolean(value)),
      ),
    );

    if (realizedValues.length === 0) {
      continue;
    }

    if (field.type === "enum" && field.values?.length) {
      const ordered = field.values
        .map(String)
        .filter((value) => realizedValues.includes(value));
      drivers.push({ property: propName, values: ordered });
    } else {
      const ordered = ["true", "false"].filter((value) => realizedValues.includes(value));
      drivers.push({ property: propName, values: ordered });
    }
  }

  drivers.sort((a, b) => b.values.length - a.values.length);

  if (drivers.length === 0) {
    return { xAxis: null, yAxis: null, additional: [] };
  }

  if (drivers.length === 1) {
    return { xAxis: drivers[0], yAxis: null, additional: [] };
  }

  return {
    xAxis: drivers[0],
    yAxis: drivers[1],
    additional: drivers.slice(2),
  };
}

export function matchVariantToCell(
  variant: ComponentCanvasVariant,
  xProp: string | null,
  xValue: string | null,
  yProp: string | null,
  yValue: string | null,
): boolean {
  const props = variant.mergedProps;

  if (xProp && xValue !== null) {
    const val = String(props[xProp] ?? "");
    if (val !== xValue) return false;
  }

  if (yProp && yValue !== null) {
    const val = String(props[yProp] ?? "");
    if (val !== yValue) return false;
  }

  return true;
}

/* ── Variant confidence computation ── */

function collectDesignConfidences(node: DesignNode, out: string[]): void {
  out.push(node.confidence);
  if (node.children) {
    for (const child of node.children) {
      collectDesignConfidences(child, out);
    }
  }
}

export function computeVariantConfidence(
  variant: ComponentCanvasVariant,
): "defined" | "partial" | "inferred" | "unknown" {
  if (!variant.designSchema || !variant.designSchema.root) {
    return "unknown";
  }

  const confidences: string[] = [];
  collectDesignConfidences(variant.designSchema.root, confidences);

  if (confidences.length === 0) {
    return "unknown";
  }

  const exactCount = confidences.filter((c) => c === "exact").length;
  const total = confidences.length;

  if (exactCount === total) {
    return "defined";
  }
  if (exactCount >= total * 0.5) {
    return "partial";
  }
  return "inferred";
}

/* ── Group variants by axis grid ── */

export function groupVariantsByAxes(
  variants: ComponentCanvasVariant[],
  axisConfig: AxisConfig,
): {
  gridVariants: Array<{
    variant: ComponentCanvasVariant;
    index: number;
    xValue: string | null;
    yValue: string | null;
  }>;
  ungroupedVariants: Array<{
    variant: ComponentCanvasVariant;
    index: number;
  }>;
} {
  const xAxis = axisConfig.xAxis;
  const yAxis = axisConfig.yAxis;

  if (!xAxis && !yAxis) {
    return {
      gridVariants: [],
      ungroupedVariants: variants.map((variant, index) => ({ variant, index })),
    };
  }

  const xValues = xAxis ? xAxis.values : [null];
  const yValues = yAxis ? yAxis.values : [null];

  const gridVariants: Array<{
    variant: ComponentCanvasVariant;
    index: number;
    xValue: string | null;
    yValue: string | null;
  }> = [];
  const placedIndices = new Set<number>();

  for (const yVal of yValues) {
    for (const xVal of xValues) {
      for (let i = 0; i < variants.length; i++) {
        if (placedIndices.has(i)) continue;
        const matched = matchVariantToCell(
          variants[i],
          xAxis ? xAxis.property : null,
          xVal,
          yAxis ? yAxis.property : null,
          yVal,
        );
        if (matched) {
          gridVariants.push({
            variant: variants[i],
            index: i,
            xValue: xVal,
            yValue: yVal,
          });
          placedIndices.add(i);
          break; // one variant per cell
        }
      }
    }
  }

  const ungroupedVariants = variants
    .map((variant, index) => ({ variant, index }))
    .filter(({ index }) => !placedIndices.has(index));

  return { gridVariants, ungroupedVariants };
}
