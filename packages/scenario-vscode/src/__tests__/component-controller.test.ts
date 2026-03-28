import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", async () => import("./__mocks__/vscode.js"));
vi.mock("../render-schema.js", () => ({
  generateRenderSchemaFromSidecar: vi.fn(),
}));
vi.mock("../runtime-capture.js", () => ({
  loadRuntimeCaptureArtifact: vi.fn(),
  loadRuntimeCaptureErrorArtifact: vi.fn(),
  mapRuntimeCaptureToUISchema: vi.fn(),
  saveRuntimeCaptureErrorArtifact: vi.fn(),
}));

import { generateRenderSchemaFromSidecar } from "../render-schema.js";
import {
  loadRuntimeCaptureArtifact,
  loadRuntimeCaptureErrorArtifact,
  mapRuntimeCaptureToUISchema,
} from "../runtime-capture.js";
import { buildComponentCanvasVariants } from "../canvas.js";

const sourceSchema = {
  version: "0.1" as const,
  componentId: "Card",
  sourceFile: "src/Card.tsx",
  scenarioName: "default",
  root: { id: "root", type: "frame" as const, children: [] },
};

const runtimeSchema = {
  version: "0.1" as const,
  componentId: "Card",
  sourceFile: "src/Card.tsx",
  scenarioName: "default",
  root: { id: "runtime-root", type: "frame" as const, children: [] },
  meta: {
    schemaSource: "runtime" as const,
    fidelityScore: 91,
    fidelityWarnings: [],
  },
};

describe("buildComponentCanvasVariants", () => {
  beforeEach(() => {
    vi.mocked(generateRenderSchemaFromSidecar).mockResolvedValue(sourceSchema as never);
    vi.mocked(loadRuntimeCaptureArtifact).mockResolvedValue(undefined);
    vi.mocked(loadRuntimeCaptureErrorArtifact).mockResolvedValue(undefined);
    vi.mocked(mapRuntimeCaptureToUISchema).mockReturnValue(runtimeSchema as never);
  });

  it("falls back to source-derived schema when no runtime artifact exists", async () => {
    const result = await buildComponentCanvasVariants(
      "/workspace",
      "/workspace/.scenario/sidecars/Card.scenario.json",
      {
        componentId: "Card",
        filePath: "src/Card.tsx",
        propSchema: {},
        scenarios: [{ scenarioName: "default", description: "", conditions: {}, props: {}, mockData: {}, visualChanges: [], preserveBehavior: [], conditionalLogic: [], notes: [], status: "approved" }],
      } as never,
      false,
    );

    expect(result.variants[0]?.schema.root.id).toBe("root");
    expect(result.variants[0]?.schemaSource).toBe("source-fallback");
  });

  it("prefers runtime capture schema when artifact exists", async () => {
    vi.mocked(loadRuntimeCaptureArtifact).mockResolvedValue({
      generatedAt: "2026-03-21T00:00:00.000Z",
      componentId: "Card",
      scenarioName: "default",
      root: { id: "capture-root", tagName: "div", rect: { x: 0, y: 0, width: 100, height: 20 }, styles: {}, children: [] },
    } as never);

    const result = await buildComponentCanvasVariants(
      "/workspace",
      "/workspace/.scenario/sidecars/Card.scenario.json",
      {
        componentId: "Card",
        filePath: "src/Card.tsx",
        propSchema: {},
        scenarios: [{ scenarioName: "default", description: "", conditions: {}, props: {}, mockData: {}, visualChanges: [], preserveBehavior: [], conditionalLogic: [], notes: [], status: "approved" }],
      } as never,
      false,
    );

    expect(result.variants[0]?.schema.root.id).toBe("runtime-root");
    expect(result.variants[0]?.schemaSource).toBe("runtime");
    expect(result.variants[0]?.fidelityScore).toBe(91);
  });

  it("loads persisted runtime capture failures into variant state", async () => {
    vi.mocked(loadRuntimeCaptureErrorArtifact).mockResolvedValue({
      generatedAt: "2026-03-22T10:00:00.000Z",
      componentId: "Card",
      scenarioName: "default",
      failure: "capture-timeout",
      message: "Runtime capture timed out.",
    } as never);

    const result = await buildComponentCanvasVariants(
      "/workspace",
      "/workspace/.scenario/sidecars/Card.scenario.json",
      {
        componentId: "Card",
        filePath: "src/Card.tsx",
        propSchema: {},
        scenarios: [{ scenarioName: "default", description: "", conditions: {}, props: {}, mockData: {}, visualChanges: [], preserveBehavior: [], conditionalLogic: [], notes: [], status: "approved" }],
      } as never,
      false,
    );

    expect(result.variants[0]?.runtimeState).toBe("failed");
    expect(result.variants[0]?.captureError).toBe("Runtime capture timed out.");
    expect(result.variants[0]?.lastCaptureAt).toBe("2026-03-22T10:00:00.000Z");
  });
});
