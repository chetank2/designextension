import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const PIPELINE_FILES = [
  "explorer/registry-builder.ts",
  "isolated-preview.ts",
  "preview-harness.ts",
  "reliability.ts",
];

const SRC_ROOT = path.resolve(__dirname, "..");

describe("SourceCache boundary enforcement", () => {
  for (const file of PIPELINE_FILES) {
    it(`${file} does not use readFile for component source`, () => {
      const source = readFileSync(path.join(SRC_ROOT, file), "utf8");
      const lines = source.split("\n");
      const violations: string[] = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (
          line.includes("readFile(") &&
          !line.includes("loadJsonFile") &&
          !line.includes("readFile(mainPath") &&
          !line.includes('readFile(path.join(input.workspaceRoot, "src"') &&
          !line.includes(".json") &&
          (line.includes("componentPath") ||
           line.includes("componentSource") ||
           line.includes("sourceComponentPath") ||
           line.includes("sourceText"))
        ) {
          violations.push(`Line ${i + 1}: ${line.trim()}`);
        }
      }

      expect(violations).toEqual([]);
    });
  }
});
