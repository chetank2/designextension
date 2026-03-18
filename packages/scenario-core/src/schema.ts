import type {
  ComponentScenario,
  ComponentScenarioFile,
  PropSchema,
} from "./types.js";

export function createScenarioFile(input: {
  componentId: string;
  filePath: string;
  figmaComponentId?: string;
  propSchema: PropSchema;
  editableProps: string[];
}): ComponentScenarioFile {
  return {
    componentId: input.componentId,
    filePath: input.filePath,
    figmaComponentId: input.figmaComponentId,
    propSchema: structuredClone(input.propSchema),
    editableProps: [...input.editableProps],
    scenarios: [],
  };
}

export function cloneScenario(scenario: ComponentScenario): ComponentScenario {
  return structuredClone(scenario);
}
