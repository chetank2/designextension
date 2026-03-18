import { describe, expect, it } from "vitest";
import {
  addScenario,
  createScenarioFile,
  generateAiPrompt,
  generateJsonSpec,
  validateScenarioFile,
} from "../src/index.js";

function buildScenarioFile() {
  return addScenario(
    createScenarioFile({
      componentId: "JourneyStatusPanel",
      filePath: "src/components/panels/JourneyStatusPanel.tsx",
      propSchema: {
        status: {
          type: "enum",
          required: true,
          values: ["onTime", "delayed", "halted", "completed"],
        },
        hasAlert: { type: "boolean" },
        title: { type: "string", required: true },
      },
      editableProps: ["status", "hasAlert", "title"],
    }),
    {
      scenarioName: "AlertDelayed",
      derivedFrom: "Default",
      priority: "critical",
      description: "Delayed journey with alert",
      conditions: { status: "delayed", hasAlert: true },
      props: { title: "Journey delayed" },
      mockData: {
        milestones: [
          { name: "Loaded", status: "done" },
          { name: "Dispatched", status: "delayed" },
        ],
      },
      visualChanges: ["add alert banner above the status summary"],
      preserveBehavior: ["do not remove existing non-alert rendering paths"],
      conditionalLogic: ["show alert block only when hasAlert is true"],
      notes: [],
      status: "approved",
    },
  );
}

describe("file format and prompt generation", () => {
  it("generates stable pretty json", () => {
    const file = buildScenarioFile();
    const output = generateJsonSpec(file, "AlertDelayed");

    expect(output).toContain('"componentId": "JourneyStatusPanel"');
    expect(output).toContain('"scenarioName": "AlertDelayed"');
  });

  it("generates an AI prompt with required sections", () => {
    const file = buildScenarioFile();
    const output = generateAiPrompt({
      componentFile: file,
      scenarioName: "AlertDelayed",
    });

    expect(output).toContain('create or update a scenario/variant named "AlertDelayed"');
    expect(output).toContain("Conditions that define this scenario:");
    expect(output).toContain("Supporting props:");
    expect(output).toContain("Mock data to assume:");
    expect(output).toContain("keep existing variants safe");
  });

  it("validates scenario lineage and unknown props", () => {
    const file = buildScenarioFile();
    const issues = validateScenarioFile(file);

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "scenarios[0].derivedFrom",
          severity: "error",
        }),
      ]),
    );
  });

  it("validates duplicate scenario names", () => {
    const file = buildScenarioFile();
    file.scenarios.push(structuredClone(file.scenarios[0]));
    const issues = validateScenarioFile(file);

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "scenarios[1].scenarioName",
          severity: "error",
        }),
      ]),
    );
  });
});
