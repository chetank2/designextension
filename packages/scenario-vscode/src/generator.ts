import type {
  ComponentRegistryEntry,
  ComponentRegistryFile,
  ScenarioSuggestionsFile,
  SuggestedScenario,
} from "./types.js";
import { computeSchemaHash } from "./schema-hash.js";
import type { ComponentScenario, ComponentScenarioFile } from "scenario-core";
import {
  classifyProp,
  defaultScalarForKey,
  inferPreviewPropFallback,
  inferPropWithMetadata,
} from "./mock-inference.js";

const VISIBILITY_PROPS = /^(open|isOpen|canPreview|visible|isVisible|show|isShown|expanded|isExpanded)$/i;

function startCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^\w|\s\w)/g, (match) => match.toUpperCase());
}

export interface InferredPropMeta {
  _inferred: true;
  _source: string;
}

function markInferred<T>(value: T, source: string): T & InferredPropMeta {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>), _inferred: true, _source: source } as T & InferredPropMeta;
  }
  return value as T & InferredPropMeta;
}

function buildDefaultSuggestion(entry: ComponentRegistryEntry, sourceText?: string): SuggestedScenario {
  const conditions: Record<string, unknown> = {};
  const props: Record<string, unknown> = {};

  for (const [propName, field] of Object.entries(entry.propSchema)) {
    const category = classifyProp(propName, field);

    if (entry.variantDrivers.includes(propName)) {
      if (field.type === "enum" && field.values?.[0]) {
        conditions[propName] = field.values[0];
      } else if (field.type === "boolean") {
        conditions[propName] = VISIBILITY_PROPS.test(propName) ? true : false;
      }
      continue;
    }

    if (field.required) {
      // Callbacks: skip (will be stubbed at runtime)
      if (category === "callback") {
        continue;
      }

      if (field.type === "string") {
        props[propName] = startCase(propName);
      } else if (field.type === "number") {
        props[propName] = 0;
      } else if (field.type === "boolean") {
        props[propName] = VISIBILITY_PROPS.test(propName) ? true : false;
      } else if (field.type === "enum" && field.values?.[0]) {
        props[propName] = field.values[0];
      } else if (field.type === "array") {
        // Collection props: try to infer item shape from source
        if (sourceText) {
          const inference = inferPropWithMetadata(sourceText, propName, field);
          if (inference && Array.isArray(inference.value) && (inference.value as unknown[]).length > 0) {
            props[propName] = inference.value;
            continue;
          }
        }
        props[propName] = [];
      } else if (field.type === "object" || field.type === "unknown") {
        // Discriminants: infer from source or name pattern
        if (category === "discriminant" && sourceText) {
          const inference = inferPropWithMetadata(sourceText, propName, field);
          if (inference) {
            props[propName] = inference.value;
            continue;
          }
        }

        // Object props: try source-based inference
        if (sourceText) {
          const inference = inferPropWithMetadata(sourceText, propName, field);
          if (inference && inference.value !== undefined) {
            if (typeof inference.value === "object" && inference.value !== null) {
              props[propName] = markInferred(inference.value, inference.source);
            } else {
              props[propName] = inference.value;
            }
            continue;
          }
        }

        // Fall back to name-pattern inference
        const inferred = inferPreviewPropFallback(propName, field);
        if (inferred !== undefined) {
          props[propName] = inferred;
        } else if (category === "discriminant") {
          props[propName] = defaultScalarForKey(propName);
        }
      }
    }
  }

  return {
    scenarioName: "Default",
    priority: "critical" as const,
    rationale: "Baseline generated from the component contract and primary variant-driving props.",
    conditions,
    props,
    confidence: "high" as const,
  };
}

function buildDriverSuggestions(entry: ComponentRegistryEntry): SuggestedScenario[] {
  const suggestions: SuggestedScenario[] = [];

  for (const driverName of entry.variantDrivers) {
    const field = entry.propSchema[driverName];
    if (!field) {
      continue;
    }

    if (field.type === "enum" && field.values) {
      for (const value of field.values.slice(1)) {
        suggestions.push({
          scenarioName: `${startCase(driverName).replace(/\s+/g, "")}${startCase(value).replace(/\s+/g, "")}`,
          priority: "standard" as const,
          rationale: `Suggested from enum variant driver "${driverName}" = "${value}".`,
          conditions: { [driverName]: value },
          props: {},
          confidence: "medium" as const,
        });
      }
    }

    if (field.type === "boolean") {
      suggestions.push({
        scenarioName: `${startCase(driverName).replace(/\s+/g, "")}Enabled`,
        priority: "standard" as const,
        rationale: `Suggested from boolean variant driver "${driverName}" = true.`,
        conditions: { [driverName]: true },
        props: {},
        confidence: "medium" as const,
      });
    }
  }

  return suggestions;
}

function dedupeSuggestions(entry: ComponentRegistryEntry, sourceText?: string) {
  const deduped = new Map<string, SuggestedScenario>();

  for (const suggestion of [buildDefaultSuggestion(entry, sourceText), ...buildDriverSuggestions(entry)]) {
    deduped.set(suggestion.scenarioName, suggestion);
  }

  return Array.from(deduped.values());
}

export function generateScenarioSuggestions(
  registry: ComponentRegistryFile,
): ScenarioSuggestionsFile {
  return {
    generatedAt: new Date().toISOString(),
    workspaceRoot: registry.workspaceRoot,
    suggestions: registry.components.map((entry) => ({
      componentId: entry.componentId,
      filePath: entry.filePath,
      suggestions: dedupeSuggestions(entry),
    })),
  };
}

function suggestionToScenario(
  suggestion: SuggestedScenario,
  componentId: string,
): ComponentScenario {
  return {
    scenarioName: suggestion.scenarioName,
    derivedFrom: suggestion.scenarioName === "Default" ? null : "Default",
    priority: suggestion.priority,
    description: suggestion.rationale,
    conditions: suggestion.conditions,
    props: suggestion.props,
    mockData: {},
    visualChanges: suggestion.scenarioName === "Default"
      ? [`Baseline ${componentId} rendering`]
      : [`Review visual changes for ${suggestion.scenarioName}`],
    preserveBehavior: ["Preserve existing component structure unless the scenario requires a minimal shared fix"],
    conditionalLogic: ["Review and confirm branch logic against real component behavior"],
    notes: [`Autogenerated starter scenario with ${suggestion.confidence} confidence`],
    status: "draft",
  };
}

export function generateStarterSidecar(
  entry: ComponentRegistryEntry,
  sourceText?: string,
): ComponentScenarioFile {
  const suggestions = dedupeSuggestions(entry, sourceText);

  return {
    componentId: entry.componentId,
    filePath: entry.filePath,
    propSchema: entry.propSchema,
    propSchemaHash: computeSchemaHash(entry.propSchema),
    editableProps: entry.editableProps,
    scenarios: suggestions.map((suggestion) =>
      suggestionToScenario(suggestion, entry.componentId),
    ),
  };
}
