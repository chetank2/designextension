import type { UISchemaNode, UISchemaDocument } from "ui-schema";
import type {
  ChangeKind,
  PatchIntentEntry,
  PatchIntentFile,
  WritebackStrategy,
  WritebackTarget,
} from "./types.js";
import { computeDesignOverrides } from "./variant-overrides.js";
import { classifyWritebackSafety } from "./writeback-safety.js";

/* ── Field classification ── */

const TEXT_FIELDS = new Set(["text"]);
const STYLE_FIELDS = new Set([
  "fills",
  "strokes",
  "effects",
  "color",
  "opacity",
  "radius",
]);
const LAYOUT_FIELDS = new Set([
  "layout",
  "gap",
  "padding",
  "margin",
  "alignItems",
  "justifyContent",
  "clipContent",
  "width",
  "height",
  "x",
  "y",
  "rotation",
  "scaleX",
  "scaleY",
]);
const ASSET_FIELDS = new Set(["src", "alt"]);
const TYPOGRAPHY_FIELDS = new Set([
  "fontSize",
  "fontWeight",
  "fontFamily",
  "lineHeight",
  "letterSpacing",
  "textAlign",
]);

function classifyField(field: string): ChangeKind {
  if (TEXT_FIELDS.has(field)) return "text";
  if (ASSET_FIELDS.has(field)) return "asset";
  if (LAYOUT_FIELDS.has(field)) return "layout";
  if (TYPOGRAPHY_FIELDS.has(field)) return "style";
  if (STYLE_FIELDS.has(field)) return "style";
  return "style";
}

/* ── Target resolution ── */

function isTokenValue(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("var(--");
}

function resolveTarget(
  field: string,
  changeKind: ChangeKind,
  nodeType: string,
  _before: unknown,
  after: unknown,
): { target: WritebackTarget; strategy: WritebackStrategy; confidence: "high" | "medium" | "low"; reason: string } {
  // Token references are deterministic when exact
  if (isTokenValue(after)) {
    return {
      target: "token-reference",
      strategy: "deterministic",
      confidence: "high",
      reason: `Value uses a design token reference`,
    };
  }

  // Text changes on text nodes → likely prop-backed
  if (changeKind === "text" && nodeType === "text") {
    return {
      target: "component-props",
      strategy: "llm-recommended",
      confidence: "medium",
      reason: `Text change may map to a component prop, string literal, or i18n key`,
    };
  }

  // Asset changes → likely prop or mock data
  if (changeKind === "asset") {
    return {
      target: "mock-data",
      strategy: "llm-recommended",
      confidence: "medium",
      reason: `Asset URL may come from props, mock data, or API response`,
    };
  }

  // Simple scalar style changes (color, opacity, radius) on non-layout fields
  if (changeKind === "style" && typeof after === "string" && !Array.isArray(after)) {
    return {
      target: "className-style-literal",
      strategy: "llm-recommended",
      confidence: "medium",
      reason: `Style value may map to a className, inline style, or token`,
    };
  }

  // Layout changes → usually need LLM
  if (changeKind === "layout") {
    return {
      target: "component-props",
      strategy: "llm-recommended",
      confidence: "low",
      reason: `Layout change may require structural code changes`,
    };
  }

  // Complex style objects (fills array, effects array)
  if (Array.isArray(after)) {
    return {
      target: "className-style-literal",
      strategy: "manual-review",
      confidence: "low",
      reason: `Complex ${field} stack may require manual review`,
    };
  }

  // Default: sidecar-only is always safe
  return {
    target: "sidecar-scenario",
    strategy: "deterministic",
    confidence: "high",
    reason: `Change persisted in sidecar designOverrides`,
  };
}

/* ── Schema tree helpers ── */

function walkNodes(node: UISchemaNode, visit: (node: UISchemaNode) => void): void {
  visit(node);
  if (node.type === "frame") {
    for (const child of node.children) {
      walkNodes(child, visit);
    }
  }
}

function flattenNodes(doc: UISchemaDocument): Map<string, UISchemaNode> {
  const map = new Map<string, UISchemaNode>();
  walkNodes(doc.root, (n) => map.set(n.id, n));
  return map;
}

/* ── Public API ── */

/**
 * Generate a patch-intent file from the diff between base and edited schemas.
 */
export function generatePatchIntent(
  baseSchema: UISchemaDocument,
  editedSchema: UISchemaDocument,
  sidecarPath: string,
): PatchIntentFile | undefined {
  const overrides = computeDesignOverrides(baseSchema, editedSchema);
  if (!overrides || Object.keys(overrides.nodes).length === 0) {
    return undefined;
  }

  const baseNodes = flattenNodes(baseSchema);
  const changeSet: PatchIntentEntry[] = [];

  for (const [nodeId, patch] of Object.entries(overrides.nodes)) {
    const baseNode = baseNodes.get(nodeId);
    const nodeType = baseNode?.type ?? "unknown";
    const baseRecord = baseNode as unknown as Record<string, unknown> | undefined;

    for (const [field, afterValue] of Object.entries(patch as Record<string, unknown>)) {
      const beforeValue = baseRecord?.[field] ?? null;
      const changeKind = classifyField(field);
      const resolution = resolveTarget(field, changeKind, nodeType, beforeValue, afterValue);

      const patchEntry: PatchIntentEntry = {
        nodeId,
        changeKind,
        field,
        before: beforeValue,
        after: afterValue,
        confidence: resolution.confidence,
        suggestedTarget: resolution.target,
        suggestedStrategy: resolution.strategy,
        reason: resolution.reason,
      };
      const safety = classifyWritebackSafety(patchEntry);
      patchEntry.safetyLabel = safety.label;
      patchEntry.requiresReview = safety.requiresReview;
      changeSet.push(patchEntry);
    }
  }

  if (changeSet.length === 0) {
    return undefined;
  }

  return {
    generatedAt: new Date().toISOString(),
    componentId: editedSchema.componentId,
    scenarioName: editedSchema.scenarioName,
    sourceFile: editedSchema.sourceFile,
    sidecarPath,
    changeSet,
  };
}
