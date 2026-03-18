import { describe, expect, it } from "vitest";
import { createScenarioFile } from "../src/schema.js";

describe("createScenarioFile", () => {
  it("creates an empty scenario file", () => {
    const file = createScenarioFile({
      componentId: "JourneyStatusPanel",
      filePath: "src/components/panels/JourneyStatusPanel.tsx",
      figmaComponentId: "123:456",
      propSchema: {
        status: { type: "enum", required: true, values: ["onTime", "delayed"] },
      },
      editableProps: ["status"],
    });

    expect(file).toEqual({
      componentId: "JourneyStatusPanel",
      filePath: "src/components/panels/JourneyStatusPanel.tsx",
      figmaComponentId: "123:456",
      propSchema: {
        status: { type: "enum", required: true, values: ["onTime", "delayed"] },
      },
      editableProps: ["status"],
      scenarios: [],
    });
  });
});
