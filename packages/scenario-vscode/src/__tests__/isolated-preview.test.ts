import type { ComponentScenarioFile } from "scenario-core";
import { test, expect, describe } from "vitest";
import { assessPreviewInput, assessPreviewReadiness } from "../isolated-preview.js";

function buildSidecar(): ComponentScenarioFile {
  return {
    componentId: "Card",
    filePath: "src/Card.tsx",
    propSchema: {
      objProp: { type: "object", required: true },
      scalarProp: { type: "unknown", required: true },
      callbackProp: { type: "unknown", required: true },
    },
    editableProps: [],
    scenarios: [
      {
        scenarioName: "Default",
        derivedFrom: null,
        priority: "critical",
        description: "Baseline",
        conditions: {},
        props: {},
        mockData: {},
        visualChanges: [],
        preserveBehavior: [],
        conditionalLogic: [],
        notes: [],
        status: "draft",
      },
    ],
  };
}

test("missing scenario is reported with missing category", () => {
  const assessment = assessPreviewInput(buildSidecar(), "Unknown");
  expect(assessment.status).toBe("blocked");
  if (assessment.status !== "blocked") {
    throw new Error("Expected blocked preview assessment.");
  }
  expect(assessment.reasons).toContainEqual({
    category: "missing",
    message: expect.stringContaining("could not be found"),
  });
});

test("object prop absence is categorized as object", () => {
  const assessment = assessPreviewInput(buildSidecar(), "Default");
  expect(assessment.status).toBe("blocked");
  if (assessment.status !== "blocked") {
    throw new Error("Expected blocked preview assessment.");
  }
  const objectReason = assessment.reasons.find((reason) => reason.category === "object");
  expect(objectReason).toBeDefined();
  expect(objectReason?.message).toContain("has no explicit scenario value");
});

test("unknown scalar prop absence is categorized as unknown", () => {
  const assessment = assessPreviewInput(buildSidecar(), "Default");
  expect(assessment.status).toBe("blocked");
  if (assessment.status !== "blocked") {
    throw new Error("Expected blocked preview assessment.");
  }
  const unknownReason = assessment.reasons.find((reason) => reason.category === "unknown");
  expect(unknownReason).toBeDefined();
  expect(unknownReason?.message).toContain("cannot be previewed safely");
});

/* ── Preview diagnostics array ── */

describe("assessPreviewReadiness diagnostics", () => {
  test("returns diagnostics array with per-prop entries", () => {
    const assessment = assessPreviewReadiness(buildSidecar(), "Default");
    expect(assessment.diagnostics).toBeDefined();
    expect(Array.isArray(assessment.diagnostics)).toBe(true);
    expect(assessment.diagnostics.length).toBeGreaterThan(0);
  });

  test("marks missing required object props as missing", () => {
    const assessment = assessPreviewReadiness(buildSidecar(), "Default");
    const objDiag = assessment.diagnostics.find((d) => d.prop === "objProp");
    expect(objDiag).toBeDefined();
    expect(objDiag!.status).toBe("missing");
    expect(objDiag!.category).toBe("object");
  });

  test("marks callback props as stubbed", () => {
    const sidecar = buildSidecar();
    // Rename callbackProp to a proper on* name so it is classified as callback
    sidecar.propSchema["onAction"] = sidecar.propSchema["callbackProp"];
    delete sidecar.propSchema["callbackProp"];
    const assessment = assessPreviewReadiness(sidecar, "Default");
    const callbackDiag = assessment.diagnostics.find((d) => d.prop === "onAction");
    expect(callbackDiag).toBeDefined();
    expect(callbackDiag!.status).toBe("stubbed");
    expect(callbackDiag!.category).toBe("callback");
  });

  test("marks provided props as provided", () => {
    const sidecar = buildSidecar();
    sidecar.scenarios[0].props = { objProp: { name: "test" }, scalarProp: "value" };
    // Keep callbackProp as unknown but with explicit value
    sidecar.scenarios[0].mockData = { callbackProp: "fn" };
    const assessment = assessPreviewReadiness(sidecar, "Default");
    const objDiag = assessment.diagnostics.find((d) => d.prop === "objProp");
    expect(objDiag).toBeDefined();
    expect(objDiag!.status).toBe("provided");
  });

  test("returns empty diagnostics for missing scenario", () => {
    const assessment = assessPreviewReadiness(buildSidecar(), "NonExistent");
    expect(assessment.diagnostics).toEqual([]);
  });

  test("marks inferred props as inferred when source text provides shapes", () => {
    const sidecar: ComponentScenarioFile = {
      componentId: "Panel",
      filePath: "src/Panel.tsx",
      propSchema: {
        variant: { type: "unknown", required: true },
        config: { type: "object", required: true },
      },
      editableProps: [],
      scenarios: [
        {
          scenarioName: "Default",
          derivedFrom: null,
          priority: "critical",
          description: "Baseline",
          conditions: {},
          props: {},
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    };

    const sourceText = `
      if (variant === "compact") renderCompact();
      function render() { return config.region + config.name; }
    `;

    const assessment = assessPreviewReadiness(sidecar, "Default", sourceText);
    expect(assessment.status).not.toBe("blocked-invalid-data");

    const variantDiag = assessment.diagnostics.find((d) => d.prop === "variant");
    expect(variantDiag).toBeDefined();
    expect(variantDiag!.status).toBe("inferred");

    const configDiag = assessment.diagnostics.find((d) => d.prop === "config");
    expect(configDiag).toBeDefined();
    expect(configDiag!.status).toBe("inferred");
  });
});

/* ── Mixed prop states ── */

describe("preview readiness with mixed prop states", () => {
  test("ready-with-stubs when only callbacks are missing", () => {
    const sidecar: ComponentScenarioFile = {
      componentId: "Button",
      filePath: "src/Button.tsx",
      propSchema: {
        label: { type: "string", required: true },
        onClick: { type: "unknown", required: true },
        variant: { type: "enum", required: true, values: ["primary", "secondary"] },
      },
      editableProps: [],
      scenarios: [
        {
          scenarioName: "Default",
          derivedFrom: null,
          priority: "critical",
          description: "Baseline",
          conditions: {},
          props: { label: "Click me", variant: "primary" },
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    };

    const assessment = assessPreviewReadiness(sidecar, "Default");
    expect(assessment.status).toBe("ready-with-stubs");
    expect(assessment.stubbedProps).toContain("onClick");
    expect(assessment.diagnostics.find((d) => d.prop === "onClick")!.status).toBe("stubbed");
    expect(assessment.diagnostics.find((d) => d.prop === "label")!.status).toBe("provided");
    expect(assessment.diagnostics.find((d) => d.prop === "variant")!.status).toBe("provided");
  });

  test("blocked when required object prop is missing and no source", () => {
    const sidecar: ComponentScenarioFile = {
      componentId: "Dashboard",
      filePath: "src/Dashboard.tsx",
      propSchema: {
        title: { type: "string", required: true },
        config: { type: "object", required: true },
        onRefresh: { type: "unknown", required: true },
      },
      editableProps: [],
      scenarios: [
        {
          scenarioName: "Default",
          derivedFrom: null,
          priority: "critical",
          description: "Baseline",
          conditions: {},
          props: { title: "My Dashboard" },
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    };

    const assessment = assessPreviewReadiness(sidecar, "Default");
    expect(assessment.status).toBe("blocked-invalid-data");
    expect(assessment.diagnostics.find((d) => d.prop === "config")!.status).toBe("missing");
    expect(assessment.diagnostics.find((d) => d.prop === "onRefresh")!.status).toBe("stubbed");
    expect(assessment.diagnostics.find((d) => d.prop === "title")!.status).toBe("provided");
  });

  test("ready when all required props are provided or inferable", () => {
    const sidecar: ComponentScenarioFile = {
      componentId: "Widget",
      filePath: "src/Widget.tsx",
      propSchema: {
        label: { type: "string", required: true },
        count: { type: "number", required: true },
        isActive: { type: "boolean", required: false },
      },
      editableProps: [],
      scenarios: [
        {
          scenarioName: "Default",
          derivedFrom: null,
          priority: "critical",
          description: "Baseline",
          conditions: {},
          props: { label: "Widget", count: 5 },
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    };

    const assessment = assessPreviewReadiness(sidecar, "Default");
    expect(assessment.status).toBe("ready");
    expect(assessment.stubbedProps).toEqual([]);
  });
});
