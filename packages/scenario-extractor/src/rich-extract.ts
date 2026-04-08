/**
 * Rich schema extraction — produces design-tool-ready UISchemaDocuments with
 * component classification, utility-class parsing, placeholder frames, and
 * style hints.  This is the superset of the minimal extractor in extract.ts.
 *
 * Ported from packages/scenario-vscode/src/render-schema.ts to consolidate
 * the extraction engine into one package.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import type { PropSchema, PropSchemaField } from "scenario-core";
import type {
  UIFrameNode,
  UIPadding,
  UIRenderKind,
  UISchemaDocument,
  UISchemaNode,
  UITextNode,
  UIValue,
} from "ui-schema";
import type { ExtractionConfidence, ExtractionWarning, WarningCategory } from "./parser.js";
import { collectImportMap, resolveIconSvg } from "./icon-resolver.js";
import type { IconResolution } from "./icon-resolver.js";

/* ── Local types ── */

interface ExtractContext {
  componentId: string;
  scenarioName: string;
  propsContext: Record<string, unknown>;
  bindingContext: Record<string, unknown>;
  functionContext: Map<string, ts.FunctionLikeDeclarationBase>;
  warnings: string[];
  /** Structured warnings with categories */
  extractionWarnings: ExtractionWarning[];
  nodeCounter: number;
  /** CSS module import identifiers (e.g. "styles" from `import styles from './X.module.css'`) */
  cssModuleIdentifiers: Set<string>;
  /** Import specifiers that are known (for detecting unknown imports) */
  knownImports: Set<string>;
  /** Directory of the component source file (for resolving relative imports) */
  componentDir: string;
  /** Import map collected from the source file (for icon resolution) */
  importMap: Map<string, { localName: string; importedName: string; moduleSpecifier: string }>;
  /** Resolved icon SVGs cached during extraction (keyed by tagName) */
  iconCache: Map<string, IconResolution | null>;
  /** Set of prop names whose values were inferred (not explicitly provided). */
  inferredProps: Set<string>;
}

type AttributeMap = Record<string, unknown>;

interface ComponentProfile {
  renderKind: UIRenderKind;
  label: string;
  textVariant?: string;
  placeholderKind?: string;
}

interface JsxValueMarker {
  __scenarioJsx: true;
  tagName: string;
  props: AttributeMap;
}

interface ExtractedStyle {
  layout?: "vertical" | "horizontal" | "absolute";
  gap?: UIValue;
  padding?: UIPadding;
  width?: UIValue;
  height?: UIValue;
  minWidth?: UIValue;
  minHeight?: UIValue;
  maxWidth?: UIValue;
  maxHeight?: UIValue;
  fills?: Array<{ type: "solid"; color: string }>;
  strokes?: Array<{ color: string; width: number | string }>;
  radius?: number | string;
  textColor?: string;
  fontSize?: number | string;
  fontWeight?: number | string;
  lineHeight?: number | string;
  styleCss: Record<string, string | number>;
}

interface UtilityClassStyle {
  css: Record<string, string | number>;
  padding?: UIPadding;
  gap?: UIValue;
  width?: UIValue;
  height?: UIValue;
  minWidth?: UIValue;
  minHeight?: UIValue;
  maxWidth?: UIValue;
  maxHeight?: UIValue;
  fills?: Array<{ type: "solid"; color: string }>;
  strokes?: Array<{ color: string; width: number | string }>;
  radius?: number | string;
  textColor?: string;
  fontSize?: number | string;
  fontWeight?: number | string;
  opacity?: number;
  visible?: boolean;
}

interface ScenarioRecord {
  scenarioName: string;
  description: string;
  conditions: Record<string, unknown>;
  props: Record<string, unknown>;
  mockData: Record<string, unknown>;
}

interface ScenarioFileRecord {
  componentId: string;
  filePath: string;
  figmaComponentId?: string;
  propSchema: PropSchema;
  propSchemaHash?: string;
  scenarios: ScenarioRecord[];
}

/**
 * Optional callback that callers can supply to fill in missing prop values
 * by analyzing the component source text.  This keeps repo-specific heuristics
 * out of the extraction engine.
 */
export type InferPropValueFn = (
  sourceText: string,
  propName: string,
  field: Pick<PropSchemaField, "type"> | undefined,
) => unknown;

export interface RichExtractInput {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
  /** Optional explicit component source path for callers that already resolved it. */
  componentPathOverride?: string;
  /** Optional hook to infer missing prop values from source analysis. */
  inferPropValue?: InferPropValueFn;
  /** Pre-read component source text. If provided, skips internal readFile. */
  sourceText?: string;
  /** Pre-parsed AST. If provided along with sourceText, skips createSourceFile. */
  sourceAst?: import("typescript").SourceFile;
}

/* ── Helpers ── */

function nextNodeId(context: ExtractContext, prefix: string): string {
  context.nodeCounter += 1;
  return `${prefix}-${context.nodeCounter}`;
}

/** Known formatting helper function names */
const FORMAT_HELPERS = new Set([
  "formatDate", "formatNumber", "formatCurrency", "formatPercent",
  "formatTime", "formatDuration", "formatFileSize", "formatBytes",
  "toLocaleString", "toLocaleDateString", "toLocaleTimeString",
]);

function pushWarning(
  context: ExtractContext,
  message: string,
  category: WarningCategory,
): void {
  context.warnings.push(message);
  context.extractionWarnings.push({ message, warningCategory: category });
}

function toPadding(value: UIValue): UIPadding {
  return { top: value, right: value, bottom: value, left: value };
}

function parsePaddingShorthand(value: string): UIPadding {
  const parts = value.trim().split(/\s+/);
  if (parts.length === 1) {
    return toPadding(parts[0]);
  }
  if (parts.length === 2) {
    return {
      top: parts[0],
      right: parts[1],
      bottom: parts[0],
      left: parts[1],
    };
  }
  if (parts.length === 3) {
    return {
      top: parts[0],
      right: parts[1],
      bottom: parts[2],
      left: parts[1],
    };
  }
  return {
    top: parts[0] ?? 0,
    right: parts[1] ?? 0,
    bottom: parts[2] ?? 0,
    left: parts[3] ?? 0,
  };
}

function mergePadding(
  base: UIPadding | undefined,
  partial: Partial<UIPadding>,
): UIPadding {
  return {
    top: partial.top ?? base?.top ?? 0,
    right: partial.right ?? base?.right ?? 0,
    bottom: partial.bottom ?? base?.bottom ?? 0,
    left: partial.left ?? base?.left ?? 0,
  };
}

function utilitySpacingToken(token: string): string {
  return `var(--spacing-${token})`;
}

function unwrapBracketValue(value: string): string | undefined {
  const match = value.match(/^\[(.+)\]$/);
  return match ? match[1] : undefined;
}

function resolveUtilityValue(value: string): string {
  const bracket = unwrapBracketValue(value);
  if (bracket) return bracket;
  return value;
}

function resolveSpacingValue(value: string): string {
  const bracket = unwrapBracketValue(value);
  if (bracket) return bracket;
  return value.startsWith("x") ? utilitySpacingToken(value) : value;
}

function parseUtilityClasses(className: string): UtilityClassStyle {
  const result: UtilityClassStyle = { css: {} };
  let padding: UIPadding | undefined;

  for (const rawToken of className.split(/\s+/).filter(Boolean)) {
    const token = rawToken.includes(":") ? rawToken.slice(rawToken.lastIndexOf(":") + 1) : rawToken;

    if (token === "flex") {
      result.css.display = "flex";
      continue;
    }
    if (token === "inline-flex") {
      result.css.display = "inline-flex";
      continue;
    }
    if (token === "flex-col") {
      result.css.display = "flex";
      result.css.flexDirection = "column";
      continue;
    }
    if (token === "flex-row") {
      result.css.display = "flex";
      result.css.flexDirection = "row";
      continue;
    }
    if (token === "flex-wrap") {
      result.css.flexWrap = "wrap";
      continue;
    }
    if (token === "flex-1") {
      result.css.flex = "1 1 0%";
      continue;
    }
    if (token === "flex-none") {
      result.css.flex = "none";
      continue;
    }
    if (token === "grow") {
      result.css.flexGrow = 1;
      continue;
    }
    if (token === "shrink-0") {
      result.css.flexShrink = 0;
      continue;
    }
    if (token === "justify-between") {
      result.css.justifyContent = "space-between";
      continue;
    }
    if (token === "items-center") {
      result.css.alignItems = "center";
      continue;
    }
    if (token === "w-full") {
      result.width = "100%";
      continue;
    }
    if (token === "w-auto") {
      result.width = "auto";
      continue;
    }
    if (token.startsWith("min-w-")) {
      const value = resolveSpacingValue(token.slice("min-w-".length));
      result.minWidth = value;
      continue;
    }
    if (token.startsWith("gap-") && !token.startsWith("gap-x-") && !token.startsWith("gap-y-")) {
      const value = token.slice("gap-".length);
      result.gap = resolveSpacingValue(value);
      result.css.gap = result.gap;
      continue;
    }
    {
      const gapXMatch = token.match(/^gap-x-(.+)$/);
      if (gapXMatch) {
        const value = resolveSpacingValue(gapXMatch[1]);
        result.gap = result.gap ?? value;
        result.css.columnGap = value;
        continue;
      }
    }
    {
      const gapYMatch = token.match(/^gap-y-(.+)$/);
      if (gapYMatch) {
        const value = resolveSpacingValue(gapYMatch[1]);
        result.gap = result.gap ?? value;
        result.css.rowGap = value;
        continue;
      }
    }
    if (token.startsWith("p-") && !token.startsWith("px-") && !token.startsWith("py-")) {
      const value = resolveSpacingValue(token.slice(2));
      padding = mergePadding(padding, { top: value, right: value, bottom: value, left: value });
      continue;
    }
    if (token.startsWith("px-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { left: resolved, right: resolved });
      continue;
    }
    if (token.startsWith("py-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { top: resolved, bottom: resolved });
      continue;
    }
    if (token.startsWith("pt-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { top: resolved });
      continue;
    }
    if (token.startsWith("pr-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { right: resolved });
      continue;
    }
    if (token.startsWith("pb-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { bottom: resolved });
      continue;
    }
    if (token.startsWith("pl-")) {
      const resolved = resolveSpacingValue(token.slice(3));
      padding = mergePadding(padding, { left: resolved });
      continue;
    }
    if (token.startsWith("m-") && !token.startsWith("mx-") && !token.startsWith("my-")) {
      const value = resolveSpacingValue(token.slice(2));
      result.css.margin = value;
      continue;
    }
    if (token.startsWith("mx-")) {
      const value = resolveSpacingValue(token.slice(3));
      result.css.marginLeft = value;
      result.css.marginRight = value;
      continue;
    }
    if (token.startsWith("my-")) {
      const value = resolveSpacingValue(token.slice(3));
      result.css.marginTop = value;
      result.css.marginBottom = value;
      continue;
    }
    if (token.startsWith("mt-")) {
      result.css.marginTop = resolveSpacingValue(token.slice(3));
      continue;
    }
    if (token.startsWith("mr-")) {
      result.css.marginRight = resolveSpacingValue(token.slice(3));
      continue;
    }
    if (token.startsWith("mb-")) {
      result.css.marginBottom = resolveSpacingValue(token.slice(3));
      continue;
    }
    if (token.startsWith("ml-")) {
      result.css.marginLeft = resolveSpacingValue(token.slice(3));
      continue;
    }
    if (token === "m-x0") {
      result.css.margin = "0";
      continue;
    }
    if (token.startsWith("bg-")) {
      const value = resolveUtilityValue(token.slice(3));
      const color = value.startsWith("#") || value.startsWith("rgb") || value.startsWith("hsl")
        ? value
        : `var(--${value})`;
      result.fills = [{ type: "solid", color }];
      result.css.backgroundColor = color;
      continue;
    }
    if (token.startsWith("text-") && !token.startsWith("text-2xl") && !token.startsWith("text-3xl") && !token.startsWith("text-4xl") && !token.startsWith("text-5xl")) {
      const colorToken = token.slice("text-".length);
      if (colorToken === "primary" || colorToken === "tertiary") {
        // handled by explicit cases below
      } else {
      const color = colorToken.startsWith("[")
        ? resolveUtilityValue(colorToken)
        : `var(--${colorToken})`;
      if (!colorToken.match(/^(xs|sm|base|lg|xl)$/)) {
        result.textColor = color;
        result.css.color = color;
        continue;
      }
      }
    }
    if (token === "text-tertiary") {
      result.textColor = "var(--text-tertiary)";
      result.css.color = result.textColor;
      continue;
    }
    if (token === "text-primary") {
      result.textColor = "#0f172a";
      result.css.color = result.textColor;
      continue;
    }
    if (token === "text-xl-rem") {
      result.fontSize = "24px";
      continue;
    }
    /* ── rounded-* → radius ── */
    if (token === "rounded") {
      result.radius = "var(--radius-sm)";
      result.css.borderRadius = result.radius;
      continue;
    }
    if (token === "rounded-none") {
      result.radius = 0;
      result.css.borderRadius = 0;
      continue;
    }
    if (token === "rounded-full") {
      result.radius = "999px";
      result.css.borderRadius = "999px";
      continue;
    }
    {
      const roundedMatch = token.match(/^rounded-(.+)$/);
      if (roundedMatch && roundedMatch[1] !== "none" && roundedMatch[1] !== "full") {
        const raw = roundedMatch[1];
        const bracket = unwrapBracketValue(raw);
        const value = bracket ? bracket : `var(--radius-${raw})`;
        result.radius = value;
        result.css.borderRadius = value;
        continue;
      }
    }

    /* ── border-* → stroke ── */
    if (token === "border") {
      result.strokes = [{ color: "var(--border-primary)", width: 1 }];
      result.css.border = "1px solid var(--border-primary)";
      continue;
    }
    if (token === "border-0" || token === "border-none") {
      result.strokes = [];
      continue;
    }
    {
      const borderWidthMatch = token.match(/^border-(\d+)$/);
      if (borderWidthMatch) {
        result.strokes = [{ color: "var(--border-primary)", width: Number(borderWidthMatch[1]) }];
        result.css.borderWidth = `${borderWidthMatch[1]}px`;
        continue;
      }
    }
    {
      const borderColorMatch = token.match(/^border-(.+)$/);
      if (borderColorMatch && !/^\d/.test(borderColorMatch[1]) && borderColorMatch[1] !== "none") {
        const color = `var(--${borderColorMatch[1]})`;
        result.strokes = [{ color, width: 1 }];
        result.css.borderColor = color;
        continue;
      }
    }

    /* ── text-* (size) → fontSize ── */
    {
      const textSizeMap: Record<string, string> = {
        "text-xs": "12px",
        "text-sm": "14px",
        "text-base": "16px",
        "text-lg": "18px",
        "text-xl": "20px",
        "text-2xl": "24px",
        "text-3xl": "30px",
        "text-4xl": "36px",
        "text-5xl": "48px",
      };
      if (token in textSizeMap) {
        result.fontSize = textSizeMap[token];
        result.css.fontSize = textSizeMap[token];
        continue;
      }
    }

    /* ── font-* → fontWeight ── */
    {
      const fontWeightMap: Record<string, number> = {
        "font-thin": 100,
        "font-extralight": 200,
        "font-light": 300,
        "font-normal": 400,
        "font-medium": 500,
        "font-semibold": 600,
        "font-bold": 700,
        "font-extrabold": 800,
        "font-black": 900,
      };
      if (token in fontWeightMap) {
        result.fontWeight = fontWeightMap[token];
        result.css.fontWeight = fontWeightMap[token];
        continue;
      }
    }

    /* ── w-*, h-* → width, height ── */
    {
      const wMatch = token.match(/^w-(\d+)$/);
      if (wMatch) {
        const px = `${Number(wMatch[1]) * 4}px`;
        result.width = px;
        result.css.width = px;
        continue;
      }
      const wBracket = token.match(/^w-(\[.+\])$/);
      if (wBracket) {
        const value = resolveUtilityValue(wBracket[1]);
        result.width = value;
        result.css.width = value;
        continue;
      }
    }
    {
      const hMatch = token.match(/^h-(\d+)$/);
      if (hMatch) {
        const px = `${Number(hMatch[1]) * 4}px`;
        result.height = px;
        result.css.height = px;
        continue;
      }
      const hBracket = token.match(/^h-(\[.+\])$/);
      if (hBracket) {
        const value = resolveUtilityValue(hBracket[1]);
        result.height = value;
        result.css.height = value;
        continue;
      }
    }
    if (token === "h-full") {
      result.height = "100%";
      result.css.height = "100%";
      continue;
    }
    if (token === "h-auto") {
      result.height = "auto";
      result.css.height = "auto";
      continue;
    }

    /* ── min-h-*, max-w-*, max-h-* → constraints ── */
    {
      const minHMatch = token.match(/^min-h-(\d+)$/);
      if (minHMatch) {
        const px = `${Number(minHMatch[1]) * 4}px`;
        result.minHeight = px;
        result.css.minHeight = px;
        continue;
      }
      const minHBracket = token.match(/^min-h-(\[.+\])$/);
      if (minHBracket) {
        const value = resolveUtilityValue(minHBracket[1]);
        result.minHeight = value;
        result.css.minHeight = value;
        continue;
      }
    }
    if (token === "min-h-full") {
      result.minHeight = "100%";
      result.css.minHeight = "100%";
      continue;
    }
    if (token === "min-w-full") {
      result.minWidth = "100%";
      result.css.minWidth = "100%";
      continue;
    }
    {
      const maxWMatch = token.match(/^max-w-(\d+)$/);
      if (maxWMatch) {
        const px = `${Number(maxWMatch[1]) * 4}px`;
        result.maxWidth = px;
        result.css.maxWidth = px;
        continue;
      }
      const maxWBracket = token.match(/^max-w-(\[.+\])$/);
      if (maxWBracket) {
        const value = resolveUtilityValue(maxWBracket[1]);
        result.maxWidth = value;
        result.css.maxWidth = value;
        continue;
      }
    }
    if (token === "max-w-full") {
      result.maxWidth = "100%";
      result.css.maxWidth = "100%";
      continue;
    }
    {
      const maxHMatch = token.match(/^max-h-(\d+)$/);
      if (maxHMatch) {
        const px = `${Number(maxHMatch[1]) * 4}px`;
        result.maxHeight = px;
        result.css.maxHeight = px;
        continue;
      }
      const maxHBracket = token.match(/^max-h-(\[.+\])$/);
      if (maxHBracket) {
        const value = resolveUtilityValue(maxHBracket[1]);
        result.maxHeight = value;
        result.css.maxHeight = value;
        continue;
      }
    }

    /* ── opacity-* ── */
    {
      const opacityMatch = token.match(/^opacity-(\d+)$/);
      if (opacityMatch) {
        result.opacity = Number(opacityMatch[1]) / 100;
        result.css.opacity = result.opacity;
        continue;
      }
    }

    /* ── space-x-*, space-y-* → gap ── */
    {
      const spaceXMatch = token.match(/^space-x-(\S+)$/);
      if (spaceXMatch) {
        const value = spaceXMatch[1].startsWith("x") ? utilitySpacingToken(spaceXMatch[1]) : spaceXMatch[1];
        result.gap = value;
        result.css.gap = value;
        continue;
      }
    }
    {
      const spaceYMatch = token.match(/^space-y-(\S+)$/);
      if (spaceYMatch) {
        const value = spaceYMatch[1].startsWith("x") ? utilitySpacingToken(spaceYMatch[1]) : spaceYMatch[1];
        result.gap = value;
        result.css.gap = value;
        continue;
      }
    }

    /* ── items-*, justify-* → alignment hints ── */
    if (token === "items-start") { result.css.alignItems = "flex-start"; continue; }
    if (token === "items-end") { result.css.alignItems = "flex-end"; continue; }
    if (token === "items-stretch") { result.css.alignItems = "stretch"; continue; }
    if (token === "items-baseline") { result.css.alignItems = "baseline"; continue; }
    if (token === "justify-start") { result.css.justifyContent = "flex-start"; continue; }
    if (token === "justify-end") { result.css.justifyContent = "flex-end"; continue; }
    if (token === "justify-center") { result.css.justifyContent = "center"; continue; }
    if (token === "justify-around") { result.css.justifyContent = "space-around"; continue; }
    if (token === "justify-evenly") { result.css.justifyContent = "space-evenly"; continue; }
    if (token === "text-left") { result.css.textAlign = "left"; continue; }
    if (token === "text-center") { result.css.textAlign = "center"; continue; }
    if (token === "text-right") { result.css.textAlign = "right"; continue; }

    if (token === "relative") { result.css.position = "relative"; continue; }
    if (token === "absolute") { result.css.position = "absolute"; continue; }

    /* ── grid, grid-cols-* → layout hints ── */
    if (token === "grid") {
      result.css.display = "grid";
      continue;
    }
    {
      const gridColsMatch = token.match(/^grid-cols-(\d+)$/);
      if (gridColsMatch) {
        result.css.display = "grid";
        result.css.gridTemplateColumns = `repeat(${gridColsMatch[1]}, 1fr)`;
        continue;
      }
    }

    /* ── hidden → visible: false ── */
    if (token === "hidden") {
      result.visible = false;
      result.css.display = "none";
      continue;
    }

    /* ── overflow-* ── */
    if (token === "overflow-hidden") { result.css.overflow = "hidden"; continue; }
    if (token === "overflow-auto") { result.css.overflow = "auto"; continue; }
    if (token === "overflow-scroll") { result.css.overflow = "scroll"; continue; }
    if (token === "overflow-visible") { result.css.overflow = "visible"; continue; }

    /* ── shadow-* → boxShadow ── */
    if (token === "shadow") { result.css.boxShadow = "0 1px 3px rgba(0,0,0,0.1)"; continue; }
    if (token === "shadow-sm") { result.css.boxShadow = "0 1px 2px rgba(0,0,0,0.05)"; continue; }
    if (token === "shadow-md") { result.css.boxShadow = "0 4px 6px rgba(0,0,0,0.1)"; continue; }
    if (token === "shadow-lg") { result.css.boxShadow = "0 10px 15px rgba(0,0,0,0.1)"; continue; }
    if (token === "shadow-xl") { result.css.boxShadow = "0 20px 25px rgba(0,0,0,0.1)"; continue; }
    if (token === "shadow-none") { result.css.boxShadow = "none"; continue; }
  }

  if (padding) {
    result.padding = padding;
    result.css.padding = [padding.top, padding.right, padding.bottom, padding.left].join(" ");
  }

  return result;
}

function createTextNode(
  context: ExtractContext,
  text: string,
  elementHint?: string,
  overrides: Partial<UITextNode> & { extractionConfidence?: ExtractionConfidence } = {},
): UITextNode {
  const { extractionConfidence: _ec, ...rest } = overrides;
  return {
    id: nextNodeId(context, "text"),
    type: "text",
    renderKind: rest.renderKind ?? "typography",
    text,
    ...rest,
    source: {
      component: context.componentId,
      elementHint,
      ...(rest.source ?? {}),
    },
  };
}

function parseNumberLiteral(expression: ts.Expression): number | undefined {
  if (ts.isNumericLiteral(expression)) {
    return Number(expression.text);
  }

  if (
    ts.isPrefixUnaryExpression(expression) &&
    expression.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(expression.operand)
  ) {
    return -Number(expression.operand.text);
  }

  return undefined;
}

/* ── Expression evaluation ── */

function evaluateExpression(
  expression: ts.Expression,
  context: ExtractContext,
): unknown {
  if (ts.isParenthesizedExpression(expression)) {
    return evaluateExpression(expression.expression, context);
  }

  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return expression.text;
  }

  /* ── Template literals: `Hello ${name}` ── */
  if (ts.isTemplateExpression(expression)) {
    let result = expression.head.text;
    for (const span of expression.templateSpans) {
      const spanValue = evaluateExpression(span.expression, context);
      result += spanValue !== undefined ? String(spanValue) : "";
      result += span.literal.text;
    }
    return result;
  }

  const numericValue = parseNumberLiteral(expression);
  if (numericValue !== undefined) {
    return numericValue;
  }

  switch (expression.kind) {
    case ts.SyntaxKind.TrueKeyword:
      return true;
    case ts.SyntaxKind.FalseKeyword:
      return false;
    case ts.SyntaxKind.NullKeyword:
      return null;
    default:
      break;
  }

  if (ts.isIdentifier(expression)) {
    if (expression.text === "undefined") return undefined;
    if (expression.text in context.bindingContext) {
      return context.bindingContext[expression.text];
    }
    if (expression.text in context.propsContext) {
      return context.propsContext[expression.text];
    }
  }

  if (ts.isPropertyAccessExpression(expression)) {
    const left = evaluateExpression(expression.expression, context);
    // Optional chaining: obj?.prop — return undefined if left is nullish
    if (expression.questionDotToken && left == null) {
      return undefined;
    }
    if (left && typeof left === "object" && expression.name.text in left) {
      return (left as Record<string, unknown>)[expression.name.text];
    }
    // Handle known property/method access on primitives (without call)
    if (typeof left === "string" && expression.name.text === "length") {
      return left.length;
    }
    if (Array.isArray(left) && expression.name.text === "length") {
      return left.length;
    }
  }

  if (ts.isElementAccessExpression(expression) && !expression.questionDotToken) {
    const obj = evaluateExpression(expression.expression, context);
    const key = evaluateExpression(expression.argumentExpression, context);
    if (key !== undefined && obj && typeof obj === "object") {
      return (obj as Record<string, unknown>)[String(key)];
    }
  }

  /* ── Optional chaining: obj?.prop ── */
  if (ts.isElementAccessExpression(expression) && expression.questionDotToken) {
    const obj = evaluateExpression(expression.expression, context);
    if (obj == null) return undefined;
    const key = evaluateExpression(expression.argumentExpression, context);
    if (key !== undefined && typeof obj === "object" && obj !== null) {
      return (obj as Record<string, unknown>)[String(key)];
    }
  }

  /* ── Call expressions: Math.*, string methods, number methods ── */
  if (ts.isCallExpression(expression)) {
    const callResult = evaluateCallExpression(expression, context);
    if (callResult !== undefined) {
      return callResult;
    }
  }

  if (ts.isObjectLiteralExpression(expression)) {
    const value: Record<string, unknown> = {};
    for (const property of expression.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spreadValue = evaluateExpression(property.expression, context);
        if (spreadValue && typeof spreadValue === "object") {
          Object.assign(value, spreadValue);
        }
        continue;
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        value[property.name.text] = evaluateExpression(property.name, context);
        continue;
      }
      if (ts.isPropertyAssignment(property)) {
        if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) {
          value[property.name.text] = evaluateExpression(property.initializer, context);
          continue;
        }
        if (ts.isComputedPropertyName(property.name)) {
          const key = evaluateExpression(property.name.expression, context);
          if (key !== undefined) {
            value[String(key)] = evaluateExpression(property.initializer, context);
          }
        }
      }
    }
    return value;
  }

  if (ts.isArrayLiteralExpression(expression)) {
    return expression.elements.map((element) =>
      ts.isSpreadElement(element)
        ? evaluateExpression(element.expression, context)
        : evaluateExpression(element, context),
    );
  }

  if (ts.isConditionalExpression(expression)) {
    return evaluateCondition(expression.condition, context)
      ? evaluateExpression(expression.whenTrue, context)
      : evaluateExpression(expression.whenFalse, context);
  }

  if (ts.isJsxSelfClosingElement(expression)) {
    return {
      __scenarioJsx: true,
      tagName: expression.tagName.getText(),
      props: collectJsxAttributes(expression.attributes, context),
    } satisfies JsxValueMarker;
  }

  if (ts.isJsxElement(expression)) {
    return {
      __scenarioJsx: true,
      tagName: expression.openingElement.tagName.getText(),
      props: collectJsxAttributes(expression.openingElement.attributes, context),
    } satisfies JsxValueMarker;
  }

  if (ts.isBinaryExpression(expression)) {
    if (expression.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      return evaluateExpression(expression.left, context) || evaluateExpression(expression.right, context);
    }

    if (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return evaluateExpression(expression.left, context) && evaluateExpression(expression.right, context);
    }

    /* ── Nullish coalescing: value ?? fallback ── */
    if (expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      const left = evaluateExpression(expression.left, context);
      return left ?? evaluateExpression(expression.right, context);
    }

    /* ── Arithmetic: +, -, *, / ── */
    if (
      expression.operatorToken.kind === ts.SyntaxKind.PlusToken ||
      expression.operatorToken.kind === ts.SyntaxKind.MinusToken ||
      expression.operatorToken.kind === ts.SyntaxKind.AsteriskToken ||
      expression.operatorToken.kind === ts.SyntaxKind.SlashToken
    ) {
      const left = evaluateExpression(expression.left, context);
      const right = evaluateExpression(expression.right, context);
      // String concatenation
      if (expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        if (typeof left === "string" || typeof right === "string") {
          return String(left ?? "") + String(right ?? "");
        }
      }
      if (typeof left === "number" && typeof right === "number") {
        switch (expression.operatorToken.kind) {
          case ts.SyntaxKind.PlusToken: return left + right;
          case ts.SyntaxKind.MinusToken: return left - right;
          case ts.SyntaxKind.AsteriskToken: return left * right;
          case ts.SyntaxKind.SlashToken: return right !== 0 ? left / right : undefined;
        }
      }
    }

    if (
      expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
      expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      expression.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken ||
      expression.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      expression.operatorToken.kind === ts.SyntaxKind.GreaterThanToken ||
      expression.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken ||
      expression.operatorToken.kind === ts.SyntaxKind.LessThanToken ||
      expression.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken
    ) {
      const left = evaluateExpression(expression.left, context);
      const right = evaluateExpression(expression.right, context);
      switch (expression.operatorToken.kind) {
        case ts.SyntaxKind.EqualsEqualsToken:
        case ts.SyntaxKind.EqualsEqualsEqualsToken:
          return left === right;
        case ts.SyntaxKind.ExclamationEqualsToken:
        case ts.SyntaxKind.ExclamationEqualsEqualsToken:
          return left !== right;
        case ts.SyntaxKind.GreaterThanToken:
          return typeof left === "number" && typeof right === "number" ? left > right : undefined;
        case ts.SyntaxKind.GreaterThanEqualsToken:
          return typeof left === "number" && typeof right === "number" ? left >= right : undefined;
        case ts.SyntaxKind.LessThanToken:
          return typeof left === "number" && typeof right === "number" ? left < right : undefined;
        case ts.SyntaxKind.LessThanEqualsToken:
          return typeof left === "number" && typeof right === "number" ? left <= right : undefined;
        default:
          break;
      }
    }
  }

  /* ── Non-null assertion: expr! ── */
  if (ts.isNonNullExpression(expression)) {
    return evaluateExpression(expression.expression, context);
  }

  /* ── Type assertion: expr as Type ── */
  if (ts.isAsExpression(expression)) {
    return evaluateExpression(expression.expression, context);
  }

  /* ── Arrow function returning JSX (for props like icon={() => <Icon />}) ── */
  if (ts.isArrowFunction(expression)) {
    const body = expression.body;
    // For zero-arg or single-arg arrow returning JSX, evaluate the body
    if (!ts.isBlock(body)) {
      // Try to evaluate as JSX
      if (ts.isJsxElement(body) || ts.isJsxSelfClosingElement(body) || ts.isParenthesizedExpression(body)) {
        return evaluateExpression(body, context);
      }
    } else {
      // Block body — find return statement with JSX
      for (const stmt of body.statements) {
        if (ts.isReturnStatement(stmt) && stmt.expression) {
          if (ts.isJsxElement(stmt.expression) || ts.isJsxSelfClosingElement(stmt.expression)) {
            return evaluateExpression(stmt.expression, context);
          }
        }
      }
    }
  }

  pushWarning(
    context,
    `Expression \`${expression.getText().slice(0, 80)}\` could not be evaluated — the result was dropped from the extracted schema`,
    "skipped-expression",
  );
  return undefined;
}

/** Evaluate common call expressions: Math.*, string methods, number methods, .map() */
function evaluateCallExpression(
  expression: ts.CallExpression,
  context: ExtractContext,
): unknown {
  if (ts.isIdentifier(expression.expression)) {
    const functionName = expression.expression.text;
    if (functionName === "useState") {
      const initialValue = expression.arguments[0]
        ? evaluateExpression(expression.arguments[0], context)
        : undefined;
      return [initialValue, undefined];
    }
    const localFunction = context.functionContext.get(functionName);
    if (localFunction) {
      return evaluateFunctionLikeCall(localFunction, expression.arguments, context);
    }
    // Recognize common formatting helpers — return a placeholder string
    if (FORMAT_HELPERS.has(functionName)) {
      const arg0 = expression.arguments[0]
        ? evaluateExpression(expression.arguments[0], context)
        : undefined;
      if (arg0 !== undefined) {
        return `[${functionName}(${String(arg0)})]`;
      }
      return `[${functionName}(...)]`;
    }
    // Note unknown function calls as a warning rather than silently dropping
    if (!context.knownImports.has(functionName)) {
      pushWarning(
        context,
        `Call to \`${functionName}()\` could not be resolved — the return value was treated as unknown`,
        "unknown-import",
      );
    }
    return undefined;
  }

  if (!ts.isPropertyAccessExpression(expression.expression)) {
    return undefined;
  }

  const propAccess = expression.expression;
  const methodName = propAccess.name.text;
  const obj = evaluateExpression(propAccess.expression, context);

  /* ── Math methods ── */
  if (ts.isIdentifier(propAccess.expression) && propAccess.expression.text === "Math") {
    const arg0 = expression.arguments[0]
      ? evaluateExpression(expression.arguments[0], context)
      : undefined;
    if (typeof arg0 === "number") {
      switch (methodName) {
        case "round": return Math.round(arg0);
        case "floor": return Math.floor(arg0);
        case "ceil": return Math.ceil(arg0);
        case "abs": return Math.abs(arg0);
        case "min": {
          const nums = expression.arguments
            .map((a) => evaluateExpression(a, context))
            .filter((v): v is number => typeof v === "number");
          return nums.length > 0 ? Math.min(...nums) : undefined;
        }
        case "max": {
          const nums = expression.arguments
            .map((a) => evaluateExpression(a, context))
            .filter((v): v is number => typeof v === "number");
          return nums.length > 0 ? Math.max(...nums) : undefined;
        }
      }
    }
    return undefined;
  }

  /* ── String methods ── */
  if (typeof obj === "string") {
    switch (methodName) {
      case "toUpperCase": return obj.toUpperCase();
      case "toLowerCase": return obj.toLowerCase();
      case "trim": return obj.trim();
      case "trimStart": return obj.trimStart();
      case "trimEnd": return obj.trimEnd();
      case "slice": {
        const start = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        const end = expression.arguments[1] ? evaluateExpression(expression.arguments[1], context) : undefined;
        if (typeof start === "number") return obj.slice(start, typeof end === "number" ? end : undefined);
        return undefined;
      }
      case "substring": {
        const start = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        const end = expression.arguments[1] ? evaluateExpression(expression.arguments[1], context) : undefined;
        if (typeof start === "number") return obj.substring(start, typeof end === "number" ? end : undefined);
        return undefined;
      }
      case "replace": {
        const pattern = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        const replacement = expression.arguments[1] ? evaluateExpression(expression.arguments[1], context) : undefined;
        if (typeof pattern === "string" && typeof replacement === "string") return obj.replace(pattern, replacement);
        return undefined;
      }
      case "charAt": {
        const idx = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof idx === "number") return obj.charAt(idx);
        return obj.charAt(0);
      }
      case "includes": {
        const search = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof search === "string") return obj.includes(search);
        return undefined;
      }
      case "startsWith": {
        const search = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof search === "string") return obj.startsWith(search);
        return undefined;
      }
      case "endsWith": {
        const search = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof search === "string") return obj.endsWith(search);
        return undefined;
      }
    }
  }

  /* ── Number methods ── */
  if (typeof obj === "number") {
    switch (methodName) {
      case "toFixed": {
        const digits = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : 0;
        if (typeof digits === "number") return obj.toFixed(digits);
        return obj.toFixed();
      }
      case "toLocaleString": return obj.toLocaleString();
      case "toString": {
        const radix = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof radix === "number") return obj.toString(radix);
        return obj.toString();
      }
      case "toPrecision": {
        const precision = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        if (typeof precision === "number") return obj.toPrecision(precision);
        return undefined;
      }
    }
  }

  /* ── Date methods ── */
  if (obj instanceof Date) {
    switch (methodName) {
      case "toISOString":
        return obj.toISOString();
      case "toString":
        return obj.toString();
      case "toLocaleDateString": {
        const locale = expression.arguments[0]
          ? evaluateExpression(expression.arguments[0], context)
          : undefined;
        const options = expression.arguments[1]
          ? evaluateExpression(expression.arguments[1], context)
          : undefined;
        if (typeof locale === "string" && options && typeof options === "object") {
          return obj.toLocaleDateString(locale, options as Intl.DateTimeFormatOptions);
        }
        if (typeof locale === "string") {
          return obj.toLocaleDateString(locale);
        }
        return obj.toLocaleDateString();
      }
    }
  }

  /* ── Array.map() → handled elsewhere for JSX rendering; here evaluate for data ── */
  if (Array.isArray(obj) && methodName === "map") {
    // Handled in convertRenderableExpression for JSX contexts
    // For data contexts, try to evaluate the callback
    return evaluateArrayMap(obj, expression, context);
  }

  /* ── Array methods ── */
  if (Array.isArray(obj)) {
    switch (methodName) {
      case "filter": return evaluateArrayFilter(obj, expression, context);
      case "reduce": return evaluateArrayReduce(obj, expression, context);
      case "join": {
        const sep = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : ",";
        if (typeof sep === "string") return obj.join(sep);
        return obj.join(",");
      }
      case "slice": {
        const start = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        const end = expression.arguments[1] ? evaluateExpression(expression.arguments[1], context) : undefined;
        return obj.slice(
          typeof start === "number" ? start : undefined,
          typeof end === "number" ? end : undefined,
        );
      }
      case "includes": {
        const value = expression.arguments[0] ? evaluateExpression(expression.arguments[0], context) : undefined;
        return obj.includes(value);
      }
    }
  }

  return undefined;
}

function bindParameterValue(
  name: ts.BindingName,
  value: unknown,
  target: Record<string, unknown>,
): void {
  if (ts.isIdentifier(name)) {
    target[name.text] = value;
    return;
  }

  if (ts.isObjectBindingPattern(name) && value && typeof value === "object") {
    for (const element of name.elements) {
      if (!ts.isIdentifier(element.name)) continue;
      const propertyName = element.propertyName && ts.isIdentifier(element.propertyName)
        ? element.propertyName.text
        : element.name.text;
      target[element.name.text] = (value as Record<string, unknown>)[propertyName];
    }
    return;
  }

  if (ts.isArrayBindingPattern(name) && Array.isArray(value)) {
    name.elements.forEach((element, index) => {
      if (!ts.isBindingElement(element) || !ts.isIdentifier(element.name)) return;
      target[element.name.text] = value[index];
    });
  }
}

function evaluateFunctionLikeCall(
  declaration: ts.FunctionLikeDeclarationBase,
  args: readonly ts.Expression[],
  context: ExtractContext,
): unknown {
  const bindingContext: Record<string, unknown> = {
    ...context.bindingContext,
  };

  declaration.parameters.forEach((parameter, index) => {
    const argValue = args[index] ? evaluateExpression(args[index], context) : undefined;
    bindParameterValue(parameter.name, argValue, bindingContext);
  });

  const childContext: ExtractContext = {
    ...context,
    bindingContext,
  };
  augmentBindingContextFromBody(declaration, childContext);

  const returned = findReturnedExpression(declaration);
  if (!returned) {
    return undefined;
  }
  return evaluateExpression(returned, childContext);
}

/** Evaluate an array.map() callback for data (non-JSX) contexts */
function evaluateArrayMap(
  array: unknown[],
  callExpr: ts.CallExpression,
  context: ExtractContext,
): unknown[] | undefined {
  const callback = callExpr.arguments[0];
  if (!callback) return undefined;

  if (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) {
    const params = callback.parameters;
    const itemParam = params[0]?.name;
    const indexParam = params[1]?.name;

    if (!itemParam || !ts.isIdentifier(itemParam)) return undefined;

    const results: unknown[] = [];
    for (let i = 0; i < array.length; i++) {
      const itemContext: ExtractContext = {
        ...context,
        bindingContext: {
          ...context.bindingContext,
          [itemParam.text]: array[i],
          ...(indexParam && ts.isIdentifier(indexParam) ? { [indexParam.text]: i } : {}),
        },
      };

      const body = callback.body;
      if (ts.isBlock(body)) {
        // find return statement
        for (const stmt of body.statements) {
          if (ts.isReturnStatement(stmt) && stmt.expression) {
            results.push(evaluateExpression(stmt.expression, itemContext));
            break;
          }
        }
      } else {
        results.push(evaluateExpression(body, itemContext));
      }
    }
    return results;
  }

  return undefined;
}

function evaluateArrayReduce(
  array: unknown[],
  callExpr: ts.CallExpression,
  context: ExtractContext,
): unknown {
  const callback = callExpr.arguments[0];
  if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) {
    return undefined;
  }

  const params = callback.parameters;
  const accParam = params[0]?.name;
  const itemParam = params[1]?.name;
  const indexParam = params[2]?.name;
  if (!accParam || !ts.isIdentifier(accParam) || !itemParam || !ts.isIdentifier(itemParam)) {
    return undefined;
  }

  let accumulator = callExpr.arguments[1]
    ? evaluateExpression(callExpr.arguments[1], context)
    : array[0];
  const startIndex = callExpr.arguments[1] ? 0 : 1;

  for (let i = startIndex; i < array.length; i++) {
    const itemContext: ExtractContext = {
      ...context,
      bindingContext: {
        ...context.bindingContext,
        [accParam.text]: accumulator,
        [itemParam.text]: array[i],
        ...(indexParam && ts.isIdentifier(indexParam) ? { [indexParam.text]: i } : {}),
      },
    };

    const body = callback.body;
    if (ts.isBlock(body)) {
      let reduced: unknown = accumulator;
      for (const stmt of body.statements) {
        if (ts.isReturnStatement(stmt) && stmt.expression) {
          reduced = evaluateExpression(stmt.expression, itemContext);
          break;
        }
      }
      accumulator = reduced;
    } else {
      accumulator = evaluateExpression(body, itemContext);
    }
  }

  return accumulator;
}

function evaluateArrayFilter(
  array: unknown[],
  callExpr: ts.CallExpression,
  context: ExtractContext,
): unknown[] | undefined {
  const callback = callExpr.arguments[0];
  if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) {
    return undefined;
  }

  const params = callback.parameters;
  const itemParam = params[0]?.name;
  const indexParam = params[1]?.name;
  if (!itemParam || !ts.isIdentifier(itemParam)) return undefined;

  const results: unknown[] = [];
  for (let i = 0; i < array.length; i++) {
    const itemContext: ExtractContext = {
      ...context,
      bindingContext: {
        ...context.bindingContext,
        [itemParam.text]: array[i],
        ...(indexParam && ts.isIdentifier(indexParam) ? { [indexParam.text]: i } : {}),
      },
    };

    const body = callback.body;
    let keep = false;
    if (ts.isBlock(body)) {
      for (const stmt of body.statements) {
        if (ts.isReturnStatement(stmt) && stmt.expression) {
          keep = Boolean(evaluateExpression(stmt.expression, itemContext));
          break;
        }
      }
    } else {
      keep = Boolean(evaluateExpression(body, itemContext));
    }
    if (keep) results.push(array[i]);
  }
  return results;
}

function evaluateCondition(expression: ts.Expression, context: ExtractContext): boolean {
  if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken) {
    return !evaluateCondition(expression.operand, context);
  }

  if (ts.isParenthesizedExpression(expression)) {
    return evaluateCondition(expression.expression, context);
  }

  if (ts.isBinaryExpression(expression)) {
    const left = evaluateExpression(expression.left, context);
    const right = evaluateExpression(expression.right, context);

    switch (expression.operatorToken.kind) {
      case ts.SyntaxKind.EqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
        return left === right;
      case ts.SyntaxKind.ExclamationEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsEqualsToken:
        return left !== right;
      case ts.SyntaxKind.GreaterThanToken:
        return typeof left === "number" && typeof right === "number" ? left > right : false;
      case ts.SyntaxKind.GreaterThanEqualsToken:
        return typeof left === "number" && typeof right === "number" ? left >= right : false;
      case ts.SyntaxKind.LessThanToken:
        return typeof left === "number" && typeof right === "number" ? left < right : false;
      case ts.SyntaxKind.LessThanEqualsToken:
        return typeof left === "number" && typeof right === "number" ? left <= right : false;
      case ts.SyntaxKind.BarBarToken:
        return Boolean(left) || Boolean(right);
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return Boolean(left) && Boolean(right);
      default:
        break;
    }
  }

  return Boolean(evaluateExpression(expression, context));
}

function classNamesFromValue(value: unknown): string[] {
  if (typeof value === "string") {
    return value.split(/\s+/).filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => classNamesFromValue(item));
  }
  return [];
}

function collectClassNameTokens(
  expression: ts.Expression,
  context: ExtractContext,
): string[] {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return classNamesFromValue(expression.text);
  }

  if (ts.isTemplateExpression(expression)) {
    const value = evaluateExpression(expression, context);
    return classNamesFromValue(value);
  }

  if (ts.isIdentifier(expression)) {
    return classNamesFromValue(evaluateExpression(expression, context));
  }

  if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
    return classNamesFromValue(evaluateExpression(expression, context));
  }

  if (ts.isConditionalExpression(expression)) {
    return evaluateCondition(expression.condition, context)
      ? collectClassNameTokens(expression.whenTrue, context)
      : collectClassNameTokens(expression.whenFalse, context);
  }

  if (ts.isBinaryExpression(expression)) {
    if (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return evaluateCondition(expression.left, context)
        ? collectClassNameTokens(expression.right, context)
        : [];
    }
    if (expression.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      const left = collectClassNameTokens(expression.left, context);
      return left.length > 0 ? left : collectClassNameTokens(expression.right, context);
    }
  }

  if (ts.isArrayLiteralExpression(expression)) {
    return expression.elements.flatMap((element) =>
      ts.isSpreadElement(element)
        ? classNamesFromValue(evaluateExpression(element.expression, context))
        : collectClassNameTokens(element, context),
    );
  }

  if (ts.isObjectLiteralExpression(expression)) {
    const result: string[] = [];
    for (const property of expression.properties) {
      if (ts.isPropertyAssignment(property)) {
        const key = ts.isIdentifier(property.name)
          ? property.name.text
          : ts.isStringLiteral(property.name)
            ? property.name.text
            : undefined;
        if (!key) continue;
        if (evaluateCondition(property.initializer, context)) {
          result.push(key);
        }
      } else if (ts.isShorthandPropertyAssignment(property)) {
        if (evaluateCondition(property.name, context)) {
          result.push(property.name.text);
        }
      }
    }
    return result;
  }

  if (ts.isCallExpression(expression)) {
    const callee =
      ts.isIdentifier(expression.expression) ? expression.expression.text : undefined;
    if (callee && ["clsx", "classnames", "cn", "cx"].includes(callee)) {
      return expression.arguments.flatMap((arg) => collectClassNameTokens(arg, context));
    }
  }

  return classNamesFromValue(evaluateExpression(expression, context));
}

function resolveClassNameValue(
  expression: ts.Expression,
  context: ExtractContext,
): string | undefined {
  const tokens = collectClassNameTokens(expression, context);
  if (tokens.length === 0) {
    return undefined;
  }
  const unique = Array.from(new Set(tokens));
  return unique.join(" ");
}

/* ── Style extraction ── */

function normalizeSize(value: unknown): UIValue | undefined {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed === "100%") {
    return "fill";
  }
  if (trimmed === "auto") {
    return "hug";
  }
  return trimmed;
}

function parseBorder(value: string): { color: string; width: number | string } | undefined {
  const parts = value.trim().split(/\s+/);
  const color = parts.at(-1);
  if (!color) {
    return undefined;
  }
  const widthToken = parts.find((part) => /\d/.test(part)) ?? "1";
  const numericWidth = Number.parseFloat(widthToken);
  return {
    color,
    width: Number.isFinite(numericWidth) ? numericWidth : widthToken,
  };
}

function collectJsxAttributes(
  attributes: ts.JsxAttributes,
  context: ExtractContext,
): AttributeMap {
  const values: AttributeMap = {};

  for (const attribute of attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) {
      continue;
    }

    if (!attribute.initializer) {
      values[attribute.name.text] = true;
      continue;
    }

    if (ts.isStringLiteral(attribute.initializer)) {
      values[attribute.name.text] = attribute.initializer.text;
      continue;
    }

    if (ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression) {
      const expr = attribute.initializer.expression;

      // CSS Module detection: className={styles.someClass}
      if (
        attribute.name.text === "className" &&
        ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        context.cssModuleIdentifiers.has(expr.expression.text)
      ) {
        values[attribute.name.text] = expr.name.text;
        values["__cssModuleClassName"] = expr.name.text;
        continue;
      }

      if (attribute.name.text === "className") {
        const resolved = resolveClassNameValue(expr, context);
        if (resolved) {
          values[attribute.name.text] = resolved;
          continue;
        }
      }

      values[attribute.name.text] = evaluateExpression(expr, context);
    }
  }

  return values;
}

function extractStyleData(props: AttributeMap): ExtractedStyle {
  const styleTarget: ExtractedStyle = { styleCss: {} };
  const className = typeof props.className === "string" ? props.className : undefined;
  if (className) {
    const utilityStyle = parseUtilityClasses(className);
    styleTarget.styleCss = { ...styleTarget.styleCss, ...utilityStyle.css };
    if (utilityStyle.padding) styleTarget.padding = utilityStyle.padding;
    if (utilityStyle.gap != null) styleTarget.gap = utilityStyle.gap;
    if (utilityStyle.width != null) styleTarget.width = utilityStyle.width;
    if (utilityStyle.height != null) styleTarget.height = utilityStyle.height;
    if (utilityStyle.minWidth != null) styleTarget.minWidth = utilityStyle.minWidth;
    if (utilityStyle.minHeight != null) styleTarget.minHeight = utilityStyle.minHeight;
    if (utilityStyle.maxWidth != null) styleTarget.maxWidth = utilityStyle.maxWidth;
    if (utilityStyle.maxHeight != null) styleTarget.maxHeight = utilityStyle.maxHeight;
    if (utilityStyle.fills) styleTarget.fills = utilityStyle.fills;
    if (utilityStyle.strokes) styleTarget.strokes = utilityStyle.strokes;
    if (utilityStyle.radius != null) styleTarget.radius = utilityStyle.radius;
    if (utilityStyle.textColor) styleTarget.textColor = utilityStyle.textColor;
    if (utilityStyle.fontSize != null) styleTarget.fontSize = utilityStyle.fontSize;
    if (utilityStyle.fontWeight != null) styleTarget.fontWeight = utilityStyle.fontWeight;
  }
  const styleValue = props.style;

  if (!styleValue || typeof styleValue !== "object") {
    if (styleTarget.styleCss.display === "flex") {
      styleTarget.layout = styleTarget.styleCss.flexDirection === "column" ? "vertical" : "horizontal";
    }
    return styleTarget;
  }

  const style = styleValue as Record<string, unknown>;

  for (const [key, value] of Object.entries(style)) {
    if (typeof value === "string" || typeof value === "number") {
      styleTarget.styleCss[key] = value;
    }
  }

  if (typeof style.backgroundColor === "string") {
    styleTarget.fills = [{ type: "solid", color: style.backgroundColor }];
  } else if (typeof style.background === "string") {
    styleTarget.fills = [{ type: "solid", color: style.background }];
  }

  if (typeof style.border === "string") {
    const stroke = parseBorder(style.border);
    if (stroke) {
      styleTarget.strokes = [stroke];
    }
  } else if (typeof style.borderColor === "string") {
    styleTarget.strokes = [{
      color: style.borderColor,
      width: typeof style.borderWidth === "number" || typeof style.borderWidth === "string"
        ? style.borderWidth
        : 1,
    }];
  }

  if (typeof style.borderRadius === "number" || typeof style.borderRadius === "string") {
    styleTarget.radius = style.borderRadius;
  }

  if (typeof style.padding === "number") {
    styleTarget.padding = toPadding(style.padding);
  } else if (typeof style.padding === "string") {
    styleTarget.padding = parsePaddingShorthand(style.padding);
  }

  if (typeof style.gap === "number" || typeof style.gap === "string") {
    styleTarget.gap = style.gap as UIValue;
  }

  styleTarget.width = normalizeSize(style.width);
  styleTarget.height = normalizeSize(style.height);
  styleTarget.minWidth = normalizeSize(style.minWidth);
  styleTarget.minHeight = normalizeSize(style.minHeight);
  styleTarget.maxWidth = normalizeSize(style.maxWidth);
  styleTarget.maxHeight = normalizeSize(style.maxHeight);

  if (typeof style.color === "string") {
    styleTarget.textColor = style.color;
  }
  if (typeof style.fontSize === "number" || typeof style.fontSize === "string") {
    styleTarget.fontSize = style.fontSize;
  }
  if (typeof style.fontWeight === "number" || typeof style.fontWeight === "string") {
    styleTarget.fontWeight = style.fontWeight;
  }
  if (typeof style.lineHeight === "number" || typeof style.lineHeight === "string") {
    styleTarget.lineHeight = style.lineHeight;
  }

  if (style.display === "flex") {
    styleTarget.layout = style.flexDirection === "column" ? "vertical" : "horizontal";
  } else if (style.position === "absolute") {
    styleTarget.layout = "absolute";
  } else if (styleTarget.styleCss.display === "flex") {
    styleTarget.layout = styleTarget.styleCss.flexDirection === "column" ? "vertical" : "horizontal";
  }

  return styleTarget;
}

/* ── Component classification ── */

function classifyComponent(tagName: string): ComponentProfile {
  const table: Record<string, ComponentProfile> = {
    Typography: { renderKind: "typography", label: "Text" },
    Card: { renderKind: "card", label: "Card" },
    Button: { renderKind: "button", label: "Button" },
    Input: { renderKind: "input", label: "Input" },
    Select: { renderKind: "input", label: "Select" },
    SelectTrigger: { renderKind: "input", label: "Select trigger" },
    SelectValue: { renderKind: "input", label: "Select value" },
    SelectContent: { renderKind: "menu", label: "Menu" },
    SelectItem: { renderKind: "menu-item", label: "Menu item" },
    PieChart: { renderKind: "chart", label: "Pie Chart", placeholderKind: "pie-chart" },
    BarChart: { renderKind: "chart", label: "Bar Chart", placeholderKind: "bar-chart" },
    Icon: { renderKind: "icon", label: "Icon" },
  };

  if (tagName in table) {
    return table[tagName];
  }

  if (tagName === "button") {
    return { renderKind: "button", label: "Button" };
  }

  if (tagName === "input" || tagName === "select") {
    return { renderKind: "input", label: tagName };
  }

  if (tagName === "img") {
    return { renderKind: "image", label: "Image" };
  }

  if (tagName[0] && tagName[0] === tagName[0].toUpperCase()) {
    if (tagName.endsWith("Selector")) {
      return { renderKind: "input", label: tagName };
    }
    return { renderKind: "component", label: tagName };
  }

  return { renderKind: "frame", label: tagName };
}

function typographyStyleFromVariant(variant: unknown): Partial<UITextNode> {
  const value = typeof variant === "string" ? variant : "";
  if (value.includes("display")) {
    return { fontSize: "var(--font-size-xxl)", fontWeight: 700, lineHeight: "1.1" };
  }
  if (value.includes("semibold")) {
    return { fontSize: "16px", fontWeight: 600, lineHeight: "1.35" };
  }
  if (value.includes("secondary")) {
    return { fontSize: "14px", fontWeight: 400, lineHeight: "1.4", color: "var(--text-secondary)" };
  }
  return { fontSize: "16px", fontWeight: 500, lineHeight: "1.4" };
}

function textFromChildren(childNodes: UISchemaNode[]): string | undefined {
  const texts = childNodes
    .filter((child): child is UITextNode => child.type === "text")
    .map((child) => child.text.trim())
    .filter(Boolean);
  return texts.length > 0 ? texts.join(" ") : undefined;
}

/* ── Placeholder frame building ── */

function buildPlaceholderFrame(
  context: ExtractContext,
  tagName: string,
  profile: ComponentProfile,
  childNodes: UISchemaNode[],
  styleData: ExtractedStyle,
  props: AttributeMap,
): UIFrameNode {
  const fallbackLabel =
    textFromChildren(childNodes) ??
    (typeof props["aria-label"] === "string" ? props["aria-label"] : undefined) ??
    profile.label;

  const defaultCss: Record<string, string | number> = {
    ...(profile.renderKind === "card" ? {
      backgroundColor: "var(--surface-card)",
      border: "1px solid var(--border-primary)",
      borderRadius: "var(--radius-md)",
      padding: "var(--spacing-x3)",
    } : {}),
    ...(profile.renderKind === "button" ? {
      backgroundColor: "var(--button-surface)",
      border: "1px solid var(--button-border)",
      borderRadius: "var(--radius-sm)",
      minHeight: "40px",
      padding: "0 var(--spacing-x3)",
      alignItems: "center",
      justifyContent: "center",
    } : {}),
    ...(profile.renderKind === "input" ? {
      backgroundColor: "var(--surface-card)",
      border: "1px solid var(--border-primary)",
      borderRadius: "var(--radius-sm)",
      minHeight: "40px",
      padding: "0 var(--spacing-x3)",
      alignItems: "center",
      justifyContent: "space-between",
    } : {}),
    ...(profile.renderKind === "menu" ? {
      backgroundColor: "var(--surface-elevated)",
      border: "1px dashed var(--border-primary)",
      borderRadius: "var(--radius-sm)",
      padding: "var(--spacing-x2)",
      gap: "var(--spacing-x2)",
    } : {}),
    ...(profile.renderKind === "chart" ? {
      backgroundColor: "linear-gradient(180deg, rgba(37,99,235,0.08), rgba(15,23,42,0.02))",
      border: "1px dashed var(--border-primary)",
      borderRadius: "var(--radius-md)",
      minHeight: "200px",
      alignItems: "center",
      justifyContent: "center",
      padding: "var(--spacing-x3)",
    } : {}),
    ...(profile.renderKind === "icon" ? {
      backgroundColor: "rgba(15,23,42,0.06)",
      border: "1px solid rgba(15,23,42,0.08)",
      borderRadius: "999px",
      width: "32px",
      height: "32px",
      alignItems: "center",
      justifyContent: "center",
    } : {}),
    ...(profile.renderKind === "component" ? {
      backgroundColor: "rgba(37,99,235,0.05)",
      border: "1px dashed rgba(59,130,246,0.35)",
      borderRadius: "var(--radius-sm)",
      padding: "var(--spacing-x2)",
      minHeight: "32px",
    } : {}),
  };

  const inputLikeLabel =
    typeof props.displayValue === "string" ? props.displayValue :
    typeof props.value === "string" ? props.value :
    typeof props.placeholder === "string" ? props.placeholder :
    fallbackLabel;

  const startEnhancer = props.startEnhancer as JsxValueMarker | undefined;
  const synthesizedInputChildren =
    profile.renderKind === "input"
      ? [
          ...(startEnhancer?.__scenarioJsx
            ? [buildPlaceholderFrame(
                context,
                startEnhancer.tagName,
                classifyComponent(startEnhancer.tagName),
                [],
                extractStyleData(startEnhancer.props),
                startEnhancer.props,
              )]
            : []),
          createTextNode(
            context,
            inputLikeLabel,
            `${tagName}-input-label`,
            {
              fontSize: typeof props.displayValue === "string" || typeof props.value === "string" ? "15px" : "14px",
              color: typeof props.displayValue === "string" || typeof props.value === "string"
                ? "#334155"
                : "var(--text-secondary)",
            },
          ),
        ]
      : [];

  const synthesizedChildren = childNodes.length > 0
    ? childNodes
    : profile.renderKind === "input"
      ? synthesizedInputChildren
      : [createTextNode(context, fallbackLabel, `${tagName}-label`, { fontSize: "13px", color: "var(--text-secondary)" })];

  const cssModuleClassName = typeof props["__cssModuleClassName"] === "string" ? props["__cssModuleClassName"] : undefined;

  return {
    id: nextNodeId(context, "frame"),
    type: "frame",
    name: tagName,
    label: fallbackLabel,
    renderKind: profile.renderKind,
    layout: styleData.layout ?? (profile.renderKind === "button" || profile.renderKind === "icon" || profile.renderKind === "input" ? "horizontal" : "vertical"),
    gap: styleData.gap,
    padding: styleData.padding,
    width: styleData.width,
    height: styleData.height,
    minWidth: styleData.minWidth,
    minHeight: styleData.minHeight,
    maxWidth: styleData.maxWidth,
    maxHeight: styleData.maxHeight,
    fills: styleData.fills,
    strokes: styleData.strokes,
    radius: styleData.radius,
    children: synthesizedChildren,
    styleHints: {
      css: {
        ...defaultCss,
        ...styleData.styleCss,
        ...(cssModuleClassName ? { className: cssModuleClassName } : {}),
      },
      placeholderKind: profile.placeholderKind,
      textVariant: profile.textVariant,
      componentName: tagName,
    },
    source: {
      component: context.componentId,
      elementHint: tagName,
    },
  };
}

/* ── JSX conversion ── */

function convertRenderableExpression(
  expression: ts.Expression,
  context: ExtractContext,
): UISchemaNode[] {
  if (ts.isParenthesizedExpression(expression)) {
    return convertRenderableExpression(expression.expression, context);
  }

  if (ts.isJsxElement(expression)) {
    return [
      convertJsxElement(
        expression.openingElement.tagName.getText(),
        expression.children,
        expression.openingElement.attributes,
        context,
      ),
    ];
  }

  if (ts.isJsxSelfClosingElement(expression)) {
    return [convertSelfClosingElement(expression.tagName.getText(), expression.attributes, context)];
  }

  if (ts.isJsxFragment(expression)) {
    return expression.children.flatMap((child) => convertJsxChild(child, context));
  }

  if (ts.isConditionalExpression(expression)) {
    return evaluateCondition(expression.condition, context)
      ? convertRenderableExpression(expression.whenTrue, context)
      : convertRenderableExpression(expression.whenFalse, context);
  }

  /* ── Collection rendering: array.map(item => <Component />), .filter().map(), .reduce() ── */
  if (ts.isCallExpression(expression) && ts.isPropertyAccessExpression(expression.expression)) {
    const propAccess = expression.expression;
    if (propAccess.name.text === "map") {
      // This handles plain .map() and also .filter().map() chains since
      // evaluateExpression on the array expression will evaluate the filter call.
      const mapResult = convertMapExpression(propAccess.expression, expression, context);
      if (mapResult) return mapResult;
    }
    // Handle .reduce() calls that produce renderable content
    if (propAccess.name.text === "reduce") {
      const result = evaluateExpression(expression, context);
      if (typeof result === "string" || typeof result === "number" || typeof result === "boolean") {
        return [createTextNode(context, String(result), "expression")];
      }
    }
  }

  const value = evaluateExpression(expression, context);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return [createTextNode(context, String(value), "expression")];
  }

  pushWarning(
    context,
    `Renderable expression \`${expression.getText().slice(0, 80)}\` could not be materialized — its subtree was skipped`,
    "skipped-expression",
  );
  return [];
}

/** Materialize a .map() call into repeated child nodes (up to 3 items). */
function convertMapExpression(
  arrayExpression: ts.Expression,
  callExpression: ts.CallExpression,
  context: ExtractContext,
): UISchemaNode[] | undefined {
  const array = evaluateExpression(arrayExpression, context);
  if (!Array.isArray(array) || array.length === 0) return undefined;

  const callback = callExpression.arguments[0];
  if (!callback) return undefined;

  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return undefined;

  const params = callback.parameters;
  const itemParam = params[0]?.name;
  const indexParam = params[1]?.name;
  if (!itemParam || !ts.isIdentifier(itemParam)) return undefined;

  // Take up to 3 items
  const items = array.slice(0, 3);
  const results: UISchemaNode[] = [];

  for (let i = 0; i < items.length; i++) {
    const itemContext: ExtractContext = {
      ...context,
      bindingContext: {
        ...context.bindingContext,
        [itemParam.text]: items[i],
        ...(indexParam && ts.isIdentifier(indexParam) ? { [indexParam.text]: i } : {}),
      },
    };

    const body = callback.body;
    if (ts.isBlock(body)) {
      for (const stmt of body.statements) {
        if (ts.isReturnStatement(stmt) && stmt.expression) {
          results.push(...convertRenderableExpression(stmt.expression, itemContext));
          break;
        }
      }
    } else {
      results.push(...convertRenderableExpression(body, itemContext));
    }
  }

  return results.length > 0 ? results : undefined;
}

function convertJsxChild(child: ts.JsxChild, context: ExtractContext): UISchemaNode[] {
  if (ts.isJsxText(child)) {
    const text = child.getText().replace(/\s+/g, " ").trim();
    return text ? [createTextNode(context, text)] : [];
  }

  if (ts.isJsxExpression(child)) {
    if (!child.expression) {
      return [];
    }

    if (
      ts.isBinaryExpression(child.expression) &&
      child.expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      return evaluateCondition(child.expression.left, context)
        ? convertRenderableExpression(child.expression.right, context)
        : [];
    }

    return convertRenderableExpression(child.expression, context);
  }

  if (ts.isJsxElement(child)) {
    return [
      convertJsxElement(
        child.openingElement.tagName.getText(),
        child.children,
        child.openingElement.attributes,
        context,
      ),
    ];
  }

  if (ts.isJsxSelfClosingElement(child)) {
    return [convertSelfClosingElement(child.tagName.getText(), child.attributes, context)];
  }

  if (ts.isJsxFragment(child)) {
    return child.children.flatMap((fragmentChild) => convertJsxChild(fragmentChild, context));
  }

  return [];
}

function containerLayoutForTag(tagName: string): "vertical" | "horizontal" | "absolute" {
  if (tagName === "header" || tagName === "footer" || tagName === "nav") {
    return "horizontal";
  }
  return "vertical";
}

/** Extract JSX elements passed as props (icon={<X/>}, renderItem={(item) => <Y/>}, etc.) */
function extractJsxAttributeChildren(
  props: AttributeMap,
  context: ExtractContext,
): UISchemaNode[] {
  const results: UISchemaNode[] = [];
  const skipProps = new Set(["className", "style", "key", "ref", "children", "startEnhancer", "__cssModuleClassName"]);

  for (const [propName, value] of Object.entries(props)) {
    if (skipProps.has(propName)) continue;
    if (!value || typeof value !== "object") continue;

    const marker = value as JsxValueMarker;
    if (marker.__scenarioJsx) {
      const profile = classifyComponent(marker.tagName);
      const frame = buildPlaceholderFrame(
        context,
        marker.tagName,
        profile,
        [],
        extractStyleData(marker.props),
        marker.props,
      );
      // Add a label indicating the prop role
      frame.label = `${propName}: ${marker.tagName}`;
      results.push(frame);
    }
  }

  return results;
}

function convertJsxElement(
  tagName: string,
  children: ts.NodeArray<ts.JsxChild>,
  attributes: ts.JsxAttributes,
  context: ExtractContext,
): UISchemaNode {
  const props = collectJsxAttributes(attributes, context);
  const childNodes = children.flatMap((child) => convertJsxChild(child, context));
  const styleData = extractStyleData(props);
  const profile = classifyComponent(tagName);

  // Build CSS module className hint
  const cssModuleClassName = typeof props["__cssModuleClassName"] === "string" ? props["__cssModuleClassName"] : undefined;

  if (profile.renderKind === "typography") {
    const textContent =
      textFromChildren(childNodes) ??
      (typeof props["aria-label"] === "string" ? props["aria-label"] : undefined) ??
      profile.label;
    const variantStyles = typographyStyleFromVariant(props.variant);
    return createTextNode(
      context,
      textContent,
      tagName,
      {
        name: tagName,
        renderKind: "typography",
        label: textContent,
        color: typeof props.color === "string" ? `var(--text-${props.color})` : styleData.textColor,
        fontSize: styleData.fontSize ?? variantStyles.fontSize,
        fontWeight: styleData.fontWeight ?? variantStyles.fontWeight,
        lineHeight: styleData.lineHeight ?? variantStyles.lineHeight,
        width: styleData.width,
        styleHints: {
          css: {
            ...styleData.styleCss,
            ...(cssModuleClassName ? { className: cssModuleClassName } : {}),
          },
          textVariant: typeof props.variant === "string" ? props.variant : undefined,
          componentName: tagName,
        },
      },
    );
  }

  // Extract JSX attribute children for component-like elements
  const jsxAttrChildren = extractJsxAttributeChildren(props, context);
  const allChildren = [...childNodes, ...jsxAttrChildren];

  const isNative = /^[a-z]/.test(tagName);
  if (!isNative || profile.renderKind !== "frame") {
    return buildPlaceholderFrame(context, tagName, profile, allChildren, styleData, props);
  }

  return {
    id: nextNodeId(context, "frame"),
    type: "frame",
    name: tagName,
    label: tagName,
    renderKind: "frame",
    layout: styleData.layout ?? containerLayoutForTag(tagName),
    gap: styleData.gap,
    padding: styleData.padding,
    width: styleData.width,
    height: styleData.height,
    minWidth: styleData.minWidth,
    minHeight: styleData.minHeight,
    maxWidth: styleData.maxWidth,
    maxHeight: styleData.maxHeight,
    fills: styleData.fills,
    strokes: styleData.strokes,
    radius: styleData.radius,
    children: allChildren,
    styleHints: {
      css: {
        ...styleData.styleCss,
        ...(cssModuleClassName ? { className: cssModuleClassName } : {}),
      },
      componentName: tagName,
    },
    source: {
      component: context.componentId,
      elementHint: tagName,
    },
  };
}

function convertSelfClosingElement(
  tagName: string,
  attributes: ts.JsxAttributes,
  context: ExtractContext,
): UISchemaNode {
  const props = collectJsxAttributes(attributes, context);
  const styleData = extractStyleData(props);
  const profile = classifyComponent(tagName);
  const cssModuleClassName = typeof props["__cssModuleClassName"] === "string" ? props["__cssModuleClassName"] : undefined;

  if (profile.renderKind === "icon") {
    return {
      id: nextNodeId(context, "frame"),
      type: "frame",
      name: tagName,
      label: typeof props.name === "string" ? props.name : profile.label,
      renderKind: "icon",
      layout: "horizontal",
      width: styleData.width ?? "32px",
      height: styleData.height ?? "32px",
      radius: styleData.radius ?? "999px",
      children: [createTextNode(context, typeof props.name === "string" ? props.name : "Icon", tagName, { fontSize: "11px", color: "var(--text-secondary)" })],
      styleHints: {
        css: {
          backgroundColor: "rgba(15,23,42,0.06)",
          border: "1px solid rgba(15,23,42,0.08)",
          alignItems: "center",
          justifyContent: "center",
          ...styleData.styleCss,
          ...(cssModuleClassName ? { className: cssModuleClassName } : {}),
        },
        componentName: tagName,
      },
      source: {
        component: context.componentId,
        elementHint: tagName,
      },
    };
  }

  // Extract JSX attribute children
  const jsxAttrChildren = extractJsxAttributeChildren(props, context);

  return buildPlaceholderFrame(context, tagName, profile, jsxAttrChildren, styleData, props);
}

/* ── Component discovery ── */

function findFunctionDeclaration(
  sourceFile: ts.SourceFile,
  componentId: string,
): ts.FunctionLikeDeclarationBase | undefined {
  const functionMap = new Map<string, ts.FunctionLikeDeclarationBase>();
  const initializerMap = new Map<string, ts.Expression>();

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functionMap.set(statement.name.text, statement);
    }

    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) {
          continue;
        }
        initializerMap.set(declaration.name.text, declaration.initializer);

        if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)) {
          functionMap.set(declaration.name.text, declaration.initializer);
        }
      }
    }
  }

  if (functionMap.has(componentId)) {
    return functionMap.get(componentId);
  }

  const resolveFromExpression = (
    expr: ts.Expression,
  ): ts.FunctionLikeDeclarationBase | undefined => {
    if (ts.isParenthesizedExpression(expr)) {
      return resolveFromExpression(expr.expression);
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      return expr;
    }
    if (ts.isIdentifier(expr)) {
      return functionMap.get(expr.text);
    }
    if (ts.isCallExpression(expr)) {
      for (const arg of expr.arguments) {
        const resolved = resolveFromExpression(arg);
        if (resolved) return resolved;
      }
    }
    return undefined;
  };

  const initializer = initializerMap.get(componentId);
  if (initializer) {
    const resolved = resolveFromExpression(initializer);
    if (resolved) {
      return resolved;
    }
  }

  return undefined;
}

function buildBindingContext(
  declaration: ts.FunctionLikeDeclarationBase,
  propsContext: Record<string, unknown>,
): Record<string, unknown> {
  const bindingContext: Record<string, unknown> = { props: propsContext };
  const firstParameter = declaration.parameters[0];

  if (!firstParameter) {
    return bindingContext;
  }

  if (ts.isIdentifier(firstParameter.name)) {
    bindingContext[firstParameter.name.text] = propsContext;
    return bindingContext;
  }

  if (ts.isObjectBindingPattern(firstParameter.name)) {
    for (const element of firstParameter.name.elements) {
      if (!ts.isIdentifier(element.name)) {
        continue;
      }
      const propertyName = element.propertyName && ts.isIdentifier(element.propertyName)
        ? element.propertyName.text
        : element.name.text;
      bindingContext[element.name.text] = propsContext[propertyName];
    }
  }

  return bindingContext;
}

function collectTopLevelFunctionDeclarations(
  sourceFile: ts.SourceFile,
): Map<string, ts.FunctionLikeDeclarationBase> {
  const functions = new Map<string, ts.FunctionLikeDeclarationBase>();

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functions.set(statement.name.text, statement);
      continue;
    }

    if (!ts.isVariableStatement(statement)) continue;
    for (const declarationItem of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declarationItem.name) || !declarationItem.initializer) continue;
      if (ts.isArrowFunction(declarationItem.initializer) || ts.isFunctionExpression(declarationItem.initializer)) {
        functions.set(declarationItem.name.text, declarationItem.initializer);
      }
    }
  }

  return functions;
}

async function resolveImportPath(
  containingFile: string,
  specifier: string,
): Promise<string | undefined> {
  const base = path.resolve(path.dirname(containingFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.js"),
    path.join(base, "index.jsx"),
  ];

  for (const candidate of candidates) {
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch {
      // try next
    }
  }

  return undefined;
}

async function collectImportedFunctionDeclarations(
  sourceFile: ts.SourceFile,
): Promise<Map<string, ts.FunctionLikeDeclarationBase>> {
  const importedFunctions = new Map<string, ts.FunctionLikeDeclarationBase>();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith(".")) {
      continue;
    }

    const importClause = statement.importClause;
    if (!importClause || importClause.isTypeOnly) {
      continue;
    }

    const resolvedPath = await resolveImportPath(sourceFile.fileName, specifier);
    if (!resolvedPath) {
      continue;
    }

    const importedSource = await readFile(resolvedPath, "utf8").catch(() => "");
    if (!importedSource) {
      continue;
    }
    const importedFile = ts.createSourceFile(
      resolvedPath,
      importedSource,
      ts.ScriptTarget.Latest,
      true,
      resolvedPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const exportedFunctions = collectTopLevelFunctionDeclarations(importedFile);
    exportedFunctions.forEach((value, key) => {
      importedFunctions.set(key, value);
    });

    if (importClause.name) {
      const defaultExport = exportedFunctions.get("default");
      if (defaultExport) {
        importedFunctions.set(importClause.name.text, defaultExport);
      }
    }

    const namedBindings = importClause.namedBindings;
    if (namedBindings && ts.isNamedImports(namedBindings)) {
      for (const element of namedBindings.elements) {
        const importedName = (element.propertyName ?? element.name).text;
        const localName = element.name.text;
        const resolved = exportedFunctions.get(importedName);
        if (resolved) {
          importedFunctions.set(localName, resolved);
        }
      }
    }
  }

  return importedFunctions;
}

async function collectFunctionContext(
  sourceFile: ts.SourceFile,
  declaration: ts.FunctionLikeDeclarationBase,
): Promise<Map<string, ts.FunctionLikeDeclarationBase>> {
  const functions = collectTopLevelFunctionDeclarations(sourceFile);
  const importedFunctions = await collectImportedFunctionDeclarations(sourceFile);
  importedFunctions.forEach((value, key) => functions.set(key, value));

  if (declaration.body && ts.isBlock(declaration.body)) {
    for (const statement of declaration.body.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name) {
        functions.set(statement.name.text, statement);
        continue;
      }

      if (!ts.isVariableStatement(statement)) continue;
      for (const declarationItem of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declarationItem.name) || !declarationItem.initializer) continue;
        if (ts.isArrowFunction(declarationItem.initializer) || ts.isFunctionExpression(declarationItem.initializer)) {
          functions.set(declarationItem.name.text, declarationItem.initializer);
        }
      }
    }
  }

  return functions;
}

function augmentBindingContextFromBody(
  declaration: ts.FunctionLikeDeclarationBase,
  context: ExtractContext,
): void {
  if (!declaration.body || !ts.isBlock(declaration.body)) {
    return;
  }

  for (const statement of declaration.body.statements) {
    if (ts.isReturnStatement(statement)) {
      return;
    }

    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declarationItem of statement.declarationList.declarations) {
      if (!declarationItem.initializer) {
        continue;
      }

      const evaluated = evaluateExpression(declarationItem.initializer, context);
      bindParameterValue(declarationItem.name, evaluated, context.bindingContext);
    }
  }
}

function findReturnedExpression(
  declaration: ts.FunctionLikeDeclarationBase,
): ts.Expression | undefined {
  if (ts.isArrowFunction(declaration) && declaration.body && !ts.isBlock(declaration.body)) {
    return declaration.body;
  }

  if (!declaration.body || !ts.isBlock(declaration.body)) {
    return undefined;
  }

  const returns: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (node !== declaration && ts.isFunctionLike(node)) {
      return;
    }
    if (ts.isReturnStatement(node) && node.expression) {
      returns.push(node.expression);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration.body);

  if (returns.length === 0) {
    return undefined;
  }

  const scoreExpression = (expr: ts.Expression): number => {
    if (ts.isParenthesizedExpression(expr)) return scoreExpression(expr.expression);
    if (ts.isJsxElement(expr) || ts.isJsxSelfClosingElement(expr) || ts.isJsxFragment(expr)) return 3;
    if (ts.isConditionalExpression(expr)) {
      const hasJsx =
        scoreExpression(expr.whenTrue) >= 3 || scoreExpression(expr.whenFalse) >= 3;
      return hasJsx ? 2 : 1;
    }
    if (expr.kind === ts.SyntaxKind.NullKeyword || expr.kind === ts.SyntaxKind.UndefinedKeyword) {
      return 0;
    }
    return 1;
  };

  let best = returns[0];
  let bestScore = scoreExpression(best);
  let bestIndex = 0;
  returns.forEach((expr, index) => {
    const score = scoreExpression(expr);
    if (score > bestScore || (score === bestScore && index > bestIndex)) {
      best = expr;
      bestScore = score;
      bestIndex = index;
    }
  });

  return best;
}

/* ── CSS Module import detection ── */

function detectCssModuleImports(sourceFile: ts.SourceFile): Set<string> {
  const identifiers = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const moduleSpecifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(moduleSpecifier)) continue;
    const specifier = moduleSpecifier.text;
    if (!specifier.match(/\.module\.(css|scss|less|sass)$/)) continue;

    const importClause = statement.importClause;
    if (!importClause) continue;

    // Default import: import styles from './X.module.css'
    if (importClause.name && ts.isIdentifier(importClause.name)) {
      identifiers.add(importClause.name.text);
    }

    // Namespace import: import * as styles from './X.module.css'
    if (importClause.namedBindings && ts.isNamespaceImport(importClause.namedBindings)) {
      identifiers.add(importClause.namedBindings.name.text);
    }
  }
  return identifiers;
}

/* ── Import detection ── */

function detectKnownImports(sourceFile: ts.SourceFile): Set<string> {
  const known = new Set<string>();
  // React built-ins
  known.add("useState");
  known.add("useEffect");
  known.add("useRef");
  known.add("useMemo");
  known.add("useCallback");
  known.add("useContext");
  known.add("useReducer");
  known.add("memo");
  known.add("forwardRef");
  known.add("createElement");
  // Common utility functions
  known.add("clsx");
  known.add("classnames");
  known.add("cn");
  known.add("cx");
  // Format helpers
  for (const fh of FORMAT_HELPERS) known.add(fh);

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name && ts.isIdentifier(clause.name)) {
      known.add(clause.name.text);
    }
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        known.add(element.name.text);
      }
    }
    if (bindings && ts.isNamespaceImport(bindings)) {
      known.add(bindings.name.text);
    }
  }
  return known;
}

/* ── Root node extraction ── */

function buildFallbackNode(context: ExtractContext, description: string): UIFrameNode {
  return {
    id: nextNodeId(context, "root"),
    type: "frame",
    name: `${context.componentId}-${context.scenarioName}`,
    label: context.componentId,
    renderKind: "frame",
    layout: "vertical",
    gap: 8,
    padding: toPadding(16),
    fills: [{ type: "solid", color: "#FFFFFF" }],
    children: [
      createTextNode(context, context.componentId, "component-id", { fontWeight: 700 }),
      createTextNode(context, description, "scenario-description", { color: "var(--text-secondary)" }),
    ],
    source: {
      component: context.componentId,
      elementHint: "fallback-root",
    },
  };
}

function extractRootNode(
  expression: ts.Expression | undefined,
  context: ExtractContext,
  description: string,
): UIFrameNode {
  if (!expression) {
    return buildFallbackNode(context, description);
  }

  if (ts.isParenthesizedExpression(expression)) {
    return extractRootNode(expression.expression, context, description);
  }

  if (ts.isJsxElement(expression)) {
    const root = convertJsxElement(
      expression.openingElement.tagName.getText(),
      expression.children,
      expression.openingElement.attributes,
      context,
    );
    return root.type === "frame" ? root : buildFallbackNode(context, description);
  }

  if (ts.isJsxSelfClosingElement(expression)) {
    const root = convertSelfClosingElement(expression.tagName.getText(), expression.attributes, context);
    return root.type === "frame" ? root : buildFallbackNode(context, description);
  }

  if (ts.isJsxFragment(expression)) {
    const children = expression.children.flatMap((child) => convertJsxChild(child, context));
    return {
      id: nextNodeId(context, "root"),
      type: "frame",
      renderKind: "frame",
      name: `${context.componentId}-${context.scenarioName}`,
      layout: "vertical",
      padding: toPadding(16),
      fills: [{ type: "solid", color: "#FFFFFF" }],
      children,
      source: {
        component: context.componentId,
        elementHint: "fragment-root",
      },
    };
  }

  const value = evaluateExpression(expression, context);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return {
      id: nextNodeId(context, "root"),
      type: "frame",
      renderKind: "frame",
      name: `${context.componentId}-${context.scenarioName}`,
      layout: "vertical",
      padding: toPadding(16),
      fills: [{ type: "solid", color: "#FFFFFF" }],
      children: [createTextNode(context, String(value), "root-text")],
      source: {
        component: context.componentId,
        elementHint: "root-wrapper",
      },
    };
  }

  return buildFallbackNode(context, description);
}

function normalizeFrameLayout(node: UISchemaNode): UISchemaNode {
  if (node.type !== "frame") {
    return node;
  }

  const css = node.styleHints?.css ?? {};
  const normalizedChildren = node.children.map((child) => normalizeFrameLayout(child));

  let layout = node.layout;
  if (css.display === "flex") {
    layout = css.flexDirection === "column" ? "vertical" : "horizontal";
  } else if (css.position === "absolute") {
    layout = "absolute";
  }

  return {
    ...node,
    layout,
    children: normalizedChildren,
  };
}

/* ── Icon resolution post-pass ── */

/**
 * Walk the schema tree and resolve icon SVGs for nodes with renderKind "icon".
 * Sets `svgContent` on the node when a resolution is found.
 */
async function resolveIconsInTree(
  node: UISchemaNode,
  context: ExtractContext,
): Promise<void> {
  if (node.renderKind === "icon" && !node.svgContent) {
    const tagName = node.source?.elementHint ?? node.name;
    if (tagName) {
      // Check cache first
      if (!context.iconCache.has(tagName)) {
        const props: Record<string, unknown> = {};
        // Extract name prop from the label if it differs from tagName
        if (node.label && node.label !== tagName && node.label !== "Icon") {
          props.name = node.label;
        }
        try {
          const result = await resolveIconSvg(tagName, props, context.importMap, context.componentDir);
          context.iconCache.set(tagName, result);
        } catch {
          context.iconCache.set(tagName, null);
        }
      }
      const cached = context.iconCache.get(tagName);
      if (cached) {
        node.svgContent = cached.svgContent;
      }
    }
  }

  // Recurse into children
  if ("children" in node && Array.isArray((node as UIFrameNode).children)) {
    for (const child of (node as UIFrameNode).children) {
      await resolveIconsInTree(child, context);
    }
  }
}

/* ── Public API ── */

/**
 * Generate a rich UISchemaDocument from a sidecar file and scenario name.
 * This is the design-tool-ready extraction that includes component
 * classification, utility class parsing, and style hints.
 */
export async function generateRenderSchemaFromSidecar(
  input: RichExtractInput,
): Promise<UISchemaDocument> {
  const sidecar = JSON.parse(
    await readFile(input.sidecarPath, "utf8"),
  ) as ScenarioFileRecord;
  const scenario = sidecar.scenarios.find((candidate) => candidate.scenarioName === input.scenarioName);

  if (!scenario) {
    throw new Error(`Scenario "${input.scenarioName}" was not found in ${path.basename(input.sidecarPath)}.`);
  }

  const componentPath = input.componentPathOverride
    ? path.resolve(input.componentPathOverride)
    : path.resolve(input.workspaceRoot, sidecar.filePath);
  const sourceText = input.sourceText ?? await readFile(componentPath, "utf8");
  const sourceFile = input.sourceAst ?? ts.createSourceFile(
    componentPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    componentPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const declaration = findFunctionDeclaration(sourceFile, sidecar.componentId);
  if (!declaration) {
    throw new Error(`Component "${sidecar.componentId}" was not found in ${componentPath}.`);
  }

  const propsContext: Record<string, unknown> = {
    ...scenario.mockData,
    ...scenario.conditions,
    ...scenario.props,
  };
  const inferredProps = new Set<string>();
  if (input.inferPropValue) {
    for (const [propName, field] of Object.entries(sidecar.propSchema ?? {})) {
      if (propName in propsContext) {
        continue;
      }
      const inferredValue = input.inferPropValue(sourceText, propName, field);
      if (inferredValue !== undefined) {
        propsContext[propName] = inferredValue;
        inferredProps.add(propName);
      }
    }
  }

  const cssModuleIdentifiers = detectCssModuleImports(sourceFile);
  const knownImports = detectKnownImports(sourceFile);
  const importMap = collectImportMap(sourceFile);
  const componentDir = path.dirname(componentPath);

  const context: ExtractContext = {
    componentId: sidecar.componentId,
    scenarioName: scenario.scenarioName,
    propsContext,
    bindingContext: buildBindingContext(declaration, propsContext),
    functionContext: await collectFunctionContext(sourceFile, declaration),
    warnings: [],
    extractionWarnings: [],
    nodeCounter: 0,
    cssModuleIdentifiers,
    knownImports,
    componentDir,
    importMap,
    iconCache: new Map(),
    inferredProps,
  };
  augmentBindingContextFromBody(declaration, context);

  const root = normalizeFrameLayout(
    extractRootNode(findReturnedExpression(declaration), context, scenario.description),
  ) as UIFrameNode;

  // Post-process: resolve icon SVGs asynchronously
  await resolveIconsInTree(root, context);

  return {
    version: "0.1",
    componentId: sidecar.componentId,
    sourceFile: componentPath,
    scenarioName: scenario.scenarioName,
    root,
    meta: {
      figmaComponentId: sidecar.figmaComponentId,
      extractedAt: new Date().toISOString(),
      schemaSource: "extracted",
      propSchemaHash: sidecar.propSchemaHash,
      inferredProps: inferredProps.size > 0 ? [...inferredProps] : undefined,
      warnings: context.warnings.length > 0 ? context.warnings : undefined,
    },
  };
}

/* ── CLI-compatible extraction wrapper ── */

export interface ExtractScenarioInput {
  componentPath: string;
  sidecarPath: string;
  scenarioName: string;
  wrapperPath?: string;
}

export interface ExtractScenarioOutput {
  document: UISchemaDocument;
  warnings: string[];
}

/**
 * CLI-compatible extraction entry point that delegates to the canonical
 * rich extraction engine.
 */
export async function extractScenarioToSchema(
  input: ExtractScenarioInput,
): Promise<ExtractScenarioOutput> {
  const workspaceRoot = path.dirname(input.componentPath);

  const document = await generateRenderSchemaFromSidecar({
    workspaceRoot,
    sidecarPath: input.sidecarPath,
    scenarioName: input.scenarioName,
    componentPathOverride: input.componentPath,
  });

  return {
    document,
    warnings: document.meta?.warnings ?? [],
  };
}

export async function writeExtractedSchema(
  document: UISchemaDocument,
  outputPath?: string,
): Promise<string> {
  const { writeFile, mkdir } = await import("node:fs/promises");
  const targetPath =
    outputPath ??
    path.join(
      process.cwd(),
      ".scenario",
      "render-schema",
      `${document.componentId}.${document.scenarioName}.render-schema.json`,
    );

  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  return targetPath;
}
