import { describe, expect, it } from "vitest";
import { buildPreviewConfigSource } from "../preview-harness.js";

describe("preview harness config", () => {
  it("does not force a global Inter font override on the preview body", () => {
    const source = buildPreviewConfigSource({
      mainPath: "/workspace/src/main.tsx",
      configDir: "/workspace/.scenario/live-preview",
      cssImports: ["./index.css"],
      providerImports: [],
    });

    expect(source).not.toContain('document.body.style.fontFamily = "Inter, system-ui, sans-serif"');
    expect(source).toContain('document.body.style.background = "var(--bg-primary, #f8fafc)"');
  });

  it("coerces preview-only visibility booleans in generated preview data", async () => {
    const mod = await import("../preview-harness.js");
    const source = mod["buildPreviewDataSource"]({
      componentImportPath: "./Component",
      componentId: "EpodProcessDetailDrawer",
      importMode: "named",
      sidecar: {
        componentId: "EpodProcessDetailDrawer",
        filePath: "src/EpodProcessDetailDrawer.tsx",
        propSchema: {
          open: { type: "boolean" },
          canPreview: { type: "boolean" },
        },
        editableProps: [],
        scenarios: [{
          scenarioName: "Default",
          derivedFrom: null,
          priority: "critical",
          description: "Baseline generated from the component code",
          conditions: { open: false, canPreview: false },
          props: {},
          mockData: {},
          visualChanges: [],
          preserveBehavior: [],
          conditionalLogic: [],
          notes: [],
          status: "draft",
        }],
      },
      scenarioName: "Default",
      sourceText: "export function EpodProcessDetailDrawer(props){ return null; }",
    });

    expect(source).toContain("applyPreviewVisibilityOverrides");
    expect(source).toContain("window.__SCENARIO_PREVIEW_PROPS__");
    expect(source).toContain("data-scenario-preview-root");
  });
});
