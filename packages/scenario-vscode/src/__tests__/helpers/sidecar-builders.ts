import type { ComponentScenarioFile, ComponentScenario } from "scenario-core";

/**
 * Build a default scenario entry.
 */
export function buildScenario(overrides?: Partial<ComponentScenario>): ComponentScenario {
  return {
    scenarioName: "default",
    derivedFrom: null,
    priority: "critical",
    description: "Default scenario",
    conditions: {},
    props: { title: "Default Title" },
    mockData: {},
    visualChanges: [],
    preserveBehavior: [],
    conditionalLogic: [],
    notes: [],
    status: "approved",
    ...overrides,
  };
}

/**
 * Build a ComponentScenarioFile with sensible defaults.
 */
export function buildSidecar(overrides?: Partial<ComponentScenarioFile>): ComponentScenarioFile {
  return {
    componentId: "TestComponent",
    filePath: "src/TestComponent.tsx",
    propSchema: {
      title: { type: "string", required: true },
    },
    editableProps: [],
    scenarios: [buildScenario()],
    ...overrides,
  };
}

/**
 * Build a sidecar with default, interaction, and complex scenarios
 * (the three-scenario pattern used in reliability auditing).
 */
export function buildThreeScenarioSidecar(
  componentId = "DashboardHeader",
): ComponentScenarioFile {
  return buildSidecar({
    componentId,
    filePath: `src/${componentId}.tsx`,
    propSchema: {
      title: { type: "string", required: true },
      onRefresh: { type: "unknown", required: true },
      filters: { type: "object", required: true },
    },
    scenarios: [
      buildScenario({
        scenarioName: "default",
        props: { title: "Ops Overview", filters: { region: "All" } },
      }),
      buildScenario({
        scenarioName: "hover",
        interactionState: "hover",
        linkedBaseVariant: "default",
        derivedFrom: "default",
        priority: "standard",
        description: "Hover state",
        props: { title: "Hovered", filters: { region: "All" } },
      }),
      buildScenario({
        scenarioName: "delayed",
        derivedFrom: "default",
        priority: "edge",
        description: "Delayed data",
        status: "draft",
        props: { title: "Delayed" },
        mockData: { filters: { region: "West" } },
      }),
    ],
  });
}

/**
 * Build a sidecar with no scenarios (edge case).
 */
export function buildEmptySidecar(componentId = "EmptyComponent"): ComponentScenarioFile {
  return buildSidecar({
    componentId,
    filePath: `src/${componentId}.tsx`,
    scenarios: [],
  });
}

/**
 * Build a sidecar with a single default scenario.
 */
export function buildSingleScenarioSidecar(componentId = "SimpleComponent"): ComponentScenarioFile {
  return buildSidecar({
    componentId,
    filePath: `src/${componentId}.tsx`,
    scenarios: [buildScenario()],
  });
}
