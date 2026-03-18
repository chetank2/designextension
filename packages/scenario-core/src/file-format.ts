import type { ComponentScenarioFile } from "./types.js";

export function generateJsonSpec(
  file: ComponentScenarioFile,
  scenarioName: string,
): string {
  const scenario = file.scenarios.find((item) => item.scenarioName === scenarioName);

  if (!scenario) {
    throw new Error(`Scenario "${scenarioName}" does not exist.`);
  }

  return JSON.stringify(
    {
      componentId: file.componentId,
      filePath: file.filePath,
      figmaComponentId: file.figmaComponentId,
      propSchema: file.propSchema,
      editableProps: file.editableProps,
      scenarios: [scenario],
    },
    null,
    2,
  );
}
