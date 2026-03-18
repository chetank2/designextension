import { describe, it, expect, vi } from "vitest";

// Mock the framework adapter module before importing explorer functions
vi.mock("../adapters/framework/index.js", () => ({
  getFrameworkAdapter: () => undefined,
}));

import {
  startCase,
  inferModuleInfo,
  inferDataSourceAndConfidence,
  isProviderOrWrapper,
  classifyRegistryEntry,
  formatScenarioNodeLabel,
  groupPreviewStates,
} from "../explorer.js";
import type { ComponentRegistryEntry, PreviewStateEntry } from "../types.js";
import type { ComponentScenario } from "scenario-core";

// ---------------------------------------------------------------------------
// Helper to build a minimal ComponentRegistryEntry
// ---------------------------------------------------------------------------
function makeEntry(
  overrides: Partial<ComponentRegistryEntry> = {},
): ComponentRegistryEntry {
  return {
    componentId: "MyComponent",
    exportName: "MyComponent",
    filePath: "src/components/MyComponent.tsx",
    propsTypeName: "MyComponentProps",
    propSchema: {},
    propSchemaStatus: "resolved",
    editableProps: [],
    variantDrivers: [],
    requiredProps: [],
    optionalProps: [],
    warnings: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helper to build a minimal ComponentScenario
// ---------------------------------------------------------------------------
function makeScenario(
  overrides: Partial<ComponentScenario> = {},
): ComponentScenario {
  return {
    scenarioName: "default",
    derivedFrom: null,
    priority: "critical",
    description: "Default scenario",
    conditions: {},
    props: {},
    mockData: {},
    visualChanges: [],
    preserveBehavior: [],
    conditionalLogic: [],
    notes: [],
    status: "approved",
    ...overrides,
  };
}

function makeState(overrides: Partial<PreviewStateEntry> = {}): PreviewStateEntry {
  return {
    scenarioName: overrides.scenarioName ?? "default",
    description: overrides.description ?? "",
    sidecarPath: overrides.sidecarPath ?? "",
    warnings: overrides.warnings ?? 0,
    schemaStatus: overrides.schemaStatus ?? "pending",
    previewStatus: overrides.previewStatus ?? "ready",
    ...overrides,
  };
}

// ===========================================================================
// startCase
// ===========================================================================
describe("startCase", () => {
  it("converts camelCase to Title Case", () => {
    expect(startCase("myComponent")).toBe("My Component");
  });

  it("converts kebab-case to Title Case", () => {
    expect(startCase("my-component")).toBe("My Component");
  });

  it("converts snake_case to Title Case", () => {
    expect(startCase("my_component")).toBe("My Component");
  });

  it("handles single word", () => {
    expect(startCase("dashboard")).toBe("Dashboard");
  });

  it("handles already spaced string", () => {
    expect(startCase("some value")).toBe("Some Value");
  });

  it("handles PascalCase", () => {
    expect(startCase("MyComponent")).toBe("My Component");
  });
});

// ===========================================================================
// inferModuleInfo
// ===========================================================================
describe("inferModuleInfo", () => {
  it("extracts module from src/modules/<name> pattern", () => {
    const info = inferModuleInfo("src/modules/dashboard/components/Chart.tsx");
    expect(info.moduleId).toBe("dashboard");
    expect(info.moduleLabel).toBe("Dashboard");
    expect(info.sourceRoot).toBe("src/modules/dashboard");
  });

  it("falls back to segment after src/ when no modules dir", () => {
    const info = inferModuleInfo("src/components/Button.tsx");
    expect(info.moduleId).toBe("components");
    expect(info.moduleLabel).toBe("Components");
    expect(info.sourceRoot).toBe("src/components");
  });

  it("handles deeply nested module paths", () => {
    const info = inferModuleInfo(
      "packages/app/src/modules/auth/views/LoginForm.tsx",
    );
    expect(info.moduleId).toBe("auth");
    expect(info.moduleLabel).toBe("Auth");
    expect(info.sourceRoot).toBe("src/modules/auth");
  });

  it("handles Windows-style backslashes by normalizing them", () => {
    const info = inferModuleInfo(
      "src\\modules\\settings\\SettingsPanel.tsx",
    );
    expect(info.moduleId).toBe("settings");
    expect(info.moduleLabel).toBe("Settings");
    expect(info.sourceRoot).toBe("src/modules/settings");
  });

  it("falls back to parent directory when no src segment exists", () => {
    const info = inferModuleInfo("lib/Button.tsx");
    expect(info.moduleId).toBe("lib");
  });
});

// ===========================================================================
// inferDataSourceAndConfidence
// ===========================================================================
describe("inferDataSourceAndConfidence", () => {
  it("returns defined/explicit when props exist and status is not draft", () => {
    const result = inferDataSourceAndConfidence(
      makeScenario({ props: { title: "Hello" }, status: "approved" }),
    );
    expect(result.dataSource).toBe("defined");
    expect(result.dataConfidence).toBe("explicit");
  });

  it("returns captured/captured when mockData exists but no explicit props", () => {
    const result = inferDataSourceAndConfidence(
      makeScenario({ mockData: { user: { name: "Jane" } }, props: {} }),
    );
    expect(result.dataSource).toBe("captured");
    expect(result.dataConfidence).toBe("captured");
  });

  it("returns inferred/inferred for draft status with props", () => {
    const result = inferDataSourceAndConfidence(
      makeScenario({
        props: { title: "Draft title" },
        status: "draft",
      }),
    );
    expect(result.dataSource).toBe("inferred");
    expect(result.dataConfidence).toBe("inferred");
  });

  it("returns inferred/stubbed when no props or mockData", () => {
    const result = inferDataSourceAndConfidence(
      makeScenario({ props: {}, mockData: {}, conditions: {} }),
    );
    expect(result.dataSource).toBe("inferred");
    expect(result.dataConfidence).toBe("stubbed");
  });

  it("considers conditions as explicit props", () => {
    const result = inferDataSourceAndConfidence(
      makeScenario({
        conditions: { isLoggedIn: true },
        props: {},
        status: "approved",
      }),
    );
    expect(result.dataSource).toBe("defined");
    expect(result.dataConfidence).toBe("explicit");
  });
});

// ===========================================================================
// isProviderOrWrapper
// ===========================================================================
describe("isProviderOrWrapper", () => {
  it("returns true for components ending in Provider", () => {
    expect(isProviderOrWrapper(makeEntry({ componentId: "ThemeProvider" }))).toBe(true);
  });

  it("returns true when only prop is children (optional)", () => {
    expect(
      isProviderOrWrapper(
        makeEntry({
          propSchema: { children: { type: "unknown", required: false } },
        }),
      ),
    ).toBe(true);
  });

  it("returns true when only required prop is children", () => {
    expect(
      isProviderOrWrapper(
        makeEntry({
          propSchema: {
            children: { type: "unknown", required: true },
            className: { type: "string", required: false },
          },
        }),
      ),
    ).toBe(true);
  });

  it("returns true when required props are children + theme", () => {
    expect(
      isProviderOrWrapper(
        makeEntry({
          propSchema: {
            children: { type: "unknown", required: true },
            theme: { type: "object", required: true },
          },
        }),
      ),
    ).toBe(true);
  });

  it("returns false for a visual component with required props", () => {
    expect(
      isProviderOrWrapper(
        makeEntry({
          componentId: "Button",
          propSchema: {
            label: { type: "string", required: true },
            onClick: { type: "unknown", required: true },
          },
        }),
      ),
    ).toBe(false);
  });

  it("returns true for empty propSchema (no required non-children props)", () => {
    expect(isProviderOrWrapper(makeEntry({ propSchema: {} }))).toBe(true);
  });

  it("returns false for unresolved empty propSchema entries", () => {
    expect(
      isProviderOrWrapper(
        makeEntry({
          propSchema: {},
          propSchemaStatus: "unresolved",
        }),
      ),
    ).toBe(false);
  });
});

describe("formatScenarioNodeLabel", () => {
  it("prefers variantLabel when technical labels are off", () => {
    const label = formatScenarioNodeLabel(
      makeState({ scenarioName: "primary", variantLabel: "Primary" }),
      false,
    );
    expect(label).toBe("Primary");
  });

  it("falls back to scenarioName when technical labels are on", () => {
    const label = formatScenarioNodeLabel(
      makeState({ scenarioName: "primary" }),
      true,
    );
    expect(label).toBe("primary");
  });
});

describe("groupPreviewStates", () => {
  it("groups variants by variantGroup and orders base before states and breakpoints", () => {
    const base = makeState({ scenarioName: "Primary", variantGroup: "Button" });
    const hover = makeState({ scenarioName: "PrimaryHover", variantGroup: "Button", interactionState: "hover" });
    const tablet = makeState({ scenarioName: "PrimaryTablet", variantGroup: "Button", breakpoint: "Tablet" });

    const { groups } = groupPreviewStates([hover, tablet, base]);
    expect(groups).toHaveLength(1);
    expect(groups[0].scenarios.map((s) => s.scenarioName)).toEqual(["Primary", "PrimaryHover", "PrimaryTablet"]);
  });

  it("leaves scenarios without metadata ungrouped", () => {
    const ungrouped = [
      makeState({ scenarioName: "solo" }),
      makeState({ scenarioName: "solo2", interactionState: "active" }),
    ];
    const { groups, ungrouped: result } = groupPreviewStates(ungrouped);
    expect(groups).toHaveLength(0);
    expect(result.map((s) => s.scenarioName)).toEqual(["solo", "solo2"]);
  });
});

// ===========================================================================
// classifyRegistryEntry (without sourceText — skips adapter path)
// ===========================================================================
describe("classifyRegistryEntry", () => {
  it("returns 'provider' for entries ending in Provider", () => {
    expect(classifyRegistryEntry(makeEntry({ componentId: "AuthProvider" }))).toBe("provider");
  });

  it("returns 'wrapper' when only prop is optional children", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "Container",
          propSchema: { children: { type: "unknown", required: false } },
        }),
      ),
    ).toBe("wrapper");
  });

  it("returns 'wrapper' when only required prop is children", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "Card",
          propSchema: {
            children: { type: "unknown", required: true },
            className: { type: "string", required: false },
          },
        }),
      ),
    ).toBe("wrapper");
  });

  it("returns 'layout-shell' for Layout component names", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "AppLayout",
          propSchema: { children: { type: "unknown", required: true }, sidebar: { type: "unknown", required: true } },
        }),
      ),
    ).toBe("layout-shell");
  });

  it("returns 'visual-component' for unresolved empty propSchema entries", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "Widget",
          propSchema: {},
          propSchemaStatus: "unresolved",
        }),
      ),
    ).toBe("visual-component");
  });

  it("returns 'layout-shell' for components ending in Shell", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "DashboardShell",
          propSchema: { nav: { type: "unknown", required: true } },
        }),
      ),
    ).toBe("layout-shell");
  });

  it("returns 'wrapper' for entries with no props (no required non-children props)", () => {
    expect(
      classifyRegistryEntry(makeEntry({ componentId: "Divider", propSchema: {} })),
    ).toBe("wrapper");
  });

  it("returns 'visual-component' for normal components", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "Button",
          propSchema: {
            label: { type: "string", required: true },
            variant: { type: "string", required: false },
          },
        }),
      ),
    ).toBe("visual-component");
  });

  it("returns 'wrapper' for empty propSchema (not 'non-previewable')", () => {
    const result = classifyRegistryEntry(makeEntry({ componentId: "Spacer", propSchema: {} }));
    expect(result).toBe("wrapper");
    expect(result).not.toBe("non-previewable");
  });

  it("returns 'provider' for ThemeProvider regardless of props", () => {
    expect(
      classifyRegistryEntry(
        makeEntry({
          componentId: "ThemeProvider",
          propSchema: {
            theme: { type: "object", required: true },
            children: { type: "unknown", required: true },
          },
        }),
      ),
    ).toBe("provider");
  });
});

// ===========================================================================
// Explorer filtering behaviour
// ===========================================================================
describe("explorer filtering", () => {
  function isVisible(kind: string | undefined): boolean {
    return kind === "visual-component" || kind === "layout-shell" || !kind;
  }

  it("visual components pass the default filter", () => {
    const kinds = ["visual-component", "layout-shell", "provider", "wrapper", undefined];
    const filtered = kinds.filter(isVisible);
    expect(filtered).toHaveLength(3);
    expect(filtered).toEqual(["visual-component", "layout-shell", undefined]);
  });

  it("showInfrastructure=true returns all components", () => {
    const showInfrastructure = true;
    const kinds = ["visual-component", "provider", "wrapper"];
    const filtered = showInfrastructure ? kinds : kinds.filter(isVisible);
    expect(filtered).toHaveLength(3);
  });

  it("showInfrastructure=false hides providers and wrappers", () => {
    const showInfrastructure = false;
    const kinds = ["visual-component", "provider", "wrapper", "hook-adjacent"];
    const filtered = showInfrastructure ? kinds : kinds.filter(isVisible);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toBe("visual-component");
  });
});
