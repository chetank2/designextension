import { access, rm } from "node:fs/promises";
import path from "node:path";
import type {
  RuntimeCaptureArtifact,
  RuntimeCaptureErrorArtifact,
  RuntimeCaptureNode,
} from "./types.js";
import type {
  UIFill,
  UIFrameNode,
  UIMargin,
  UIPadding,
  UIStroke,
  UISchemaDocument,
  UISchemaNode,
  UITextNode,
  UIImageNode,
} from "ui-schema";
import {
  loadJsonFile,
  writeRuntimeCaptureArtifact,
  writeRuntimeCaptureErrorArtifact,
} from "./scanner.js";

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_");
}

function runtimeCaptureFileName(componentId: string, scenarioName: string): string {
  return `${safeId(componentId)}.${safeId(scenarioName)}.runtime-capture.json`;
}

function runtimeCaptureErrorFileName(componentId: string, scenarioName: string): string {
  return `${safeId(componentId)}.${safeId(scenarioName)}.runtime-capture.error.json`;
}

export async function saveRuntimeCaptureArtifact(
  workspaceRoot: string,
  artifact: RuntimeCaptureArtifact,
): Promise<string> {
  const outputPath = await writeRuntimeCaptureArtifact(
    workspaceRoot,
    runtimeCaptureFileName(artifact.componentId, artifact.scenarioName),
    artifact,
  );
  await clearRuntimeCaptureErrorArtifact(workspaceRoot, artifact.componentId, artifact.scenarioName);
  return outputPath;
}

export async function loadRuntimeCaptureArtifact(
  workspaceRoot: string,
  componentId: string,
  scenarioName: string,
): Promise<RuntimeCaptureArtifact | undefined> {
  const filePath = path.join(
    workspaceRoot,
    ".scenario",
    "runtime-capture",
    runtimeCaptureFileName(componentId, scenarioName),
  );
  try {
    await access(filePath);
    return await loadJsonFile<RuntimeCaptureArtifact>(filePath);
  } catch {
    return undefined;
  }
}

export async function saveRuntimeCaptureErrorArtifact(
  workspaceRoot: string,
  artifact: RuntimeCaptureErrorArtifact,
): Promise<string> {
  return writeRuntimeCaptureErrorArtifact(
    workspaceRoot,
    runtimeCaptureErrorFileName(artifact.componentId, artifact.scenarioName),
    artifact,
  );
}

export async function loadRuntimeCaptureErrorArtifact(
  workspaceRoot: string,
  componentId: string,
  scenarioName: string,
): Promise<RuntimeCaptureErrorArtifact | undefined> {
  const filePath = path.join(
    workspaceRoot,
    ".scenario",
    "runtime-capture",
    runtimeCaptureErrorFileName(componentId, scenarioName),
  );
  try {
    await access(filePath);
    return await loadJsonFile<RuntimeCaptureErrorArtifact>(filePath);
  } catch {
    return undefined;
  }
}

export async function clearRuntimeCaptureErrorArtifact(
  workspaceRoot: string,
  componentId: string,
  scenarioName: string,
): Promise<void> {
  const filePath = path.join(
    workspaceRoot,
    ".scenario",
    "runtime-capture",
    runtimeCaptureErrorFileName(componentId, scenarioName),
  );
  try {
    await rm(filePath, { force: true });
  } catch {
    // ignore
  }
}

function parseNum(value?: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isTransparent(value?: string): boolean {
  if (!value) return true;
  return value === "transparent" || value === "rgba(0, 0, 0, 0)" || value === "rgba(0,0,0,0)";
}

function paddingFromStyles(styles: RuntimeCaptureNode["styles"]): UIPadding | undefined {
  const top = styles.paddingTop;
  const right = styles.paddingRight;
  const bottom = styles.paddingBottom;
  const left = styles.paddingLeft;
  if (!top && !right && !bottom && !left) return undefined;
  return {
    top: top || "0px",
    right: right || "0px",
    bottom: bottom || "0px",
    left: left || "0px",
  };
}

function marginFromStyles(styles: RuntimeCaptureNode["styles"]): UIMargin | undefined {
  const top = styles.marginTop;
  const right = styles.marginRight;
  const bottom = styles.marginBottom;
  const left = styles.marginLeft;
  if (!top && !right && !bottom && !left) return undefined;
  return {
    top: top || "0px",
    right: right || "0px",
    bottom: bottom || "0px",
    left: left || "0px",
  };
}

function fillsFromStyles(styles: RuntimeCaptureNode["styles"]): UIFill[] | undefined {
  if (!styles.backgroundColor || isTransparent(styles.backgroundColor)) return undefined;
  return [{ type: "solid", color: styles.backgroundColor }];
}

function strokesFromStyles(styles: RuntimeCaptureNode["styles"]): UIStroke[] | undefined {
  const border = styles.border || styles.borderTop || styles.borderBottom || styles.borderLeft || styles.borderRight;
  if (!border || border === "0px none rgb(0, 0, 0)" || border === "0px none") return undefined;
  return [{ color: border, width: 1 }];
}

function detectRenderKind(node: RuntimeCaptureNode): UIFrameNode["renderKind"] {
  const kind = node.semantic?.kind;
  if (kind === "badge") return "button";
  if (kind === "alert") return "card";
  if (kind === "input" || kind === "textarea" || kind === "select") return "input";
  if (kind === "tab" || kind === "button") return "button";
  if (kind === "icon") return "icon";

  const tag = node.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return "input";
  if (tag === "button") return "button";
  if (tag === "img" || tag === "svg") return "image";
  return "frame";
}

function detectSemanticKind(node: RuntimeCaptureNode): string | undefined {
  return node.semantic?.kind || node.semantic?.tableRole || undefined;
}

function getLayout(node: RuntimeCaptureNode): UIFrameNode["layout"] {
  const display = node.styles.display;
  if (display === "grid") {
    return node.children.length > 1 ? "vertical" : "horizontal";
  }
  if (display === "flex") {
    if (node.styles.flexWrap === "wrap") return "horizontal";
    return node.styles.flexDirection === "row" ? "horizontal" : "vertical";
  }
  if (node.children.length > 1) return "vertical";
  return "vertical";
}

function buildTextNode(
  node: RuntimeCaptureNode,
  id: string,
  text: string,
): UITextNode {
  return {
    id,
    type: "text",
    text,
    name: node.componentName || node.tagName.toLowerCase(),
    label: text,
    renderKind: "typography",
    width: Math.max(0, Math.round(node.rect.width)),
    fontSize: node.styles.fontSize,
    fontWeight: node.styles.fontWeight,
    lineHeight: node.styles.lineHeight,
    letterSpacing: node.styles.letterSpacing,
    fontFamily: node.styles.fontFamily,
    color: node.styles.color,
    textDecoration: node.styles.textDecoration,
    textTransform: node.styles.textTransform,
    fontStyle: node.styles.fontStyle,
    margin: marginFromStyles(node.styles),
    x: Math.round(node.rect.x),
    y: Math.round(node.rect.y),
    textAlign: (node.styles.textAlign as "left" | "center" | "right") || "left",
    source: {
      schemaSource: "runtime",
      runtimeTag: node.tagName,
      runtimeRole: node.role,
      textSource: "runtime",
    },
    styleHints: {
      css: Object.fromEntries(
        Object.entries(node.styles)
          .filter(([, v]) => v != null && v !== "" && v !== "none" && v !== "normal" && v !== "static" && v !== "visible"),
      ),
      componentName: node.componentName,
      runtimeTextContent: text,
      runtimeClassName: node.className,
      runtimeDisabled: node.disabled,
      runtimeSelected: node.selected,
      runtimeExpanded: node.expanded,
      runtimeSemanticKind: detectSemanticKind(node),
    },
  };
}

function mapChildren(node: RuntimeCaptureNode, baseId: string): UISchemaNode[] {
  const mapped: UISchemaNode[] = [];
  const directText = (node.text || "").trim();
  const hasElementChildren = node.children.length > 0;

  if (directText && !hasElementChildren) {
    mapped.push(buildTextNode(node, `${baseId}-text`, directText));
  }

  node.children.forEach((child, index) => {
    const childNode = mapRuntimeNode(child, `${baseId}-${index + 1}`);
    if (childNode) mapped.push(childNode);
  });

  return mapped;
}

function mapInputNode(node: RuntimeCaptureNode, id: string): UIFrameNode {
  const displayText = node.value || node.placeholder || node.text || node.attrs?.["aria-label"] || node.tagName;
  const children: UISchemaNode[] = [
    buildTextNode(node, `${id}-text`, displayText),
  ];
  return {
    id,
    type: "frame",
    name: node.componentName || node.tagName.toLowerCase(),
    label: node.attrs?.["aria-label"] || node.placeholder || node.componentName || node.tagName,
    renderKind: "input",
    layout: "horizontal",
    width: Math.max(0, Math.round(node.rect.width)),
    height: Math.max(0, Math.round(node.rect.height)),
    padding: paddingFromStyles(node.styles),
    margin: marginFromStyles(node.styles),
    fills: fillsFromStyles(node.styles),
    strokes: strokesFromStyles(node.styles),
    radius: node.styles.borderRadius,
    effects: node.styles.boxShadow ? [{ type: "shadow", value: node.styles.boxShadow }] : undefined,
    x: Math.round(node.rect.x),
    y: Math.round(node.rect.y),
    alignItems: "center",
    children,
    source: {
      schemaSource: "runtime",
      runtimeTag: node.tagName,
      runtimeRole: node.role,
      textSource: node.value ? "runtime" : "placeholder",
    },
    styleHints: {
      css: Object.fromEntries(
        Object.entries(node.styles)
          .filter(([, v]) => v != null && v !== "" && v !== "none" && v !== "normal" && v !== "static" && v !== "visible"),
      ),
      componentName: node.componentName || node.tagName,
      runtimeTextContent: displayText,
      runtimeValue: node.value,
      runtimePlaceholder: node.placeholder,
      runtimeInputType: node.attrs?.type,
      runtimeClassName: node.className,
      runtimeDisabled: node.disabled,
      runtimeSelected: node.selected,
      runtimeSemanticKind: detectSemanticKind(node),
    },
  };
}

function mapImageNode(node: RuntimeCaptureNode, id: string): UIImageNode {
  return {
    id,
    type: "image",
    name: node.componentName || node.tagName.toLowerCase(),
    label: node.attrs?.alt || node.attrs?.["aria-label"] || "Image",
    renderKind: "image",
    width: Math.max(0, Math.round(node.rect.width)),
    height: Math.max(0, Math.round(node.rect.height)),
    src: node.attrs?.src,
    alt: node.attrs?.alt,
    radius: node.styles.borderRadius,
    margin: marginFromStyles(node.styles),
    x: Math.round(node.rect.x),
    y: Math.round(node.rect.y),
    source: {
      schemaSource: "runtime",
      runtimeTag: node.tagName,
      runtimeRole: node.role,
    },
    styleHints: {
      componentName: node.componentName || node.tagName,
      runtimeSrc: node.attrs?.src,
      runtimeAlt: node.attrs?.alt,
      runtimeClassName: node.className,
      runtimeSemanticKind: detectSemanticKind(node),
    },
  };
}

/** Check if a node is a non-visual backdrop/overlay that should be stripped */
function isNonVisualNode(node: RuntimeCaptureNode): boolean {
  // Explicitly hidden
  if (node.hidden) return true;
  if (node.attrs?.["aria-hidden"] === "true" && !node.children.length && !node.text) return true;

  // Full-viewport dark overlay / backdrop (common in modals)
  const bg = node.styles.backgroundColor || "";
  const isLargeOverlay = node.rect.width >= 700 && node.rect.height >= 500;
  const isDarkTranslucent = /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\.[3-9]/.test(bg);
  const hasBlur = !!(node.styles.backdropFilter && node.styles.backdropFilter !== "none");
  const hasNoContent = !node.text && !node.value && node.children.length === 0;
  const className = (node.className || "").toLowerCase();
  const isOverlayClass = /overlay|backdrop|mask|scrim/.test(className);

  if (isLargeOverlay && hasNoContent && (isDarkTranslucent || hasBlur || isOverlayClass)) {
    return true;
  }

  // aria-hidden backdrop elements (common in Radix/Headless UI)
  if (node.attrs?.["aria-hidden"] === "true" && isLargeOverlay && hasNoContent) {
    return true;
  }

  return false;
}

/** Unwrap single-child viewport-sized wrappers to get to the actual content */
function unwrapViewportWrappers(node: RuntimeCaptureNode): RuntimeCaptureNode {
  // If this node is a viewport-sized fixed/absolute wrapper with one meaningful child,
  // skip down to the content child
  const isViewportSized = node.rect.width >= 700 && node.rect.height >= 500;
  const isPositioned = node.styles.position === "fixed" || node.styles.position === "absolute";
  const hasTransparentBg = !node.styles.backgroundColor ||
    node.styles.backgroundColor === "rgba(0, 0, 0, 0)" ||
    node.styles.backgroundColor === "transparent";

  if (isViewportSized && isPositioned && hasTransparentBg) {
    // Filter out non-visual children (overlays)
    const visualChildren = node.children.filter((c) => !isNonVisualNode(c));
    if (visualChildren.length === 1) {
      return visualChildren[0];
    }
  }
  return node;
}

function mapRuntimeNode(node: RuntimeCaptureNode, id: string): UISchemaNode | null {
  if (isNonVisualNode(node)) return null;

  // Unwrap viewport-sized wrappers to get actual dialog content
  node = unwrapViewportWrappers(node);

  const tag = node.tagName.toLowerCase();
  const semanticKind = node.semantic?.kind;
  if (tag === "img") {
    return mapImageNode(node, id);
  }
  if (tag === "input" || tag === "textarea" || tag === "select" || semanticKind === "input" || semanticKind === "textarea" || semanticKind === "select") {
    return mapInputNode(node, id);
  }
  const preserveContainerSemantics =
    tag === "button" ||
    tag === "a" ||
    node.role === "tab" ||
    semanticKind === "tab" ||
    semanticKind === "button" ||
    semanticKind === "badge" ||
    semanticKind === "alert";
  if (!node.children.length && node.text && tag !== "div" && tag !== "section" && !preserveContainerSemantics) {
    return buildTextNode(node, id, node.text);
  }

  const children = mapChildren(node, id);
  return {
    id,
    type: "frame",
    name: node.componentName || node.tagName.toLowerCase(),
    label: node.attrs?.["aria-label"] || node.componentName || node.tagName,
    renderKind: detectRenderKind(node),
    layout: getLayout(node),
    width: Math.max(0, Math.round(node.rect.width)),
    height: Math.max(0, Math.round(node.rect.height)),
    gap: node.styles.gap || node.styles.rowGap || node.styles.columnGap,
    padding: paddingFromStyles(node.styles),
    margin: marginFromStyles(node.styles),
    fills: fillsFromStyles(node.styles),
    strokes: strokesFromStyles(node.styles),
    radius: node.styles.borderRadius,
    effects: node.styles.boxShadow ? [{ type: "shadow", value: node.styles.boxShadow }] : undefined,
    x: Math.round(node.rect.x),
    y: Math.round(node.rect.y),
    alignItems: (node.styles.alignItems as "flex-start" | "center" | "flex-end") || undefined,
    justifyContent: (node.styles.justifyContent as "flex-start" | "center" | "flex-end") || undefined,
    children,
    source: {
      schemaSource: "runtime",
      runtimeTag: node.tagName,
      runtimeRole: node.role,
      textSource: node.text ? "runtime" : undefined,
    },
    styleHints: {
      css: Object.fromEntries(
        Object.entries(node.styles)
          .filter(([, v]) => v != null && v !== "" && v !== "none" && v !== "normal" && v !== "static" && v !== "visible"),
      ),
      componentName: node.componentName || node.tagName,
      runtimeTextContent: node.text,
      runtimeValue: node.value,
      runtimePlaceholder: node.placeholder,
      runtimeInputType: node.attrs?.type,
      runtimeHref: node.attrs?.href,
      runtimeSrc: node.attrs?.src,
      runtimeAlt: node.attrs?.alt,
      runtimeClassName: node.className,
      runtimeDisabled: node.disabled,
      runtimeSelected: node.selected,
      runtimeChecked: node.checked,
      runtimeExpanded: node.expanded,
      runtimeSemanticKind: detectSemanticKind(node),
    },
  };
}

export function assessRuntimeCaptureFidelity(
  artifact: RuntimeCaptureArtifact,
): { score: number; warnings: string[]; schemaSource: "runtime" | "hybrid" } {
  let nodeCount = 0;
  let withText = 0;
  let withStyles = 0;
  let placeholderish = 0;

  function walk(node: RuntimeCaptureNode): void {
    nodeCount += 1;
    if (node.text || node.value || node.placeholder) withText += 1;
    if (node.styles.backgroundColor || node.styles.border || node.styles.boxShadow || node.styles.fontSize) {
      withStyles += 1;
    }
    if (
      (node.text && /^(sample|placeholder|todo)$/i.test(node.text.trim())) ||
      (node.componentName && /Card|Button|Input|Badge|Tab/i.test(node.componentName) && !(node.text || node.value))
    ) {
      placeholderish += 1;
    }
    node.children.forEach(walk);
  }

  walk(artifact.root);

  const warnings: string[] = [];
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (withText / Math.max(nodeCount, 1)) * 38 +
        (withStyles / Math.max(nodeCount, 1)) * 42 +
        (artifact.warnings?.length ? 0 : 10) +
        ((nodeCount - placeholderish) / Math.max(nodeCount, 1)) * 10 +
        Math.min(nodeCount, 120) / 12,
      ),
    ),
  );

  if (nodeCount < 8) warnings.push("Runtime capture tree is shallow; layout fidelity may be incomplete.");
  if (withText / Math.max(nodeCount, 1) < 0.15) warnings.push("Runtime capture has limited visible text/value coverage.");
  if (withStyles / Math.max(nodeCount, 1) < 0.2) warnings.push("Runtime capture has limited computed style coverage.");
  if (placeholderish / Math.max(nodeCount, 1) > 0.2) warnings.push("Runtime capture still contains placeholder-like nodes.");
  if (artifact.warnings?.length) warnings.push(...artifact.warnings);

  return {
    score,
    warnings,
    schemaSource: score >= 62 ? "runtime" : "hybrid",
  };
}

/**
 * Compute a reasonable content width from the capture artifact.
 * Prefers the actual content element width over the full viewport width,
 * which prevents modal/portal captures from blowing out the canvas artboard.
 */
function computeContentDimensions(artifact: RuntimeCaptureArtifact): { width: number; height: number } {
  const viewport = {
    width: artifact.viewport?.width || artifact.root.rect.width || 0,
    height: artifact.viewport?.height || artifact.root.rect.height || 0,
  };

  // If the root has a single meaningful child (common for modals/portals),
  // use that child's dimensions instead of the full viewport
  function findContentRoot(node: RuntimeCaptureNode): RuntimeCaptureNode {
    // Skip through single-child wrapper divs
    if (node.children.length === 1 && node.tagName.toLowerCase() === "div") {
      const child = node.children[0];
      if (child.rect.width > 0 && child.rect.width < viewport.width * 0.95) {
        return child;
      }
      return findContentRoot(child);
    }
    return node;
  }

  const contentRoot = findContentRoot(artifact.root);
  const contentWidth = Math.round(contentRoot.rect.width || viewport.width);
  const contentHeight = Math.round(contentRoot.rect.height || viewport.height);

  // Clamp to reasonable canvas bounds (max 800px for matrix view readability)
  return {
    width: Math.min(contentWidth, 800),
    height: Math.min(contentHeight, 1200),
  };
}

export function mapRuntimeCaptureToUISchema(input: {
  componentId: string;
  sourceFile: string;
  scenarioName: string;
  artifact: RuntimeCaptureArtifact;
}): UISchemaDocument {
  const mappedRoot = mapRuntimeNode(input.artifact.root, "runtime-root");
  if (!mappedRoot || mappedRoot.type !== "frame") {
    throw new Error("Runtime capture root could not be converted into a frame schema node.");
  }
  const fidelity = assessRuntimeCaptureFidelity(input.artifact);
  const dimensions = computeContentDimensions(input.artifact);
  return {
    version: "0.1",
    componentId: input.componentId,
    sourceFile: input.sourceFile,
    scenarioName: input.scenarioName,
    width: dimensions.width,
    height: dimensions.height,
    root: mappedRoot,
    meta: {
      extractedAt: input.artifact.generatedAt,
      schemaSource: fidelity.schemaSource,
      fidelityScore: fidelity.score,
      fidelityWarnings: fidelity.warnings,
      warnings: input.artifact.warnings,
    },
  };
}
