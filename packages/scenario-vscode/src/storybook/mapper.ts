import type { ComponentScenarioFile, ComponentScenario, PropSchema } from "scenario-core";
import type { StorybookMeta, StoryDefinition } from "./parser.js";

/**
 * Convert a PascalCase or camelCase story name to kebab-case scenario name.
 */
export function storyNameToKebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/**
 * Build a PropSchema from argTypes, merging with any existing schema.
 */
function buildPropSchemaFromArgTypes(
  argTypes: Record<string, { control?: string; options?: string[] }>,
  existingSchema?: PropSchema,
): PropSchema {
  const schema: PropSchema = { ...(existingSchema ?? {}) };

  for (const [propName, argType] of Object.entries(argTypes)) {
    const existing = schema[propName];
    if (argType.options && argType.options.length > 0) {
      schema[propName] = {
        type: "enum",
        values: argType.options,
        required: existing?.required,
      };
    } else if (!existing) {
      // Infer type from control hint
      const controlTypeMap: Record<string, "string" | "number" | "boolean" | "object"> = {
        text: "string",
        number: "number",
        boolean: "boolean",
        object: "object",
        select: "string",
        radio: "string",
        color: "string",
        date: "string",
      };
      const inferredType = argType.control ? controlTypeMap[argType.control] : undefined;
      schema[propName] = {
        type: inferredType ?? "unknown",
      };
    }
  }

  return schema;
}

/**
 * Create a full ComponentScenario from a story definition + meta defaults.
 */
function storyToScenario(
  story: StoryDefinition,
  meta: StorybookMeta,
  existingScenario?: ComponentScenario,
): ComponentScenario {
  const mergedArgs = { ...meta.defaultArgs, ...story.args };
  const scenarioName = storyNameToKebab(story.storyName);

  return {
    scenarioName,
    derivedFrom: existingScenario?.derivedFrom ?? null,
    priority: existingScenario?.priority ?? "standard",
    description:
      existingScenario?.description ??
      `Storybook story: ${story.storyName}`,
    conditions: existingScenario?.conditions ?? {},
    props: mergedArgs,
    mockData: existingScenario?.mockData ?? {},
    visualChanges: existingScenario?.visualChanges ?? [],
    preserveBehavior: existingScenario?.preserveBehavior ?? [],
    conditionalLogic: existingScenario?.conditionalLogic ?? [],
    notes: existingScenario?.notes ?? [],
    status: "approved",
  };
}

/**
 * Map Storybook stories to a ComponentScenarioFile (sidecar).
 *
 * If an existing sidecar is provided, story-derived scenarios are merged:
 * - Story args take priority for props
 * - Existing descriptions, priority, conditions are preserved
 * - ArgTypes with options map to propSchema enum values
 */
export function mapStoriesToSidecar(
  meta: StorybookMeta,
  stories: StoryDefinition[],
  existingSidecar?: ComponentScenarioFile,
): ComponentScenarioFile {
  // Build existing scenario lookup
  const existingByName = new Map<string, ComponentScenario>();
  if (existingSidecar) {
    for (const scenario of existingSidecar.scenarios) {
      existingByName.set(scenario.scenarioName, scenario);
    }
  }

  // Build propSchema from argTypes + existing
  const allArgTypes = { ...meta.argTypes };
  for (const story of stories) {
    if (story.argTypes) {
      Object.assign(allArgTypes, story.argTypes);
    }
  }

  const propSchema = buildPropSchemaFromArgTypes(
    allArgTypes,
    existingSidecar?.propSchema,
  );

  // Map each story to a scenario
  const storyScenarios: ComponentScenario[] = stories.map((story) => {
    const kebabName = storyNameToKebab(story.storyName);
    const existing = existingByName.get(kebabName);
    return storyToScenario(story, meta, existing);
  });

  // Keep existing scenarios that don't have a matching story
  const storyScenarioNames = new Set(storyScenarios.map((s) => s.scenarioName));
  const preservedScenarios = existingSidecar
    ? existingSidecar.scenarios.filter((s) => !storyScenarioNames.has(s.scenarioName))
    : [];

  return {
    componentId: meta.componentId,
    filePath: existingSidecar?.filePath ?? "",
    propSchema,
    editableProps: existingSidecar?.editableProps ?? Object.keys(propSchema),
    scenarios: [...storyScenarios, ...preservedScenarios],
  };
}
