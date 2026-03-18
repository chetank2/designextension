import type { ComponentScenarioFile } from "./types.js";

function formatRecord(record: Record<string, unknown>): string[] {
  return Object.entries(record).map(([key, value]) => `- ${key} = ${formatValue(value)}`);
}

function formatValue(value: unknown): string {
  if (typeof value === "string") {
    return `"${value}"`;
  }

  if (Array.isArray(value)) {
    return value.map((item) => formatValue(item)).join(", ");
  }

  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, nestedValue]) => `${key} = ${formatValue(nestedValue)}`)
      .join(", ");
  }

  return String(value);
}

function summarizeMockData(mockData: Record<string, unknown>): string[] {
  if (Object.keys(mockData).length === 0) {
    return ["- none"];
  }

  return formatRecord(mockData);
}

export function generateAiPrompt(input: {
  componentFile: ComponentScenarioFile;
  scenarioName: string;
}): string {
  const scenario = input.componentFile.scenarios.find(
    (item) => item.scenarioName === input.scenarioName,
  );

  if (!scenario) {
    throw new Error(`Scenario "${input.scenarioName}" does not exist.`);
  }

  const baseScenario = scenario.derivedFrom ?? "new scenario";

  return [
    `In ${input.componentFile.filePath}, create or update a scenario/variant named "${scenario.scenarioName}" based on "${baseScenario}".`,
    "",
    `Component name: ${input.componentFile.componentId}`,
    `Scenario status: ${scenario.status}`,
    "",
    "Conditions that define this scenario:",
    ...formatRecord(scenario.conditions),
    "",
    "Supporting props:",
    ...formatRecord(scenario.props),
    "",
    "Mock data to assume:",
    ...summarizeMockData(scenario.mockData),
    "",
    "Visual changes required:",
    ...scenario.visualChanges.map((item) => `- ${item}`),
    "",
    "Behavior that must be preserved:",
    ...[
      ...scenario.preserveBehavior.map((item) => `- ${item}`),
      "- keep existing variants safe and unchanged unless this scenario explicitly requires a shared fix",
    ],
    "",
    "Conditional logic:",
    ...scenario.conditionalLogic.map((item) => `- ${item}`),
    "",
    "Generate code changes conservatively and preserve existing component structure where possible.",
  ].join("\n");
}
