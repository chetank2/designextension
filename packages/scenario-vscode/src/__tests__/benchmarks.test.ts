import { describe, it, expect } from "vitest";
import { SourceCache } from "../source-cache.js";
import { computeSchemaHash } from "../schema-hash.js";
import { classifyFidelity } from "../fidelity-contract.js";
import { runStages, type PipelineStage } from "../explorer/pipeline-dag.js";
import type { PropSchema } from "scenario-core";

describe("Performance benchmarks", () => {
  it("SourceCache handles 100 sequential reads under 50ms", async () => {
    const cache = new SourceCache();
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      cache.invalidate(`/fake/path-${i}.tsx`);
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it("computeSchemaHash handles 1000 schemas under 100ms", () => {
    const schema: PropSchema = {
      label: { type: "string", required: true },
      disabled: { type: "boolean" },
      variant: { type: "enum", values: ["primary", "secondary", "tertiary"] },
      size: { type: "enum", values: ["sm", "md", "lg", "xl"] },
      onClick: { type: "function" },
    };

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      computeSchemaHash(schema);
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(100);
  });

  it("classifyFidelity handles 10000 classifications under 50ms", () => {
    const start = performance.now();
    for (let i = 0; i < 10000; i++) {
      classifyFidelity({
        schemaSource: "runtime",
        fidelityScore: 85,
        propSchemaStale: false,
      });
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it("DAG executor handles 50-stage pipeline under 100ms", async () => {
    const stages: PipelineStage[] = [];
    for (let i = 0; i < 50; i++) {
      stages.push({
        name: `stage-${i}`,
        deps: i > 0 ? [`stage-${i - 1}`] : [],
        blocking: true,
        run: async () => {},
      });
    }

    const start = performance.now();
    const result = await runStages(stages);
    const elapsed = performance.now() - start;

    expect(result.completed.length).toBe(50);
    expect(elapsed).toBeLessThan(100);
  });
});
