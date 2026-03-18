import type { ComponentScenarioFile } from "scenario-core";
import { test, expect } from "vitest";
import { writeCapturedPropsToScenario } from "../capture-bridge.js";

function buildScenario(name: string, description: string): ComponentScenarioFile["scenarios"][number] {
  return {
    scenarioName: name,
    derivedFrom: null,
    priority: "critical",
    description,
    conditions: {},
    props: {},
    mockData: {},
    visualChanges: [],
    preserveBehavior: [],
    conditionalLogic: [],
    notes: [],
    status: "draft",
  };
}

function buildSidecar(): ComponentScenarioFile {
  return {
    componentId: "Card",
    filePath: "src/Card.tsx",
    propSchema: {
      headline: { type: "string" },
      detail: { type: "string" },
    },
    editableProps: [],
    scenarios: [
      buildScenario("Default", "Base variant"),
      buildScenario("Secondary", "Second variant"),
    ],
  };
}

const sampleProps = {
  headline: "Captured headline",
  detail: "Captured detail",
  telemetry: 42,
};

test("writes captured props only to targeted scenario when specified", () => {
  const sidecar = buildSidecar();
  const dirty = writeCapturedPropsToScenario(sidecar, sampleProps, "Secondary");

  expect(dirty).toBe(true);
  expect(sidecar.scenarios[0].props).toEqual({});
  expect(sidecar.scenarios[0].mockData).toEqual({});
  expect(sidecar.scenarios[1].props).toMatchObject({
    headline: "Captured headline",
    detail: "Captured detail",
  });
  expect(sidecar.scenarios[1].mockData).toMatchObject({ telemetry: 42 });
});

test("update is skipped when targeted scenario name is missing", () => {
  const sidecar = buildSidecar();
  const dirty = writeCapturedPropsToScenario(sidecar, sampleProps, "Missing");

  expect(dirty).toBe(false);
  expect(sidecar.scenarios[0].props).toEqual({});
  expect(sidecar.scenarios[1].props).toEqual({});
});

test("writes captured props to all scenarios when no target is provided", () => {
  const sidecar = buildSidecar();
  const dirty = writeCapturedPropsToScenario(sidecar, sampleProps);

  expect(dirty).toBe(true);
  for (const scenario of sidecar.scenarios) {
    expect(scenario.props).toMatchObject({
      headline: "Captured headline",
      detail: "Captured detail",
    });
    expect(scenario.mockData).toMatchObject({ telemetry: 42 });
  }
});
