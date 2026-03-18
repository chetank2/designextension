import { describe, it, expect } from "vitest";
import {
  buildCaptureReview,
  applyCaptureReview,
  promoteToDefault,
} from "../capture-review.js";
import type { ComponentScenarioFile } from "scenario-core";

function makeSidecar(overrides?: Partial<ComponentScenarioFile>): ComponentScenarioFile {
  return {
    componentId: "TestComponent",
    filePath: "src/TestComponent.tsx",
    propSchema: {
      title: { type: "string", required: true },
      count: { type: "number" },
      isActive: { type: "boolean" },
    },
    editableProps: ["title", "count"],
    scenarios: [
      {
        scenarioName: "default",
        derivedFrom: null,
        priority: "standard",
        description: "Default state",
        conditions: {},
        props: { title: "Hello" },
        mockData: { extra: "mock-value" },
        visualChanges: [],
        preserveBehavior: [],
        conditionalLogic: [],
        notes: [],
        status: "draft",
      },
    ],
    ...overrides,
  };
}

describe("buildCaptureReview", () => {
  it("correctly identifies add/update/keep actions", () => {
    const sidecar = makeSidecar();
    const captured = {
      title: "Hello",       // same → keep
      count: 42,            // not in existing → add
      isActive: true,       // not in existing → add
    };

    const review = buildCaptureReview(sidecar, "default", captured);

    expect(review.componentId).toBe("TestComponent");
    expect(review.scenarioName).toBe("default");
    expect(review.diff).toHaveLength(3);

    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("keep");
    expect(titleDiff?.existingValue).toBe("Hello");
    expect(titleDiff?.capturedValue).toBe("Hello");

    const countDiff = review.diff.find((d) => d.propName === "count");
    expect(countDiff?.action).toBe("add");
    expect(countDiff?.existingValue).toBeUndefined();
    expect(countDiff?.capturedValue).toBe(42);

    const activeDiff = review.diff.find((d) => d.propName === "isActive");
    expect(activeDiff?.action).toBe("add");
    expect(activeDiff?.capturedValue).toBe(true);
  });

  it("identifies update when existing value differs", () => {
    const sidecar = makeSidecar();
    const captured = { title: "World" };

    const review = buildCaptureReview(sidecar, "default", captured);

    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update");
    expect(titleDiff?.existingValue).toBe("Hello");
    expect(titleDiff?.capturedValue).toBe("World");
  });

  it("handles empty existing props", () => {
    const sidecar = makeSidecar({
      scenarios: [
        {
          scenarioName: "empty",
          derivedFrom: null,
          priority: "standard",
          description: "Empty scenario",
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
    });

    const captured = { title: "New", count: 10 };
    const review = buildCaptureReview(sidecar, "empty", captured);

    expect(review.diff).toHaveLength(2);
    expect(review.diff.every((d) => d.action === "add")).toBe(true);
  });

  it("handles empty captured props", () => {
    const sidecar = makeSidecar();
    const review = buildCaptureReview(sidecar, "default", {});

    expect(review.diff).toHaveLength(0);
  });
});

describe("applyCaptureReview", () => {
  it("applies only add and update actions", () => {
    const sidecar = makeSidecar();
    const review = buildCaptureReview(sidecar, "default", {
      title: "Hello",   // keep
      count: 42,         // add
    });

    const result = applyCaptureReview(sidecar, "default", review);

    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.title).toBe("Hello");  // unchanged (keep)
    expect(scenario.props.count).toBe(42);        // added
  });

  it("preserves existing props not in review", () => {
    const sidecar = makeSidecar();
    // The sidecar has title: "Hello" in props
    const review = buildCaptureReview(sidecar, "default", {
      count: 42,  // add only count
    });

    const result = applyCaptureReview(sidecar, "default", review);

    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.title).toBe("Hello");  // preserved
    expect(scenario.props.count).toBe(42);        // added
  });

  it("does not mutate the original sidecar", () => {
    const sidecar = makeSidecar();
    const review = buildCaptureReview(sidecar, "default", { count: 99 });

    applyCaptureReview(sidecar, "default", review);

    const original = sidecar.scenarios.find((s) => s.scenarioName === "default")!;
    expect(original.props.count).toBeUndefined();
  });
});

describe("promoteToDefault", () => {
  it("moves prop from mockData to props", () => {
    const sidecar = makeSidecar();
    const result = promoteToDefault(sidecar, "default", "extra");

    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.extra).toBe("mock-value");
    expect(scenario.mockData.extra).toBeUndefined();
  });

  it("handles prop not in mockData gracefully", () => {
    const sidecar = makeSidecar();
    const result = promoteToDefault(sidecar, "default", "nonexistent");

    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.nonexistent).toBeUndefined();
    // mockData should remain unchanged
    expect(scenario.mockData.extra).toBe("mock-value");
  });

  it("does not mutate the original sidecar", () => {
    const sidecar = makeSidecar();
    promoteToDefault(sidecar, "default", "extra");

    const original = sidecar.scenarios.find((s) => s.scenarioName === "default")!;
    expect(original.mockData.extra).toBe("mock-value");
    expect(original.props.extra).toBeUndefined();
  });
});

// ===========================================================================
// Edge cases
// ===========================================================================

describe("buildCaptureReview — edge cases", () => {
  it("handles deeply nested object values in captured props", () => {
    const sidecar = makeSidecar();
    const captured = {
      title: { nested: { deep: { value: 42 } } },
    };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    // "Hello" vs nested object → update
    expect(titleDiff?.action).toBe("update");
    expect(titleDiff?.capturedValue).toEqual({ nested: { deep: { value: 42 } } });
  });

  it("handles large string prop values", () => {
    const sidecar = makeSidecar();
    const largeString = "x".repeat(10000);
    const captured = { title: largeString };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update");
    expect(titleDiff?.capturedValue).toBe(largeString);
  });

  it("handles array prop values", () => {
    const sidecar = makeSidecar();
    const captured = { title: ["item1", "item2", "item3"] };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update");
    expect(titleDiff?.capturedValue).toEqual(["item1", "item2", "item3"]);
  });

  it("handles conflicting prop types (string vs number)", () => {
    const sidecar = makeSidecar();
    // existing title is "Hello" (string), captured is 42 (number)
    const captured = { title: 42 };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update");
    expect(titleDiff?.existingValue).toBe("Hello");
    expect(titleDiff?.capturedValue).toBe(42);
  });

  it("handles conflicting prop types (string vs boolean)", () => {
    const sidecar = makeSidecar();
    const captured = { title: false };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update");
  });

  it("handles scenario not found gracefully", () => {
    const sidecar = makeSidecar();
    const captured = { title: "Hello" };
    const review = buildCaptureReview(sidecar, "nonexistent", captured);
    // All captured props should be "add" since scenario has no existing props
    expect(review.diff.every((d) => d.action === "add")).toBe(true);
  });

  it("handles null captured values", () => {
    const sidecar = makeSidecar();
    const captured = { title: null, newProp: null };
    const review = buildCaptureReview(sidecar, "default", captured);

    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("update"); // "Hello" !== null

    const newDiff = review.diff.find((d) => d.propName === "newProp");
    expect(newDiff?.action).toBe("add");
    expect(newDiff?.capturedValue).toBeNull();
  });

  it("correctly compares identical object values as keep", () => {
    const sidecar = makeSidecar({
      scenarios: [
        {
          scenarioName: "default",
          derivedFrom: null,
          priority: "standard",
          description: "Default state",
          conditions: {},
          props: { title: { key: "value" } },
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    });

    const captured = { title: { key: "value" } };
    const review = buildCaptureReview(sidecar, "default", captured);
    const titleDiff = review.diff.find((d) => d.propName === "title");
    expect(titleDiff?.action).toBe("keep");
  });
});

describe("applyCaptureReview — edge cases", () => {
  it("handles scenario not found — returns clone unchanged", () => {
    const sidecar = makeSidecar();
    const review = buildCaptureReview(sidecar, "default", { count: 42 });

    // Apply to nonexistent scenario
    const result = applyCaptureReview(sidecar, "nonexistent", review);
    // Should return a clone with no modifications
    expect(result.scenarios).toHaveLength(1);
    expect(result.scenarios[0].scenarioName).toBe("default");
    expect(result.scenarios[0].props.count).toBeUndefined();
  });

  it("applies updates to existing prop values", () => {
    const sidecar = makeSidecar();
    const review = buildCaptureReview(sidecar, "default", { title: "Updated" });

    const result = applyCaptureReview(sidecar, "default", review);
    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.title).toBe("Updated");
  });

  it("handles many props at once", () => {
    const sidecar = makeSidecar();
    const captured: Record<string, unknown> = {};
    for (let i = 0; i < 50; i++) {
      captured[`prop${i}`] = `value${i}`;
    }
    const review = buildCaptureReview(sidecar, "default", captured);
    const result = applyCaptureReview(sidecar, "default", review);

    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    for (let i = 0; i < 50; i++) {
      expect(scenario.props[`prop${i}`]).toBe(`value${i}`);
    }
  });
});

describe("promoteToDefault — edge cases", () => {
  it("handles scenario not found — returns clone unchanged", () => {
    const sidecar = makeSidecar();
    const result = promoteToDefault(sidecar, "nonexistent", "extra");

    // Should return a clone with no modifications
    expect(result.scenarios).toHaveLength(1);
    const scenario = result.scenarios[0];
    expect(scenario.mockData.extra).toBe("mock-value");
  });

  it("handles empty mockData object", () => {
    const sidecar = makeSidecar({
      scenarios: [
        {
          scenarioName: "default",
          derivedFrom: null,
          priority: "standard",
          description: "Default state",
          conditions: {},
          props: { title: "Hello" },
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        },
      ],
    });

    const result = promoteToDefault(sidecar, "default", "anyProp");
    const scenario = result.scenarios.find((s) => s.scenarioName === "default")!;
    expect(scenario.props.anyProp).toBeUndefined();
    expect(scenario.mockData).toEqual({});
  });
});
