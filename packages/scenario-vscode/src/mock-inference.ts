import type { PropSchemaField } from "scenario-core";
import {
  FALLBACK_COMPANY_A,
  FALLBACK_COMPANY_B,
  FALLBACK_DATE,
  FALLBACK_NAME,
  FALLBACK_VEHICLE,
  fallbackIdForKey,
  fallbackNameForKey,
  makeGenericDateRange,
  makeGenericDistributionRows,
  makeGenericFilters,
  makeGenericIndexedBreakdown,
  makeGenericJourneyItem,
} from "./fallback-data.js";

/* ── Prop inference result types ── */

export type PropConfidence = "exact" | "inferred" | "fallback";
export type PropInferenceSource = "source-analysis" | "name-pattern" | "type-hint" | "default-value";
export type PropCategory = "discriminant" | "enum-like" | "callback" | "node" | "object" | "collection" | "scalar" | "unknown";

export interface PropInferenceResult {
  value: unknown;
  confidence: PropConfidence;
  source: PropInferenceSource;
  reason: string;
}

/* ── Prop classification ── */

const DISCRIMINANT_NAMES = new Set([
  "variant", "size", "status", "mode", "type", "view", "kind", "theme", "color",
]);

const COLLECTION_NAMES = new Set([
  "items", "data", "options", "rows", "columns", "entries", "records", "list", "results",
]);

/** Prop names that are callbacks even without an "on" prefix. */
const CALLBACK_SUFFIXES = ["Callback", "Handler", "Listener", "Action", "Fn"];

/** Prop names that typically hold renderable React content (ReactNode / JSX). */
const NODE_PROP_NAMES = new Set([
  "children", "icon", "label", "title", "header", "footer",
  "prefix", "suffix", "addonBefore", "addonAfter", "extra",
  "overlay", "content", "description", "tooltip", "placeholder",
  "emptyText", "fallback", "loading", "skeleton", "avatar",
  "startAdornment", "endAdornment", "renderItem", "render",
]);

export function classifyProp(propName: string, field?: Pick<PropSchemaField, "type" | "values">): PropCategory {
  // Explicit function type from parser
  if (field?.type === "function") {
    return "callback";
  }

  // Explicit node type from parser
  if (field?.type === "node") {
    return "node";
  }

  // Name-based callback detection: onX, handleX, or callback suffixes
  if (/^on[A-Z]/.test(propName) || /^handle[A-Z]/.test(propName)) {
    return "callback";
  }
  if (CALLBACK_SUFFIXES.some((suffix) => propName.endsWith(suffix))) {
    return "callback";
  }

  const lower = propName.toLowerCase();

  // Name-based node detection for unknown-typed props
  if (field?.type === "unknown" && NODE_PROP_NAMES.has(propName)) {
    return "node";
  }
  // Prop names ending in common renderable suffixes
  if (field?.type === "unknown" && /^(render[A-Z]|slot[A-Z])/.test(propName)) {
    return "node";
  }

  if (DISCRIMINANT_NAMES.has(lower) || /(variant|size|status|mode|type|view|kind|theme|color)$/i.test(propName)) {
    return "discriminant";
  }

  if (field?.type === "enum" && field.values && field.values.length > 0) {
    return "enum-like";
  }

  if (COLLECTION_NAMES.has(lower) || field?.type === "array") {
    return "collection";
  }

  if (field?.type === "object") {
    return "object";
  }

  if (field?.type === "string" || field?.type === "number" || field?.type === "boolean") {
    return "scalar";
  }

  return "unknown";
}

/* ── Scalar defaults ── */

export function defaultScalarForKey(key: string): unknown {
  const lower = key.toLowerCase();
  if (
    lower === "open" ||
    lower === "isopen" ||
    lower === "canpreview" ||
    lower === "visible" ||
    lower === "isvisible" ||
    lower === "show" ||
    lower === "isshown"
  ) {
    return true;
  }
  if (lower.includes("id")) {
    return fallbackIdForKey(key);
  }
  if (lower.includes("name")) {
    return fallbackNameForKey(key);
  }
  if (lower.includes("vehicle")) return FALLBACK_VEHICLE;
  if (lower.includes("delay") || lower.includes("minute") || lower.includes("count")) return 180;
  if (lower.includes("date")) return FALLBACK_DATE;
  if (lower.includes("time")) return "09:00";
  if (lower.includes("status")) return "delayed";
  if (lower === "variant") return "default";
  if (lower.includes("activetab") || lower === "tab") return "summary";
  if (lower.includes("mode")) return "overview";
  if (lower.includes("view")) return "overview";
  if (lower.includes("type")) return "default";
  if (lower.includes("size")) return "md";
  if (lower.includes("transporter")) return FALLBACK_COMPANY_A;
  if (lower.includes("consignee")) return FALLBACK_COMPANY_B;
  if (lower.startsWith("is") || lower.startsWith("has") || lower.startsWith("show")) return false;
  return `${key}`;
}

export function assignNestedValue(target: Record<string, unknown>, parts: string[], value: unknown): void {
  let cursor: Record<string, unknown> = target;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    const isLast = index === parts.length - 1;
    if (isLast) {
      cursor[part] = value;
      return;
    }
    const next = cursor[part];
    if (!next || typeof next !== "object" || Array.isArray(next)) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
}

/* ── Source-based scalar inference ── */

function inferScalarMockFromSource(sourceText: string, propName: string): unknown {
  const literalUnion = inferLiteralUnionFromSource(sourceText, propName);
  if (literalUnion !== undefined) {
    return literalUnion;
  }

  const equalityPattern = new RegExp(`\\b${propName}\\s*(?:===|==|!==|!=)\\s*['"]([^'"]+)['"]`, "g");
  const matches = Array.from(sourceText.matchAll(equalityPattern))
    .map((match) => match[1])
    .filter((value): value is string => Boolean(value));

  if (matches.length > 0) {
    return matches.includes("all") ? "all" : matches[0];
  }

  // Check switch/case patterns: case "value": ... where propName appears in a switch
  const switchValues = inferSwitchCaseValues(sourceText, propName);
  if (switchValues.length > 0) {
    return switchValues[0];
  }

  const lower = propName.toLowerCase();
  if (lower.includes("alert")) return "all";
  if (lower.includes("dimension")) return "transporter";
  if (lower.includes("mode")) return "overview";
  if (lower.includes("activetab") || lower === "tab") return "summary";
  if (lower === "variant") return "default";
  if (lower.includes("size")) return "md";
  if (lower.includes("view")) return "overview";
  if (lower.includes("type")) return "default";
  return undefined;
}

function inferLiteralUnionFromSource(sourceText: string, propName: string): string | undefined {
  // Pattern 1: direct type annotation for this prop: `propName: 'a' | 'b'`
  const directPattern = new RegExp(`\\b${propName}\\s*:\\s*([^\\n;=]+)`, "m");
  const direct = sourceText.match(directPattern);

  if (direct?.[1]) {
    // Check for inline string literals: `propName: 'a' | 'b'`
    const inlineValues = Array.from(direct[1].matchAll(/['"]([^'"]+)['"]/g))
      .map((match) => match[1])
      .filter(Boolean);
    if (inlineValues.length > 0) {
      const preferred = ["default", "all", "summary", "overview", "details", "primary"];
      const match = preferred.find((value) => inlineValues.includes(value));
      return match || inlineValues[0];
    }

    // If the annotation references a type alias (e.g. `role: Role`),
    // resolve only that specific type alias
    const typeRef = direct[1].trim().replace(/\s*[|}\]);,].*/, "").trim();
    if (/^[A-Z][A-Za-z0-9_]*$/.test(typeRef)) {
      const aliasPattern = new RegExp(
        `type\\s+${typeRef}\\s*=\\s*([^\\n;]+)`,
        "m",
      );
      const aliasMatch = sourceText.match(aliasPattern);
      if (aliasMatch?.[1]) {
        const aliasValues = Array.from(aliasMatch[1].matchAll(/['"]([^'"]+)['"]/g))
          .map((match) => match[1])
          .filter(Boolean);
        if (aliasValues.length > 0) {
          const preferred = ["default", "all", "summary", "overview", "details", "primary"];
          const match = preferred.find((value) => aliasValues.includes(value));
          return match || aliasValues[0];
        }
      }
    }
  }

  return undefined;
}

/** Extract string values from switch(propName) { case "value": ... } patterns */
export function inferSwitchCaseValues(sourceText: string, propName: string): string[] {
  const switchPattern = new RegExp(
    `switch\\s*\\(\\s*${propName}\\s*\\)\\s*\\{([^}]+)\\}`,
    "s",
  );
  const switchMatch = sourceText.match(switchPattern);
  if (!switchMatch?.[1]) return [];

  const caseValues = Array.from(switchMatch[1].matchAll(/case\s+['"]([^'"]+)['"]/g))
    .map((match) => match[1])
    .filter((value): value is string => Boolean(value));

  return caseValues;
}

/** Extract enum-like string values compared against a prop in source */
export function inferEnumValuesFromSource(sourceText: string, propName: string): string[] {
  const values = new Set<string>();

  // Equality comparisons
  const eqPattern = new RegExp(`\\b${propName}\\s*(?:===|==)\\s*['"]([^'"]+)['"]`, "g");
  for (const match of sourceText.matchAll(eqPattern)) {
    if (match[1]) values.add(match[1]);
  }

  // Switch cases
  for (const val of inferSwitchCaseValues(sourceText, propName)) {
    values.add(val);
  }

  // Literal union from type annotation
  const unionPattern = new RegExp(`\\b${propName}\\s*:\\s*([^\\n;=]+)`, "m");
  const unionMatch = sourceText.match(unionPattern);
  if (unionMatch?.[1]) {
    for (const litMatch of unionMatch[1].matchAll(/['"]([^'"]+)['"]/g)) {
      if (litMatch[1]) values.add(litMatch[1]);
    }
  }

  return Array.from(values);
}

/* ── Source-based object shape inference ── */

export function inferCollectionFields(sourceText: string, propName: string): Set<string> {
  const fields = new Set<string>();
  const pattern = new RegExp(
    `\\b${propName}\\.([A-Za-z0-9_]+)\\.(map|filter|find|some|every|reduce|flatMap|forEach|slice|join|includes)\\(`,
    "g",
  );

  for (const match of sourceText.matchAll(pattern)) {
    if (match[1]) {
      fields.add(match[1]);
    }
  }

  return fields;
}

export function inferIndexedFields(sourceText: string, propName: string): Set<string> {
  const fields = new Set<string>();
  const pattern = new RegExp(`\\b${propName}\\.([A-Za-z0-9_]+)\\[`, "g");

  for (const match of sourceText.matchAll(pattern)) {
    if (match[1]) {
      fields.add(match[1]);
    }
  }

  return fields;
}

/** Infer object shape from destructuring patterns like `const { x, y, z } = props.config` */
export function inferDestructuredShape(sourceText: string, propName: string): Record<string, unknown> | undefined {
  // Match: const { a, b, c } = propName  OR  const { a, b, c } = props.propName
  // NOTE: only use prop-specific patterns — generic arrow fn destructuring is too
  // broad and matches unrelated destructuring (e.g. component props).
  const destructurePatterns = [
    new RegExp(`(?:const|let|var)\\s+\\{\\s*([^}]+)\\}\\s*=\\s*(?:props\\.)?${propName}\\b`, "g"),
  ];

  const fields = new Set<string>();

  for (const pattern of destructurePatterns) {
    for (const match of sourceText.matchAll(pattern)) {
      if (match[1]) {
        const parts = match[1].split(",").map((part) => {
          const trimmed = part.trim();
          // Handle renaming: `original: renamed`
          const colonIndex = trimmed.indexOf(":");
          if (colonIndex > 0) {
            return trimmed.slice(0, colonIndex).trim();
          }
          // Handle default values: `name = "default"`
          const eqIndex = trimmed.indexOf("=");
          if (eqIndex > 0) {
            return trimmed.slice(0, eqIndex).trim();
          }
          return trimmed;
        }).filter((part) => part && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(part));

        for (const field of parts) {
          fields.add(field);
        }
      }
    }
  }

  if (fields.size === 0) return undefined;

  const result: Record<string, unknown> = {};
  for (const field of fields) {
    result[field] = defaultScalarForKey(field);
  }
  return result;
}

/** Infer object shape from property access patterns like `props.config.region` */
export function inferPropertyAccessShape(sourceText: string, propName: string): Record<string, unknown> | undefined {
  const directAccess = new RegExp(`\\b${propName}\\.([A-Za-z0-9_]+)(?:\\.([A-Za-z0-9_]+))?`, "g");
  const result: Record<string, unknown> = {};
  let found = false;
  const collectionMethods = new Set([
    "map", "filter", "find", "some", "every", "reduce",
    "flatMap", "forEach", "slice", "join", "includes",
  ]);

  for (const match of sourceText.matchAll(directAccess)) {
    const first = match[1];
    const second = match[2];
    if (!first || collectionMethods.has(first)) continue;
    found = true;
    if (second && !collectionMethods.has(second)) {
      assignNestedValue(result, [first, second], defaultScalarForKey(second));
    } else if (!(first in result)) {
      result[first] = defaultScalarForKey(first);
    }
  }

  return found ? result : undefined;
}

/** Infer object shape from type annotations like `config: { region: string; startDate: Date }` */
export function inferTypeAnnotationShape(sourceText: string, propName: string): Record<string, unknown> | undefined {
  const typePattern = new RegExp(
    `\\b${propName}\\s*:\\s*\\{\\s*([^}]+)\\}`,
    "m",
  );
  const match = sourceText.match(typePattern);
  if (!match?.[1]) return undefined;

  const result: Record<string, unknown> = {};
  const fieldEntries = match[1].split(";").map((entry) => entry.trim()).filter(Boolean);

  for (const entry of fieldEntries) {
    const fieldMatch = entry.match(/^(\w+)\s*[?]?\s*:\s*(.+)$/);
    if (!fieldMatch?.[1] || !fieldMatch[2]) continue;

    const fieldName = fieldMatch[1];
    const fieldType = fieldMatch[2].trim();

    if (fieldType === "string") {
      result[fieldName] = defaultScalarForKey(fieldName);
    } else if (fieldType === "number") {
      const lower = fieldName.toLowerCase();
      result[fieldName] = (lower.includes("count") || lower.includes("delay") || lower.includes("minute")) ? 180 : 0;
    } else if (fieldType === "boolean") {
      result[fieldName] = false;
    } else if (fieldType === "Date") {
      result[fieldName] = "2026-03-12";
    } else if (fieldType.includes("[]")) {
      result[fieldName] = [];
    } else {
      result[fieldName] = defaultScalarForKey(fieldName);
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function inferObjectMockFromSource(sourceText: string, propName: string): Record<string, unknown> | undefined {
  const directAccess = new RegExp(`\\b${propName}\\.([A-Za-z0-9_]+)(?:\\.([A-Za-z0-9_]+))?`, "g");
  const result: Record<string, unknown> = {};
  let found = false;
  const collectionMethods = new Set([
    "map",
    "filter",
    "find",
    "some",
    "every",
    "reduce",
    "flatMap",
    "forEach",
    "slice",
    "join",
    "includes",
  ]);
  const collectionFields = inferCollectionFields(sourceText, propName);
  const indexedFields = inferIndexedFields(sourceText, propName);

  for (const match of sourceText.matchAll(directAccess)) {
    const first = match[1];
    const second = match[2];
    if (!first || collectionMethods.has(first)) {
      continue;
    }
    found = true;
    if (second && !collectionMethods.has(second)) {
      assignNestedValue(result, [first, second], defaultScalarForKey(second));
    } else if (collectionFields.has(first)) {
      if (first.toLowerCase().includes("distribution")) {
        result[first] = makeGenericDistributionRows();
      } else if (first.toLowerCase().includes("journey")) {
        result[first] = makeGenericJourneyItem();
      } else if (first.toLowerCase().includes("alert")) {
        result[first] = ["critical", "delay"];
      } else {
        // Infer collection item shape from .map() callback usage
        const itemShape = inferCollectionItemShape(sourceText, propName, first);
        result[first] = itemShape ? [itemShape] : [];
      }
    } else if (indexedFields.has(first)) {
      result[first] = makeGenericIndexedBreakdown();
    } else if (!(first in result)) {
      result[first] = defaultScalarForKey(first);
    }
  }

  // Merge with destructuring-based inference
  const destructured = inferDestructuredShape(sourceText, propName);
  if (destructured) {
    for (const [key, value] of Object.entries(destructured)) {
      if (!(key in result)) {
        result[key] = value;
        found = true;
      }
    }
  }

  // Merge with type-annotation-based inference
  const typeShape = inferTypeAnnotationShape(sourceText, propName);
  if (typeShape) {
    for (const [key, value] of Object.entries(typeShape)) {
      if (!(key in result)) {
        result[key] = value;
        found = true;
      }
    }
  }

  if (!found) {
    const lower = propName.toLowerCase();
    if (lower.includes("globalfilters") || lower === "filters" || lower.endsWith("filters")) {
      return makeGenericFilters();
    }
    if (lower.includes("daterange")) {
      return makeGenericDateRange();
    }
  }

  return found ? result : undefined;
}

/** Infer the shape of items in a collection from .map() callback usage like items.map(item => item.name) */
export function inferCollectionItemShape(
  sourceText: string,
  parentPropName: string,
  collectionField: string,
): Record<string, unknown> | undefined {
  // Match: propName.collectionField.map((item) => ... item.fieldA ... item.fieldB ...)
  // or: propName.collectionField.map(item => ... item.fieldA ...)
  const mapPattern = new RegExp(
    `\\b${parentPropName}\\.${collectionField}\\.(?:map|filter|find|forEach|some|every)\\(\\s*(?:\\(\\s*)?([a-zA-Z_$][a-zA-Z0-9_$]*)`,
    "g",
  );

  const itemNames = new Set<string>();
  for (const match of sourceText.matchAll(mapPattern)) {
    if (match[1]) itemNames.add(match[1]);
  }

  if (itemNames.size === 0) return undefined;

  const fields = new Set<string>();
  const collectionMethods = new Set([
    "map", "filter", "find", "some", "every", "reduce",
    "flatMap", "forEach", "slice", "join", "includes",
  ]);

  for (const itemName of itemNames) {
    const fieldPattern = new RegExp(`\\b${itemName}\\.([a-zA-Z_$][a-zA-Z0-9_$]*)`, "g");
    for (const match of sourceText.matchAll(fieldPattern)) {
      if (match[1] && !collectionMethods.has(match[1])) {
        fields.add(match[1]);
      }
    }
  }

  if (fields.size === 0) return undefined;

  const result: Record<string, unknown> = {};
  for (const field of fields) {
    result[field] = defaultScalarForKey(field);
  }
  return result;
}

/* ── Rich prop inference with metadata ── */

export function inferPropWithMetadata(
  sourceText: string,
  propName: string,
  field?: Pick<PropSchemaField, "type" | "values">,
): PropInferenceResult | undefined {
  const category = classifyProp(propName, field);

  // Callbacks: always stub with no-op
  if (category === "callback") {
    return {
      value: undefined, // stub at runtime
      confidence: "exact",
      source: "name-pattern",
      reason: `Callback prop "${propName}" stubbed with no-op function.`,
    };
  }

  // ReactNode / renderable content: use null (safe for React)
  if (category === "node") {
    return {
      value: null,
      confidence: "exact",
      source: "name-pattern",
      reason: `Renderable prop "${propName}" set to null. Objects would crash React.`,
    };
  }

  // Enum-like: use first value
  if (category === "enum-like" && field?.values?.[0]) {
    return {
      value: field.values[0],
      confidence: "exact",
      source: "type-hint",
      reason: `Enum prop "${propName}" set to first declared value "${field.values[0]}".`,
    };
  }

  // Discriminant: try source analysis first, then name pattern
  if (category === "discriminant") {
    const enumValues = inferEnumValuesFromSource(sourceText, propName);
    if (enumValues.length > 0) {
      return {
        value: enumValues[0],
        confidence: "inferred",
        source: "source-analysis",
        reason: `Discriminant "${propName}" inferred from source comparisons: [${enumValues.join(", ")}].`,
      };
    }

    const scalar = defaultScalarForKey(propName);
    return {
      value: scalar,
      confidence: "fallback",
      source: "name-pattern",
      reason: `Discriminant "${propName}" set to name-based default "${scalar}".`,
    };
  }

  // Object: try source-based inference
  if (category === "object" || field?.type === "object") {
    const objectShape = inferObjectMockFromSource(sourceText, propName);
    if (objectShape) {
      return {
        value: objectShape,
        confidence: "inferred",
        source: "source-analysis",
        reason: `Object prop "${propName}" shape inferred from source property access patterns.`,
      };
    }
    return undefined;
  }

  // Collection: try source-based inference
  if (category === "collection" || field?.type === "array") {
    const collectionShape = inferCollectionShapeFromSource(sourceText, propName);
    if (collectionShape) {
      return {
        value: collectionShape,
        confidence: "inferred",
        source: "source-analysis",
        reason: `Collection prop "${propName}" shape inferred from source iteration patterns.`,
      };
    }
    return {
      value: [],
      confidence: "fallback",
      source: "name-pattern",
      reason: `Collection prop "${propName}" set to empty array as fallback.`,
    };
  }

  // Unknown type: try scalar first (equality comparisons are more reliable
  // than speculative property-access object inference)
  if (field?.type === "unknown") {
    const scalar = inferScalarMockFromSource(sourceText, propName);
    if (scalar !== undefined) {
      return {
        value: scalar,
        confidence: "inferred",
        source: "source-analysis",
        reason: `Prop "${propName}" inferred as scalar from source comparisons.`,
      };
    }
    const objectCandidate = inferObjectMockFromSource(sourceText, propName);
    if (objectCandidate) {
      return {
        value: objectCandidate,
        confidence: "inferred",
        source: "source-analysis",
        reason: `Prop "${propName}" inferred as object from source access patterns.`,
      };
    }
  }

  return undefined;
}

/** Infer collection shape from top-level .map() usage on a prop */
function inferCollectionShapeFromSource(sourceText: string, propName: string): unknown[] | undefined {
  // Check for propName.map(item => item.x)
  const mapPattern = new RegExp(
    `\\b${propName}\\.(?:map|filter|find|forEach|some|every)\\(\\s*(?:\\(\\s*)?([a-zA-Z_$][a-zA-Z0-9_$]*)`,
    "g",
  );

  const itemNames = new Set<string>();
  for (const match of sourceText.matchAll(mapPattern)) {
    if (match[1]) itemNames.add(match[1]);
  }

  if (itemNames.size === 0) return undefined;

  const fields = new Set<string>();
  const collectionMethods = new Set([
    "map", "filter", "find", "some", "every", "reduce",
    "flatMap", "forEach", "slice", "join", "includes",
  ]);

  for (const itemName of itemNames) {
    const fieldPattern = new RegExp(`\\b${itemName}\\.([a-zA-Z_$][a-zA-Z0-9_$]*)`, "g");
    for (const match of sourceText.matchAll(fieldPattern)) {
      if (match[1] && !collectionMethods.has(match[1])) {
        fields.add(match[1]);
      }
    }
  }

  if (fields.size === 0) return undefined;

  const itemShape: Record<string, unknown> = {};
  for (const field of fields) {
    itemShape[field] = defaultScalarForKey(field);
  }
  return [itemShape];
}

/* ── Legacy API (preserved for backward compatibility) ── */

export function inferPreviewPropFallback(
  propName: string,
  field?: Pick<PropSchemaField, "type" | "values">,
): unknown {
  // Never fabricate values for function or renderable props
  if (field?.type === "function" || field?.type === "node") {
    return undefined;
  }
  const category = classifyProp(propName, field as Pick<PropSchemaField, "type" | "values"> | undefined);
  if (category === "callback" || category === "node") {
    return undefined;
  }

  const lower = propName.toLowerCase();
  if (field?.type === "object") {
    if (lower.includes("globalfilters") || lower === "filters" || lower.endsWith("filters")) {
      return makeGenericFilters();
    }
  }
  if (field?.type === "unknown") {
    if (/(variant|size|mode|activetab|tab|view|status|type)/i.test(propName)) {
      return defaultScalarForKey(propName);
    }
  }
  return undefined;
}

export function inferPropValueFromSource(
  sourceText: string,
  propName: string,
  field?: Pick<PropSchemaField, "type" | "values">,
): unknown {
  // Never infer values for function or renderable props
  if (field?.type === "function" || field?.type === "node") {
    return undefined;
  }

  // Also guard by name even if the type is "unknown"
  const category = classifyProp(propName, field as Pick<PropSchemaField, "type" | "values"> | undefined);
  if (category === "callback" || category === "node") {
    return undefined;
  }

  if (field?.type === "object") {
    return inferObjectMockFromSource(sourceText, propName) ?? inferPreviewPropFallback(propName, field);
  }

  if (field?.type === "unknown") {
    const scalar = inferScalarMockFromSource(sourceText, propName);
    if (scalar !== undefined) {
      return scalar;
    }
    const objectCandidate = inferObjectMockFromSource(sourceText, propName);
    if (objectCandidate) {
      return objectCandidate;
    }
    return inferPreviewPropFallback(propName, field);
  }

  return undefined;
}

/* ── Sidecar prop sanitizer ── */

/**
 * Known-bad placeholder object that old inference wrote into sidecars.
 * Any prop whose value is exactly this shape should be stripped.
 */
function isStubPlaceholder(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  return keys.length === 2 && record.label === "label" && record.value === "value";
}

/**
 * Strip known-bad placeholder objects from scenario props.
 * Also strips placeholders nested at the top level of data objects
 * (e.g. `item.label` / `item.value` leftover fields).
 *
 * Call this on `{ ...scenario.conditions, ...scenario.props }` before
 * passing to preview or canvas display.
 */
export function sanitizeSidecarProps(
  props: Record<string, unknown>,
  propSchema?: Record<string, { type: string }>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (isStubPlaceholder(value)) {
      // Decide replacement based on prop category
      const field = propSchema?.[key];
      const category = classifyProp(key, field as Pick<PropSchemaField, "type" | "values"> | undefined);
      if (category === "callback") {
        // Callbacks are stubbed at runtime — omit from static props
        continue;
      }
      if (category === "node") {
        result[key] = null;
        continue;
      }
      // For other types, omit the bad placeholder entirely
      continue;
    }
    // Strip nested stubs from top-level data objects
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if ("label" in record && record.label === "label" && "value" in record && record.value === "value") {
        const cleaned = { ...record };
        delete cleaned.label;
        delete cleaned.value;
        result[key] = Object.keys(cleaned).length > 0 ? cleaned : value;
        continue;
      }
    }
    result[key] = value;
  }
  return result;
}
