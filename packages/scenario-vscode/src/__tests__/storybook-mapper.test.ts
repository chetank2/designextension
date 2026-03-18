import { describe, it, expect } from "vitest";
import { mapStoriesToSidecar, storyNameToKebab } from "../storybook/mapper.js";
import type { StorybookMeta, StoryDefinition } from "../storybook/parser.js";
import type { ComponentScenarioFile, ComponentScenario } from "scenario-core";

function makeMeta(overrides: Partial<StorybookMeta> = {}): StorybookMeta {
  return {
    componentId: "Button",
    title: "Components/Button",
    defaultArgs: {},
    argTypes: {},
    sourceFile: "Button.stories.tsx",
    ...overrides,
  };
}

function makeStory(overrides: Partial<StoryDefinition> = {}): StoryDefinition {
  return {
    storyName: "Primary",
    componentId: "Button",
    args: {},
    sourceFile: "Button.stories.tsx",
    ...overrides,
  };
}

function makeScenario(overrides: Partial<ComponentScenario> = {}): ComponentScenario {
  return {
    scenarioName: "primary",
    derivedFrom: null,
    priority: "critical",
    description: "Existing description",
    conditions: { isActive: true },
    props: { variant: "old" },
    mockData: {},
    visualChanges: [],
    preserveBehavior: [],
    conditionalLogic: [],
    notes: [],
    status: "approved",
    ...overrides,
  };
}

function makeSidecar(overrides: Partial<ComponentScenarioFile> = {}): ComponentScenarioFile {
  return {
    componentId: "Button",
    filePath: "src/components/Button.tsx",
    propSchema: {},
    editableProps: [],
    scenarios: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// storyNameToKebab
// ---------------------------------------------------------------------------
describe("storyNameToKebab", () => {
  it("converts PascalCase to kebab-case", () => {
    expect(storyNameToKebab("Primary")).toBe("primary");
    expect(storyNameToKebab("WithImage")).toBe("with-image");
    expect(storyNameToKebab("LargeOutlined")).toBe("large-outlined");
  });

  it("handles consecutive uppercase letters", () => {
    expect(storyNameToKebab("HTMLInput")).toBe("html-input");
  });

  it("handles single word", () => {
    expect(storyNameToKebab("Default")).toBe("default");
  });
});

// ---------------------------------------------------------------------------
// mapStoriesToSidecar
// ---------------------------------------------------------------------------
describe("mapStoriesToSidecar", () => {
  it("maps stories to new sidecar with correct kebab-case scenario names", () => {
    const meta = makeMeta();
    const stories = [
      makeStory({ storyName: "Primary", args: { variant: "primary" } }),
      makeStory({ storyName: "WithIcon", args: { icon: "star" } }),
    ];

    const result = mapStoriesToSidecar(meta, stories);
    expect(result.componentId).toBe("Button");
    expect(result.scenarios).toHaveLength(2);
    expect(result.scenarios[0].scenarioName).toBe("primary");
    expect(result.scenarios[1].scenarioName).toBe("with-icon");
  });

  it("merges story args with default args (story overrides)", () => {
    const meta = makeMeta({
      defaultArgs: { size: "md", variant: "default" },
    });
    const stories = [
      makeStory({ storyName: "Large", args: { size: "lg" } }),
    ];

    const result = mapStoriesToSidecar(meta, stories);
    // Default args are merged, story args override
    expect(result.scenarios[0].props).toEqual({
      size: "lg",
      variant: "default",
    });
  });

  it("preserves existing sidecar descriptions when merging", () => {
    const meta = makeMeta();
    const stories = [
      makeStory({ storyName: "Primary", args: { variant: "primary" } }),
    ];
    const existingSidecar = makeSidecar({
      scenarios: [
        makeScenario({
          scenarioName: "primary",
          description: "Custom description from team",
          priority: "critical",
          conditions: { isActive: true },
        }),
      ],
    });

    const result = mapStoriesToSidecar(meta, stories, existingSidecar);
    expect(result.scenarios[0].description).toBe("Custom description from team");
    expect(result.scenarios[0].priority).toBe("critical");
    expect(result.scenarios[0].conditions).toEqual({ isActive: true });
  });

  it("story args override existing props", () => {
    const meta = makeMeta();
    const stories = [
      makeStory({ storyName: "Primary", args: { variant: "primary", size: "lg" } }),
    ];
    const existingSidecar = makeSidecar({
      scenarios: [
        makeScenario({
          scenarioName: "primary",
          props: { variant: "old-value", color: "blue" },
        }),
      ],
    });

    const result = mapStoriesToSidecar(meta, stories, existingSidecar);
    // Story args replace props entirely (story args take priority)
    expect(result.scenarios[0].props).toEqual({ variant: "primary", size: "lg" });
  });

  it("argTypes options map to propSchema enum values", () => {
    const meta = makeMeta({
      argTypes: {
        variant: {
          control: "select",
          options: ["primary", "secondary", "ghost"],
        },
        size: {
          control: "radio",
          options: ["sm", "md", "lg"],
        },
      },
    });
    const stories = [
      makeStory({ storyName: "Primary", args: { variant: "primary" } }),
    ];

    const result = mapStoriesToSidecar(meta, stories);
    expect(result.propSchema.variant).toEqual({
      type: "enum",
      values: ["primary", "secondary", "ghost"],
      required: undefined,
    });
    expect(result.propSchema.size).toEqual({
      type: "enum",
      values: ["sm", "md", "lg"],
      required: undefined,
    });
  });

  it("preserves existing scenarios that do not match any story", () => {
    const meta = makeMeta();
    const stories = [
      makeStory({ storyName: "Primary", args: { variant: "primary" } }),
    ];
    const existingSidecar = makeSidecar({
      scenarios: [
        makeScenario({ scenarioName: "custom-edge-case", description: "Edge case" }),
      ],
    });

    const result = mapStoriesToSidecar(meta, stories, existingSidecar);
    expect(result.scenarios).toHaveLength(2);
    expect(result.scenarios[0].scenarioName).toBe("primary");
    expect(result.scenarios[1].scenarioName).toBe("custom-edge-case");
  });

  it("sets status to approved for story-derived scenarios", () => {
    const meta = makeMeta();
    const stories = [
      makeStory({ storyName: "Default", args: {} }),
    ];

    const result = mapStoriesToSidecar(meta, stories);
    expect(result.scenarios[0].status).toBe("approved");
  });

  it("preserves existing propSchema when merging with argTypes", () => {
    const meta = makeMeta({
      argTypes: {
        variant: { control: "select", options: ["a", "b"] },
      },
    });
    const stories = [makeStory({ storyName: "Default", args: {} })];
    const existingSidecar = makeSidecar({
      propSchema: {
        label: { type: "string", required: true },
      },
    });

    const result = mapStoriesToSidecar(meta, stories, existingSidecar);
    expect(result.propSchema.label).toEqual({ type: "string", required: true });
    expect(result.propSchema.variant).toEqual({
      type: "enum",
      values: ["a", "b"],
      required: undefined,
    });
  });
});
