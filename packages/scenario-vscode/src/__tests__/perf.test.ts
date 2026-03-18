import { describe, it, expect, vi } from "vitest";
import { markStart, markEnd, measure, getTimings } from "../perf.js";

describe("perf", () => {
  it("markStart/markEnd returns correct timing shape", () => {
    markStart("test-label");
    const result = markEnd("test-label");
    expect(result).toBeDefined();
    expect(result!.label).toBe("test-label");
    expect(typeof result!.durationMs).toBe("number");
    expect(result!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("markEnd returns undefined for unknown labels", () => {
    const result = markEnd("never-started");
    expect(result).toBeUndefined();
  });

  it("markEnd cleans up the timing entry", () => {
    markStart("cleanup-test");
    markEnd("cleanup-test");
    const result = markEnd("cleanup-test");
    expect(result).toBeUndefined();
  });

  it("measure works with sync functions", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = measure("sync-test", () => 42);
    expect(result).toBe(42);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[scenario-perf] sync-test:"));
    spy.mockRestore();
  });

  it("measure works with async functions", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await measure("async-test", async () => "hello");
    expect(result).toBe("hello");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[scenario-perf] async-test:"));
    spy.mockRestore();
  });

  it("getTimings returns pending timings", () => {
    markStart("pending-a");
    markStart("pending-b");
    const pending = getTimings();
    expect(pending.has("pending-a")).toBe(true);
    expect(pending.has("pending-b")).toBe(true);
    expect(typeof pending.get("pending-a")).toBe("number");
    // Clean up
    markEnd("pending-a");
    markEnd("pending-b");
  });

  it("getTimings returns a copy, not the internal map", () => {
    markStart("copy-test");
    const pending = getTimings();
    pending.delete("copy-test");
    const pendingAgain = getTimings();
    expect(pendingAgain.has("copy-test")).toBe(true);
    // Clean up
    markEnd("copy-test");
  });
});
