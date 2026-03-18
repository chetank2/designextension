import { describe, expect, it } from "vitest";
import {
  addScenario,
  createInteractionVariant,
  createVariantFromScenario,
  createScenarioFile,
  deleteScenario,
  duplicateScenario,
  reorderScenarios,
  updateScenario,
} from "../src/index.js";

function buildFile() {
  return createScenarioFile({
    componentId: "OrderSummaryCard",
    filePath: "src/components/cards/OrderSummaryCard.tsx",
    figmaComponentId: "321:654",
    propSchema: {
      status: { type: "enum", required: true, values: ["new", "processing"] },
      title: { type: "string", required: true },
    },
    editableProps: ["status", "title"],
  });
}

const defaultScenario = {
  scenarioName: "Default",
  derivedFrom: null,
  priority: "critical" as const,
  description: "Default summary card",
  conditions: { status: "processing" },
  props: { title: "Order in progress" },
  mockData: { amount: 24000 },
  visualChanges: ["Show standard status chip"],
  preserveBehavior: ["Keep standard footer actions intact"],
  conditionalLogic: ["Exception badge only appears when hasException is true"],
  notes: [],
  status: "approved" as const,
};

describe("scenario operations", () => {
  it("adds a scenario without mutating the input", () => {
    const file = buildFile();
    const next = addScenario(file, defaultScenario);

    expect(file.scenarios).toHaveLength(0);
    expect(next.scenarios).toHaveLength(1);
    expect(next.scenarios[0]).toEqual(defaultScenario);
  });

  it("duplicates a scenario and resets lineage metadata", () => {
    const file = addScenario(buildFile(), defaultScenario);
    const next = duplicateScenario(file, "Default", "Delayed");

    expect(next.scenarios).toHaveLength(2);
    expect(next.scenarios[1]).toMatchObject({
      scenarioName: "Delayed",
      derivedFrom: "Default",
      status: "draft",
    });
    expect(file.scenarios).toHaveLength(1);
  });

  it("updates a scenario partially", () => {
    const file = addScenario(buildFile(), defaultScenario);
    const next = updateScenario(file, "Default", {
      description: "Updated",
      props: { title: "Updated title" },
    });

    expect(next.scenarios[0].description).toBe("Updated");
    expect(next.scenarios[0].props).toEqual({ title: "Updated title" });
    expect(file.scenarios[0].description).toBe("Default summary card");
  });

  it("creates a manual variant with metadata and deterministic ordering", () => {
    const file = addScenario(buildFile(), {
      ...defaultScenario,
      variantLabel: "Default",
      variantGroup: "primary",
      sortOrder: 0,
    });

    const next = createVariantFromScenario(file, "Default", {
      variantLabel: "Primary Tablet",
      variantGroup: "primary",
      breakpoint: "tablet",
    });

    expect(next.scenarios).toHaveLength(2);
    expect(next.scenarios[1]).toMatchObject({
      derivedFrom: "Default",
      variantLabel: "Primary Tablet",
      variantGroup: "primary",
      breakpoint: "tablet",
      variantSource: "manual",
      sortOrder: 1,
    });
  });

  it("creates interaction-state variants linked to the base variant", () => {
    const file = addScenario(buildFile(), {
      ...defaultScenario,
      variantLabel: "Primary",
      variantGroup: "primary",
      interactionState: "default",
      sortOrder: 0,
    });

    const next = createInteractionVariant(file, "Default", "hover");

    expect(next.scenarios[1]).toMatchObject({
      interactionState: "hover",
      linkedBaseVariant: "Default",
      variantGroup: "primary",
      variantLabel: "Primary · Hover",
    });
  });

  it("clears lineage references when deleting a base scenario", () => {
    const file = addScenario(
      addScenario(buildFile(), {
        ...defaultScenario,
        variantGroup: "primary",
        interactionState: "default",
        sortOrder: 0,
      }),
      {
        ...defaultScenario,
        scenarioName: "Default_hover",
        derivedFrom: "Default",
        interactionState: "hover",
        linkedBaseVariant: "Default",
        status: "draft",
      },
    );

    const next = deleteScenario(file, "Default");

    expect(next.scenarios).toHaveLength(1);
    expect(next.scenarios[0].derivedFrom).toBeNull();
    expect(next.scenarios[0].linkedBaseVariant).toBeUndefined();
    expect(next.scenarios[0].sortOrder).toBe(0);
  });

  it("reorders scenarios and writes sortOrder", () => {
    const file = addScenario(
      addScenario(buildFile(), { ...defaultScenario, scenarioName: "A" }),
      { ...defaultScenario, scenarioName: "B", derivedFrom: "A", status: "draft" },
    );

    const next = reorderScenarios(file, ["B", "A"]);

    expect(next.scenarios.map((scenario) => scenario.scenarioName)).toEqual(["B", "A"]);
    expect(next.scenarios.map((scenario) => scenario.sortOrder)).toEqual([0, 1]);
  });
});
