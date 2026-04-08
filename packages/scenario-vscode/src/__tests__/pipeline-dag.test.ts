import { describe, it, expect } from "vitest";
import { runStages, type PipelineStage } from "../explorer/pipeline-dag.js";

describe("runStages", () => {
  it("runs stages in dependency order", async () => {
    const order: string[] = [];
    const stages: PipelineStage[] = [
      { name: "a", deps: [], blocking: true, run: async () => { order.push("a"); } },
      { name: "b", deps: ["a"], blocking: true, run: async () => { order.push("b"); } },
      { name: "c", deps: ["b"], blocking: true, run: async () => { order.push("c"); } },
    ];
    const result = await runStages(stages);
    expect(order).toEqual(["a", "b", "c"]);
    expect(result.completed).toEqual(["a", "b", "c"]);
    expect(result.failed).toEqual([]);
  });

  it("runs independent stages concurrently", async () => {
    const running = new Set<string>();
    let maxConcurrent = 0;
    const stages: PipelineStage[] = [
      {
        name: "a", deps: [], blocking: true,
        run: async () => {
          running.add("a");
          maxConcurrent = Math.max(maxConcurrent, running.size);
          await new Promise((r) => setTimeout(r, 50));
          running.delete("a");
        },
      },
      {
        name: "b", deps: [], blocking: true,
        run: async () => {
          running.add("b");
          maxConcurrent = Math.max(maxConcurrent, running.size);
          await new Promise((r) => setTimeout(r, 50));
          running.delete("b");
        },
      },
      { name: "c", deps: ["a", "b"], blocking: true, run: async () => {} },
    ];
    await runStages(stages);
    expect(maxConcurrent).toBe(2);
  });

  it("does not await background stages", async () => {
    const order: string[] = [];
    const stages: PipelineStage[] = [
      { name: "main", deps: [], blocking: true, run: async () => { order.push("main"); } },
      {
        name: "cleanup", deps: ["main"], blocking: false,
        run: async () => {
          await new Promise((r) => setTimeout(r, 50));
          order.push("cleanup");
        },
      },
    ];
    const result = await runStages(stages);
    expect(result.completed).toContain("main");
    expect(order).toContain("main");
  });

  it("reports failed stages without blocking siblings", async () => {
    const order: string[] = [];
    const stages: PipelineStage[] = [
      { name: "a", deps: [], blocking: true, run: async () => { order.push("a"); } },
      { name: "b-fails", deps: ["a"], blocking: true, run: async () => { throw new Error("b broke"); } },
      { name: "c", deps: ["a"], blocking: true, run: async () => { order.push("c"); } },
    ];
    const result = await runStages(stages);
    expect(result.completed).toContain("a");
    expect(result.completed).toContain("c");
    expect(result.failed).toContain("b-fails");
  });

  it("skips stages whose dependencies failed", async () => {
    const order: string[] = [];
    const stages: PipelineStage[] = [
      { name: "a-fails", deps: [], blocking: true, run: async () => { throw new Error("a broke"); } },
      { name: "b", deps: ["a-fails"], blocking: true, run: async () => { order.push("b"); } },
    ];
    const result = await runStages(stages);
    expect(result.failed).toContain("a-fails");
    expect(result.skipped).toContain("b");
    expect(order).toEqual([]);
  });

  it("returns timing for each stage", async () => {
    const stages: PipelineStage[] = [
      { name: "fast", deps: [], blocking: true, run: async () => {} },
    ];
    const result = await runStages(stages);
    expect(result.timings.has("fast")).toBe(true);
    expect(typeof result.timings.get("fast")).toBe("number");
  });

  it("respects cancellation token", async () => {
    const order: string[] = [];
    let cancelled = false;
    const stages: PipelineStage[] = [
      {
        name: "a", deps: [], blocking: true,
        run: async () => { order.push("a"); cancelled = true; },
      },
      { name: "b", deps: ["a"], blocking: true, run: async () => { order.push("b"); } },
    ];
    const result = await runStages(stages, () => cancelled);
    expect(result.completed).toContain("a");
    expect(result.skipped).toContain("b");
  });
});
