import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const VSCODE_SRC = path.resolve(__dirname, "..");

describe("Phase 1 exit criteria", () => {
  describe("No duplicate source reads in pipeline modules", () => {
    const PIPELINE_MODULES = [
      "explorer/processing-pipeline.ts",
      "explorer/registry-builder.ts",
      "isolated-preview.ts",
      "preview-harness.ts",
      "reliability.ts",
      "render-schema.ts",
    ];

    for (const mod of PIPELINE_MODULES) {
      it(`${mod} uses sourceCache, not direct readFile for component source`, () => {
        const source = readFileSync(path.join(VSCODE_SRC, mod), "utf8");
        const lines = source.split("\n");
        const directReads: string[] = [];

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (
            line.includes("readFile(") &&
            !line.includes("loadJsonFile") &&
            !line.includes("readFile(mainPath") &&
            !line.includes('readFile(path.join(input.workspaceRoot, "src"') &&
            !line.includes(".json") &&
            !line.includes("previewConfig") &&
            (line.includes("componentPath") ||
             line.includes("sourceText") ||
             line.includes("sourceComponentPath") ||
             line.includes("componentSource"))
          ) {
            directReads.push(`Line ${i + 1}: ${line.trim()}`);
          }
        }

        expect(directReads).toEqual([]);
      });
    }
  });

  describe("scanChangedFiles exists for incremental parsing", () => {
    it("scanner.ts exports scanChangedFiles", () => {
      const source = readFileSync(path.join(VSCODE_SRC, "scanner.ts"), "utf8");
      expect(source).toContain("export async function scanChangedFiles");
    });

    it("incrementalRun uses scanChangedFiles, not scanWorkspaceComponents", () => {
      const source = readFileSync(
        path.join(VSCODE_SRC, "explorer/processing-pipeline.ts"),
        "utf8",
      );

      const startIdx = source.indexOf("async incrementalRun");
      const methodBody = source.slice(startIdx, startIdx + 2000);

      expect(methodBody).toContain("scanChangedFiles");
      expect(methodBody).not.toContain("scanWorkspaceComponents");
    });
  });

  describe("Registry is the canonical propSchema owner", () => {
    it("processComponent iterates over entry.propSchema, not sidecar.propSchema", () => {
      const source = readFileSync(
        path.join(VSCODE_SRC, "explorer/processing-pipeline.ts"),
        "utf8",
      );

      const staleIdx = source.indexOf("isSchemaStale");
      const afterStale = source.slice(staleIdx);
      const forOfMatch = afterStale.match(
        /for\s*\(\s*const\s*\[propName.*?\]\s*of\s*Object\.entries\((\w+)\.propSchema\)/,
      );

      expect(forOfMatch).not.toBeNull();
      expect(forOfMatch![1]).toBe("entry");
    });
  });
});
