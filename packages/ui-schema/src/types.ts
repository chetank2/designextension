export type UISchemaNode = UIFrameNode | UITextNode | UIRectNode | UIImageNode;
export type UIValue = number | string | "hug" | "fill";
export type UIRenderKind =
  | "frame"
  | "typography"
  | "card"
  | "button"
  | "input"
  | "menu"
  | "menu-item"
  | "chart"
  | "icon"
  | "component"
  | "image"
  | "rect";

export interface UISchemaDocument {
  version: "0.1";
  componentId: string;
  sourceFile: string;
  scenarioName: string;
  width?: number;
  height?: number;
  root: UISchemaNode;
  meta?: {
    figmaComponentId?: string;
    extractedAt?: string;
    wrapperPath?: string;
    schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
    fidelityScore?: number;
    fidelityWarnings?: string[];
    warnings?: string[];
    /** Hash of the propSchema used when generating this schema. */
    propSchemaHash?: string;
    /** True if propSchemaHash doesn't match the current registry schema. */
    propSchemaStale?: boolean;
    /** Props that were inferred from source analysis rather than explicitly provided. */
    inferredProps?: string[];
  };
}

export interface UIBaseNode {
  id: string;
  name?: string;
  label?: string;
  renderKind?: UIRenderKind;
  visible?: boolean;
  opacity?: number;
  minWidth?: UIValue;
  minHeight?: UIValue;
  maxWidth?: UIValue;
  maxHeight?: UIValue;
  /** Inline SVG content for icon nodes resolved from source imports. */
  svgContent?: string;
  source?: {
    component?: string;
    elementHint?: string;
    schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
    /** Confidence level of the data that produced this node's content. */
    dataConfidence?: "explicit" | "captured" | "inferred" | "stubbed";
    /** Human-readable explanation of why this value was chosen. */
    inferenceReason?: string;
    runtimeTag?: string;
    runtimeRole?: string;
    textSource?: "runtime" | "inferred" | "placeholder";
  };
  styleHints?: {
    css?: Record<string, string | number>;
    placeholderKind?: string;
    textVariant?: string;
    componentName?: string;
    runtimeTextContent?: string;
    runtimeValue?: string;
    runtimePlaceholder?: string;
    runtimeInputType?: string;
    runtimeHref?: string;
    runtimeSrc?: string;
    runtimeAlt?: string;
    runtimeClassName?: string;
    runtimeSelected?: boolean;
    runtimeDisabled?: boolean;
    runtimeChecked?: boolean;
    runtimeExpanded?: boolean;
    runtimeSemanticKind?: string;
  };
}

export interface UIPadding {
  top: UIValue;
  right: UIValue;
  bottom: UIValue;
  left: UIValue;
}

export interface UIMargin {
  top: UIValue;
  right: UIValue;
  bottom: UIValue;
  left: UIValue;
}

export interface UIFill {
  type: "solid";
  color: string;
  opacity?: number;
}

export interface UIStroke {
  color: string;
  width: number | string;
  opacity?: number;
}

export interface UIEffect {
  type: "shadow";
  value: string;
}

export interface UIFrameNode extends UIBaseNode {
  type: "frame";
  layout?: "vertical" | "horizontal" | "absolute";
  gap?: UIValue;
  padding?: UIPadding;
  margin?: UIMargin;
  width?: UIValue;
  height?: UIValue;
  fills?: UIFill[];
  strokes?: UIStroke[];
  effects?: UIEffect[];
  radius?: number | string;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  x?: number;
  y?: number;
  alignItems?: "flex-start" | "center" | "flex-end";
  justifyContent?: "flex-start" | "center" | "flex-end";
  clipContent?: boolean;
  children: UISchemaNode[];
}

export interface UITextNode extends UIBaseNode {
  type: "text";
  text: string;
  fontSize?: number | string;
  fontWeight?: number | string;
  lineHeight?: number | string;
  letterSpacing?: number | string;
  fontFamily?: string;
  color?: string;
  width?: UIValue;
  margin?: UIMargin;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  x?: number;
  y?: number;
  textAlign?: "left" | "center" | "right";
  textDecoration?: string;
  textTransform?: string;
  fontStyle?: string;
}

export interface UIRectNode extends UIBaseNode {
  type: "rect";
  width?: UIValue;
  height?: UIValue;
  fills?: UIFill[];
  strokes?: UIStroke[];
  effects?: UIEffect[];
  radius?: number | string;
  margin?: UIMargin;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  x?: number;
  y?: number;
  clipContent?: boolean;
}

export interface UIImageNode extends UIBaseNode {
  type: "image";
  width?: UIValue;
  height?: UIValue;
  src?: string;
  alt?: string;
  radius?: number | string;
  effects?: UIEffect[];
  margin?: UIMargin;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  x?: number;
  y?: number;
  clipContent?: boolean;
}

// ---------------------------------------------------------------------------
// Design-facing normalized schema types
// ---------------------------------------------------------------------------

/** Confidence level for a design node's extracted properties */
export type DesignConfidence = "exact" | "inferred" | "placeholder";

/** Semantic role for a node in the design hierarchy */
export type DesignNodeRole =
  | "layout-container"
  | "content-block"
  | "control"
  | "decoration"
  | "placeholder"
  | "text"
  | "image";

export interface DesignSchemaDocument {
  version: "0.1";
  componentId: string;
  sourceFile: string;
  scenarioName: string;
  width?: number;
  height?: number;
  root: DesignNode;
  meta?: {
    extractedAt?: string;
    warnings?: string[];
    normalizationStats?: {
      nodesCollapsed: number;
      nodesRenamed: number;
      nodesClassified: number;
    };
  };
}

export interface DesignNode {
  id: string;
  /** Semantic name, e.g. "Header Row", "Title", "Search Input" */
  semanticName: string;
  /** Original raw name from extraction, for debugging */
  rawName?: string;
  role: DesignNodeRole;
  confidence: DesignConfidence;
  type: "frame" | "text" | "rect" | "image";
  // Frame properties (when type === "frame")
  layout?: "vertical" | "horizontal" | "absolute";
  gap?: UIValue;
  padding?: UIPadding;
  margin?: UIMargin;
  children?: DesignNode[];
  // Text properties (when type === "text")
  text?: string;
  fontSize?: number | string;
  fontWeight?: number | string;
  color?: string;
  textAlign?: "left" | "center" | "right";
  // Visual properties (shared)
  width?: UIValue;
  height?: UIValue;
  fills?: UIFill[];
  strokes?: UIStroke[];
  effects?: UIEffect[];
  radius?: number | string;
  opacity?: number;
  visible?: boolean;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  x?: number;
  y?: number;
  alignItems?: "flex-start" | "center" | "flex-end";
  justifyContent?: "flex-start" | "center" | "flex-end";
  clipContent?: boolean;
  // Source tracking
  source?: {
    component?: string;
    elementHint?: string;
  };
}

// ---------------------------------------------------------------------------
// Figma export types
// ---------------------------------------------------------------------------

export interface FigmaExportDocument {
  name: string;
  type: "COMPONENT_SET";
  variants: FigmaVariant[];
  description?: string;
  sourceFile?: string;
}

export interface FigmaVariant {
  name: string;
  type: "COMPONENT";
  root: FigmaNode;
  properties?: Record<string, string>;
}

export type FigmaNode = FigmaFrameNode | FigmaTextNode | FigmaRectNode | FigmaImageNode;

export interface FigmaBaseNode {
  id: string;
  name: string;
  visible?: boolean;
  opacity?: number;
}

export interface FigmaFrameNode extends FigmaBaseNode {
  type: "FRAME";
  layoutMode?: "HORIZONTAL" | "VERTICAL" | "NONE";
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  fills?: FigmaFill[];
  strokes?: FigmaStroke[];
  cornerRadius?: number;
  width?: number | "FILL" | "HUG";
  height?: number | "FILL" | "HUG";
  children: FigmaNode[];
}

export interface FigmaFill {
  type: "SOLID";
  color: FigmaColor;
  opacity?: number;
}

export interface FigmaColor {
  r: number;
  g: number;
  b: number;
}

export interface FigmaStroke {
  type: "SOLID";
  color: FigmaColor;
  weight: number;
}

export interface FigmaTextNode extends FigmaBaseNode {
  type: "TEXT";
  characters: string;
  fontSize?: number;
  fontWeight?: number;
  fills?: FigmaFill[];
  textAlignHorizontal?: "LEFT" | "CENTER" | "RIGHT";
}

export interface FigmaRectNode extends FigmaBaseNode {
  type: "RECTANGLE";
  width?: number;
  height?: number;
  fills?: FigmaFill[];
  strokes?: FigmaStroke[];
  cornerRadius?: number;
}

export interface FigmaImageNode extends FigmaBaseNode {
  type: "RECTANGLE";
  width?: number;
  height?: number;
  cornerRadius?: number;
  imageRef?: string;
  altText?: string;
}
