import { describe, it, expect } from "vitest";
import { ProcessingPipeline } from "../explorer/processing-pipeline.js";

describe("ProcessingPipeline.incrementalRun", () => {
  it("has an incrementalRun method that accepts changed file paths", () => {
    const pipeline = new ProcessingPipeline();
    expect(typeof pipeline.incrementalRun).toBe("function");
  });
});
