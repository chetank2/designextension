import type {
  UIFrameNode,
  UIImageNode,
  UIRectNode,
  UISchemaDocument,
  UISchemaNode,
  UITextNode,
} from "ui-schema";

type SupportedNodeOverride =
  Partial<
    Pick<
      UIFrameNode,
      | "visible"
      | "opacity"
      | "width"
      | "height"
      | "x"
      | "y"
      | "rotation"
      | "scaleX"
      | "scaleY"
      | "layout"
      | "gap"
      | "padding"
      | "margin"
      | "fills"
      | "strokes"
      | "effects"
      | "radius"
      | "alignItems"
      | "justifyContent"
      | "clipContent"
    >
  >
  & Partial<
    Pick<
      UITextNode,
      | "text"
      | "fontSize"
      | "fontWeight"
      | "lineHeight"
      | "letterSpacing"
      | "fontFamily"
      | "color"
      | "textAlign"
      | "margin"
      | "x"
      | "y"
      | "rotation"
      | "scaleX"
      | "scaleY"
      | "visible"
      | "opacity"
      | "width"
    >
  >
  & Partial<
    Pick<
      UIRectNode,
      | "visible"
      | "opacity"
      | "width"
      | "height"
      | "x"
      | "y"
      | "rotation"
      | "scaleX"
      | "scaleY"
      | "margin"
      | "fills"
      | "strokes"
      | "effects"
      | "radius"
      | "clipContent"
    >
  >
  & Partial<
    Pick<
      UIImageNode,
      | "visible"
      | "opacity"
      | "width"
      | "height"
      | "x"
      | "y"
      | "rotation"
      | "scaleX"
      | "scaleY"
      | "margin"
      | "effects"
      | "radius"
      | "clipContent"
      | "src"
      | "alt"
    >
  >;

export interface VariantDesignOverrides {
  nodes: Record<string, SupportedNodeOverride>;
}

const SUPPORTED_KEYS = [
  "visible",
  "opacity",
  "width",
  "height",
  "x",
  "y",
  "rotation",
  "scaleX",
  "scaleY",
  "layout",
  "gap",
  "padding",
  "margin",
  "fills",
  "strokes",
  "effects",
  "radius",
  "alignItems",
  "justifyContent",
  "clipContent",
  "text",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "fontFamily",
  "color",
  "textAlign",
  "src",
  "alt",
] as const;

function walk(node: UISchemaNode, visit: (node: UISchemaNode) => void): void {
  visit(node);
  if (node.type === "frame") {
    node.children.forEach((child) => walk(child, visit));
  }
}

function flatten(document: UISchemaDocument): Map<string, UISchemaNode> {
  const nodes = new Map<string, UISchemaNode>();
  walk(document.root, (node) => nodes.set(node.id, node));
  return nodes;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function valueChanged(before: unknown, after: unknown): boolean {
  return JSON.stringify(before ?? null) !== JSON.stringify(after ?? null);
}

function nodeRecord(node: UISchemaNode): Record<string, unknown> {
  return node as unknown as Record<string, unknown>;
}

function toOverrideShape(input: unknown): VariantDesignOverrides {
  if (!input || typeof input !== "object") {
    return { nodes: {} };
  }
  const rawNodes = (input as { nodes?: unknown }).nodes;
  if (!rawNodes || typeof rawNodes !== "object") {
    return { nodes: {} };
  }
  return {
    nodes: clone(rawNodes as Record<string, SupportedNodeOverride>),
  };
}

export function computeDesignOverrides(
  original: UISchemaDocument,
  current: UISchemaDocument,
): VariantDesignOverrides | undefined {
  const originalNodes = flatten(original);
  const currentNodes = flatten(current);
  const nodes: Record<string, SupportedNodeOverride> = {};

  for (const [nodeId, currentNode] of currentNodes.entries()) {
    const originalNode = originalNodes.get(nodeId);
    if (!originalNode || originalNode.type !== currentNode.type) {
      continue;
    }

    const patch: SupportedNodeOverride = {};
    for (const key of SUPPORTED_KEYS) {
      if (valueChanged(
        nodeRecord(originalNode)[key],
        nodeRecord(currentNode)[key],
      )) {
        (patch as Record<string, unknown>)[key] = clone(
          nodeRecord(currentNode)[key],
        );
      }
    }

    if (Object.keys(patch).length > 0) {
      nodes[nodeId] = patch;
    }
  }

  if (Object.keys(nodes).length === 0) {
    return undefined;
  }

  return { nodes };
}

export function applyDesignOverridesToSchema(
  document: UISchemaDocument,
  input: unknown,
): UISchemaDocument {
  const overrides = toOverrideShape(input);
  if (Object.keys(overrides.nodes).length === 0) {
    return clone(document);
  }

  const next = clone(document);
  walk(next.root, (node) => {
    const patch = overrides.nodes[node.id];
    if (!patch) {
      return;
    }
    for (const key of SUPPORTED_KEYS) {
      if (key in patch) {
        nodeRecord(node)[key] = clone(
          (patch as Record<string, unknown>)[key],
        );
      }
    }
  });
  return next;
}
