import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock vscode
vi.mock("vscode", () => ({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: "/mock-workspace" } }],
    findFiles: vi.fn().mockResolvedValue([]),
  },
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));

// Mock fs operations
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn().mockResolvedValue("export function Button() { return null; }"),
  stat: vi.fn().mockResolvedValue({ mtimeMs: 1000 }),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  access: vi.fn(),
}));

import { scanChangedFiles } from "../scanner.js";
import type { ComponentRegistryFile } from "../types.js";

describe("scanChangedFiles", () => {
  const baseRegistry: ComponentRegistryFile = {
    generatedAt: "2026-01-01T00:00:00Z",
    workspaceRoot: "/mock-workspace",
    components: [
      {
        componentId: "Button",
        exportName: "Button",
        filePath: "src/Button.tsx",
        propsTypeName: "ButtonProps",
        propSchema: { label: { type: "string", required: true } },
        propSchemaStatus: "resolved",
        editableProps: ["label"],
        variantDrivers: [],
        requiredProps: ["label"],
        optionalProps: [],
        warnings: [],
      },
      {
        componentId: "Card",
        exportName: "Card",
        filePath: "src/Card.tsx",
        propsTypeName: "CardProps",
        propSchema: {},
        propSchemaStatus: "resolved",
        editableProps: [],
        variantDrivers: [],
        requiredProps: [],
        optionalProps: [],
        warnings: [],
      },
    ],
  };

  it("returns existing registry when changedFiles is empty", async () => {
    const result = await scanChangedFiles([], baseRegistry);
    expect(result.components).toHaveLength(2);
    expect(result.components[0].componentId).toBe("Button");
  });

  it("preserves unaffected components from existing registry", async () => {
    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    const card = result.components.find((c) => c.componentId === "Card");
    expect(card).toBeDefined();
    expect(card!.filePath).toBe("src/Card.tsx");
  });

  it("removes components from deleted files", async () => {
    const { stat } = await import("node:fs/promises");
    (stat as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("ENOENT"));

    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    const button = result.components.find((c) => c.componentId === "Button");
    expect(button).toBeUndefined();
    expect(result.components.find((c) => c.componentId === "Card")).toBeDefined();
  });

  it("updates generatedAt timestamp", async () => {
    const result = await scanChangedFiles(
      ["/mock-workspace/src/Button.tsx"],
      baseRegistry,
    );
    expect(result.generatedAt).not.toBe(baseRegistry.generatedAt);
  });
});
