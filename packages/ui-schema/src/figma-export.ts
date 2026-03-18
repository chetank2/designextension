import type {
  DesignSchemaDocument,
  DesignNode,
  UIFill,
  UIStroke,
  UIValue,
  UIPadding,
  FigmaExportDocument,
  FigmaVariant,
  FigmaNode,
  FigmaFrameNode,
  FigmaTextNode,
  FigmaRectNode,
  FigmaImageNode,
  FigmaFill,
  FigmaColor,
  FigmaStroke,
} from "./types.js";

// ---------------------------------------------------------------------------
// Known design-token → numeric value mappings
// ---------------------------------------------------------------------------

const KNOWN_SPACING_TOKENS: Record<string, number> = {
  "--spacing-x1": 4,
  "--spacing-x2": 8,
  "--spacing-x3": 12,
  "--spacing-x4": 16,
  "--spacing-x5": 20,
  "--spacing-x6": 24,
  "--spacing-x8": 32,
  "--spacing-x10": 40,
  "--spacing-x12": 48,
  "--spacing-x16": 64,
};

// ---------------------------------------------------------------------------
// Color conversion helpers
// ---------------------------------------------------------------------------

/**
 * Converts a hex color string (#rgb, #rrggbb, #rrggbbaa) to Figma's 0-1 RGB.
 */
export function hexToFigmaColor(hex: string): FigmaColor {
  // Handle rgb(r,g,b) format
  const rgbMatch = hex.match(
    /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i,
  );
  if (rgbMatch) {
    return {
      r: parseInt(rgbMatch[1], 10) / 255,
      g: parseInt(rgbMatch[2], 10) / 255,
      b: parseInt(rgbMatch[3], 10) / 255,
    };
  }

  // Handle rgba(r,g,b,a) format — ignore alpha
  const rgbaMatch = hex.match(
    /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[\d.]+\s*\)$/i,
  );
  if (rgbaMatch) {
    return {
      r: parseInt(rgbaMatch[1], 10) / 255,
      g: parseInt(rgbaMatch[2], 10) / 255,
      b: parseInt(rgbaMatch[3], 10) / 255,
    };
  }

  // Handle var(--token) — fallback gray
  if (hex.startsWith("var(")) {
    return { r: 0.5, g: 0.5, b: 0.5 };
  }

  // Hex processing
  let raw = hex.replace(/^#/, "");

  // Expand shorthand (#rgb → #rrggbb)
  if (raw.length === 3 || raw.length === 4) {
    raw = raw
      .slice(0, 3)
      .split("")
      .map((c) => c + c)
      .join("");
  }

  // Take only the first 6 chars (ignore alpha if present)
  raw = raw.slice(0, 6);

  if (raw.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(raw)) {
    return { r: 0.5, g: 0.5, b: 0.5 };
  }

  return {
    r: parseInt(raw.slice(0, 2), 16) / 255,
    g: parseInt(raw.slice(2, 4), 16) / 255,
    b: parseInt(raw.slice(4, 6), 16) / 255,
  };
}

// ---------------------------------------------------------------------------
// Size / value conversion
// ---------------------------------------------------------------------------

/**
 * Converts a UIValue to a Figma-compatible size value.
 */
export function toFigmaSize(
  value: UIValue | undefined,
): number | "FILL" | "HUG" | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return value;

  const lower = value.toLowerCase().trim();
  if (lower === "fill") return "FILL";
  if (lower === "hug") return "HUG";

  // "24px" → 24
  const pxMatch = lower.match(/^([\d.]+)px$/);
  if (pxMatch) return parseFloat(pxMatch[1]);

  // "2rem" → 32 (rough 16px base)
  const remMatch = lower.match(/^([\d.]+)rem$/);
  if (remMatch) return parseFloat(remMatch[1]) * 16;

  // var(--token) → try known tokens
  const varMatch = value.match(/^var\(([^)]+)\)$/);
  if (varMatch) {
    const token = varMatch[1].trim();
    if (token in KNOWN_SPACING_TOKENS) return KNOWN_SPACING_TOKENS[token];
  }

  // Try plain number string
  const num = parseFloat(value);
  if (!isNaN(num)) return num;

  return undefined;
}

/**
 * Converts a UIValue to a numeric-only value (for padding, gap, etc.).
 */
function toNumeric(value: UIValue | undefined): number | undefined {
  const result = toFigmaSize(value);
  if (typeof result === "number") return result;
  return undefined;
}

// ---------------------------------------------------------------------------
// Fill / stroke conversion
// ---------------------------------------------------------------------------

function convertFill(fill: UIFill): FigmaFill {
  return {
    type: "SOLID",
    color: hexToFigmaColor(fill.color),
  };
}

function convertFills(fills: UIFill[] | undefined): FigmaFill[] | undefined {
  if (!fills || fills.length === 0) return undefined;
  return fills.map(convertFill);
}

function convertStroke(stroke: UIStroke): FigmaStroke {
  const weight =
    typeof stroke.width === "number"
      ? stroke.width
      : parseFloat(stroke.width) || 1;
  return {
    type: "SOLID",
    color: hexToFigmaColor(stroke.color),
    weight,
  };
}

function convertStrokes(
  strokes: UIStroke[] | undefined,
): FigmaStroke[] | undefined {
  if (!strokes || strokes.length === 0) return undefined;
  return strokes.map(convertStroke);
}

// ---------------------------------------------------------------------------
// Radius conversion
// ---------------------------------------------------------------------------

function convertRadius(
  radius: number | string | undefined,
): number | undefined {
  if (radius === undefined) return undefined;
  if (typeof radius === "number") return radius;
  const parsed = parseFloat(radius);
  return isNaN(parsed) ? undefined : parsed;
}

// ---------------------------------------------------------------------------
// Layout mode conversion
// ---------------------------------------------------------------------------

function convertLayoutMode(
  layout: "vertical" | "horizontal" | "absolute" | undefined,
): "HORIZONTAL" | "VERTICAL" | "NONE" | undefined {
  if (!layout) return undefined;
  switch (layout) {
    case "horizontal":
      return "HORIZONTAL";
    case "vertical":
      return "VERTICAL";
    case "absolute":
      return "NONE";
  }
}

// ---------------------------------------------------------------------------
// Text alignment conversion
// ---------------------------------------------------------------------------

function convertTextAlign(
  align: "left" | "center" | "right" | undefined,
): "LEFT" | "CENTER" | "RIGHT" | undefined {
  if (!align) return undefined;
  return align.toUpperCase() as "LEFT" | "CENTER" | "RIGHT";
}

// ---------------------------------------------------------------------------
// DesignNode → FigmaNode conversion
// ---------------------------------------------------------------------------

function convertNode(node: DesignNode): FigmaNode {
  switch (node.type) {
    case "frame":
      return convertFrameNode(node);
    case "text":
      return convertTextNode(node);
    case "rect":
      return convertRectNode(node);
    case "image":
      return convertImageNode(node);
  }
}

function applyBaseProps(
  target: { visible?: boolean; opacity?: number },
  node: DesignNode,
): void {
  if (node.visible === false) target.visible = false;
  if (node.opacity !== undefined && node.opacity !== 1) {
    target.opacity = node.opacity;
  }
}

function convertFrameNode(node: DesignNode): FigmaFrameNode {
  const result: FigmaFrameNode = {
    type: "FRAME",
    id: node.id,
    name: node.semanticName,
    children: (node.children ?? []).map(convertNode),
  };

  const layoutMode = convertLayoutMode(node.layout);
  if (layoutMode) result.layoutMode = layoutMode;

  const itemSpacing = toNumeric(node.gap);
  if (itemSpacing !== undefined) result.itemSpacing = itemSpacing;

  if (node.padding) {
    const pt = toNumeric(node.padding.top);
    const pr = toNumeric(node.padding.right);
    const pb = toNumeric(node.padding.bottom);
    const pl = toNumeric(node.padding.left);
    if (pt !== undefined) result.paddingTop = pt;
    if (pr !== undefined) result.paddingRight = pr;
    if (pb !== undefined) result.paddingBottom = pb;
    if (pl !== undefined) result.paddingLeft = pl;
  }

  const fills = convertFills(node.fills);
  if (fills) result.fills = fills;

  const strokes = convertStrokes(node.strokes);
  if (strokes) result.strokes = strokes;

  const cornerRadius = convertRadius(node.radius);
  if (cornerRadius !== undefined) result.cornerRadius = cornerRadius;

  const w = toFigmaSize(node.width);
  if (w !== undefined) result.width = w;

  const h = toFigmaSize(node.height);
  if (h !== undefined) result.height = h;

  applyBaseProps(result, node);
  return result;
}

function convertTextNode(node: DesignNode): FigmaTextNode {
  const result: FigmaTextNode = {
    type: "TEXT",
    id: node.id,
    name: node.semanticName,
    characters: node.text ?? "",
  };

  if (node.fontSize !== undefined) {
    const fs =
      typeof node.fontSize === "number"
        ? node.fontSize
        : parseFloat(String(node.fontSize));
    if (!isNaN(fs)) result.fontSize = fs;
  }

  if (node.fontWeight !== undefined) {
    const fw =
      typeof node.fontWeight === "number"
        ? node.fontWeight
        : parseInt(String(node.fontWeight), 10);
    if (!isNaN(fw)) result.fontWeight = fw;
  }

  if (node.color) {
    result.fills = [{ type: "SOLID", color: hexToFigmaColor(node.color) }];
  }

  const align = convertTextAlign(node.textAlign);
  if (align) result.textAlignHorizontal = align;

  applyBaseProps(result, node);
  return result;
}

function convertRectNode(node: DesignNode): FigmaRectNode {
  const result: FigmaRectNode = {
    type: "RECTANGLE",
    id: node.id,
    name: node.semanticName,
  };

  const w = toNumeric(node.width);
  if (w !== undefined) result.width = w;

  const h = toNumeric(node.height);
  if (h !== undefined) result.height = h;

  const fills = convertFills(node.fills);
  if (fills) result.fills = fills;

  const strokes = convertStrokes(node.strokes);
  if (strokes) result.strokes = strokes;

  const cornerRadius = convertRadius(node.radius);
  if (cornerRadius !== undefined) result.cornerRadius = cornerRadius;

  applyBaseProps(result, node);
  return result;
}

function convertImageNode(node: DesignNode): FigmaImageNode {
  const result: FigmaImageNode = {
    type: "RECTANGLE",
    id: node.id,
    name: node.semanticName,
  };

  const w = toNumeric(node.width);
  if (w !== undefined) result.width = w;

  const h = toNumeric(node.height);
  if (h !== undefined) result.height = h;

  const cornerRadius = convertRadius(node.radius);
  if (cornerRadius !== undefined) result.cornerRadius = cornerRadius;

  // Store placeholder image ref from source
  if (node.source?.component) result.imageRef = node.source.component;

  applyBaseProps(result, node);
  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Converts a single DesignSchemaDocument into a FigmaExportDocument
 * containing one variant.
 */
export function toFigmaStructure(
  doc: DesignSchemaDocument,
): FigmaExportDocument {
  return {
    name: doc.componentId,
    type: "COMPONENT_SET",
    variants: [toFigmaVariant(doc)],
    sourceFile: doc.sourceFile,
  };
}

/**
 * Converts a single DesignSchemaDocument into a single FigmaVariant.
 */
export function toFigmaVariant(doc: DesignSchemaDocument): FigmaVariant {
  return {
    name: doc.scenarioName,
    type: "COMPONENT",
    root: convertNode(doc.root),
  };
}

/**
 * Creates a FigmaExportDocument (COMPONENT_SET) from multiple variants
 * of the same component, using Figma's "Property=Value" naming convention.
 */
export function toFigmaComponentSet(
  componentId: string,
  variants: Array<{
    scenarioName: string;
    designSchema: DesignSchemaDocument;
    props?: Record<string, unknown>;
  }>,
): FigmaExportDocument {
  const figmaVariants: FigmaVariant[] = variants.map((v) => {
    const properties: Record<string, string> = {};

    if (v.props) {
      for (const [key, val] of Object.entries(v.props)) {
        properties[key] = String(val);
      }
    }

    // Build Figma variant name
    const propEntries = Object.entries(properties);
    const variantName =
      propEntries.length > 0
        ? propEntries.map(([k, val]) => `${k}=${val}`).join(", ")
        : v.scenarioName;

    return {
      name: variantName,
      type: "COMPONENT" as const,
      root: convertNode(v.designSchema.root),
      properties: propEntries.length > 0 ? properties : undefined,
    };
  });

  return {
    name: componentId,
    type: "COMPONENT_SET",
    variants: figmaVariants,
  };
}
