import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "..");

describe("propSchema ownership enforcement", () => {
  const FILES_WITH_PROPSCHEMA_PARAM = [
    { file: "isolated-preview.ts", fn: "assessPreviewReadiness", paramName: "propSchema" },
    { file: "preview-harness.ts", fn: "buildPropsExpression", paramName: "propSchema" },
    { file: "preview-harness.ts", fn: "computeDataConfidence", paramName: "propSchema" },
    { file: "capture-bridge.ts", fn: "writeCapturedPropsToScenario", paramName: "propSchema" },
  ];

  for (const { file, fn, paramName } of FILES_WITH_PROPSCHEMA_PARAM) {
    it(`${file}:${fn} accepts explicit ${paramName} param`, () => {
      const source = readFileSync(path.join(SRC, file), "utf8");
      const fnIdx = source.indexOf(`function ${fn}(`);
      expect(fnIdx).toBeGreaterThan(-1);
      const sig = source.slice(fnIdx, fnIdx + 500);
      expect(sig).toContain(paramName);
    });
  }

  it("registry-builder.ts iterates entry.propSchema, not sidecar.propSchema", () => {
    const source = readFileSync(path.join(SRC, "explorer/registry-builder.ts"), "utf8");
    const migrationIdx = source.indexOf("propName in scenario.mockData");
    expect(migrationIdx).toBeGreaterThan(-1);
    const before = source.slice(Math.max(0, migrationIdx - 300), migrationIdx);
    expect(before).toContain("Object.entries(entry.propSchema)");
  });
});

describe("SourceCache hard boundary in render-schema", () => {
  it("render-schema.ts does not have a catch fallback for sourceCache", () => {
    const source = readFileSync(path.join(SRC, "render-schema.ts"), "utf8");
    expect(source).not.toContain("Fall back to letting rich-extract read");
    expect(source).toContain("sourceCache.get(");
  });
});

describe("Policy modules wired into runtime", () => {
  it("component-controller.ts imports classifyFidelity", () => {
    const source = readFileSync(path.join(SRC, "canvas/component-controller.ts"), "utf8");
    expect(source).toContain('from "../fidelity-contract.js"');
    expect(source).toContain("classifyFidelity(");
  });

  it("writeback.ts imports classifyWritebackSafety", () => {
    const source = readFileSync(path.join(SRC, "writeback.ts"), "utf8");
    expect(source).toContain('from "./writeback-safety.js"');
    expect(source).toContain("classifyWritebackSafety(");
  });

  it("writeback-brief.ts includes safetyLabel", () => {
    const source = readFileSync(path.join(SRC, "writeback-brief.ts"), "utf8");
    expect(source).toContain("safetyLabel");
  });
});
