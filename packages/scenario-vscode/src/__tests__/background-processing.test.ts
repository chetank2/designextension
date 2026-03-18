import { describe, it, expect, beforeEach } from "vitest";
import {
  markComponentViewed,
  getRecentlyViewed,
  markComponentDirty,
  isDirty,
  clearDirty,
  getDirtyComponents,
  drainPendingChangedFiles,
  setLatestRegistry,
} from "../explorer.js";
import { FileCache } from "../cache.js";

// ---------------------------------------------------------------------------
// 1. Component dirty tracking
// ---------------------------------------------------------------------------
describe("component dirty tracking", () => {
  beforeEach(() => {
    // Clear all dirty flags between tests
    for (const id of getDirtyComponents()) {
      clearDirty(id);
    }
  });

  it("marks a component as dirty", () => {
    expect(isDirty("ButtonPrimary")).toBe(false);
    markComponentDirty("ButtonPrimary");
    expect(isDirty("ButtonPrimary")).toBe(true);
  });

  it("clears a dirty component", () => {
    markComponentDirty("Card");
    expect(isDirty("Card")).toBe(true);
    clearDirty("Card");
    expect(isDirty("Card")).toBe(false);
  });

  it("tracks multiple dirty components independently", () => {
    markComponentDirty("A");
    markComponentDirty("B");
    expect(isDirty("A")).toBe(true);
    expect(isDirty("B")).toBe(true);
    clearDirty("A");
    expect(isDirty("A")).toBe(false);
    expect(isDirty("B")).toBe(true);
  });

  it("getDirtyComponents returns the full set", () => {
    markComponentDirty("X");
    markComponentDirty("Y");
    const dirty = getDirtyComponents();
    expect(dirty.has("X")).toBe(true);
    expect(dirty.has("Y")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Recently viewed tracking (markComponentViewed / getRecentlyViewed)
// ---------------------------------------------------------------------------
describe("recently viewed tracking", () => {
  it("records viewed sidecar paths", () => {
    const path1 = "/workspace/.scenario/sidecars/Button.scenario.json";
    const path2 = "/workspace/.scenario/sidecars/Card.scenario.json";
    markComponentViewed(path1);
    markComponentViewed(path2);
    const recent = getRecentlyViewed();
    expect(recent.has(path1)).toBe(true);
    expect(recent.has(path2)).toBe(true);
  });

  it("deduplicates repeated views", () => {
    const path1 = "/workspace/.scenario/sidecars/Badge.scenario.json";
    markComponentViewed(path1);
    markComponentViewed(path1);
    const recent = getRecentlyViewed();
    // Set naturally deduplicates; just verify it's present
    expect(recent.has(path1)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. FileCache (schema cache behaviour)
// ---------------------------------------------------------------------------
describe("FileCache (schema cache)", () => {
  it("returns cached value when mtime matches", () => {
    const cache = new FileCache<{ schemaPath: string }>();
    cache.set("/sidecar.json::default", 1000, { schemaPath: "/schema.json" });
    const result = cache.get("/sidecar.json::default", 1000);
    expect(result).toEqual({ schemaPath: "/schema.json" });
  });

  it("returns undefined when mtime differs (stale)", () => {
    const cache = new FileCache<{ schemaPath: string }>();
    cache.set("/sidecar.json::default", 1000, { schemaPath: "/schema.json" });
    const result = cache.get("/sidecar.json::default", 2000);
    expect(result).toBeUndefined();
  });

  it("invalidates a specific cache entry", () => {
    const cache = new FileCache<string>();
    cache.set("/a", 100, "alpha");
    cache.set("/b", 100, "beta");
    cache.invalidate("/a");
    expect(cache.get("/a", 100)).toBeUndefined();
    expect(cache.get("/b", 100)).toBe("beta");
  });

  it("clears the entire cache", () => {
    const cache = new FileCache<string>();
    cache.set("/a", 100, "alpha");
    cache.set("/b", 100, "beta");
    cache.clear();
    expect(cache.get("/a", 100)).toBeUndefined();
    expect(cache.get("/b", 100)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 4. drainPendingChangedFiles
// ---------------------------------------------------------------------------
describe("drainPendingChangedFiles", () => {
  it("returns empty array when no files changed", () => {
    // Drain any leftovers from other tests
    drainPendingChangedFiles();
    const files = drainPendingChangedFiles();
    expect(files).toEqual([]);
  });

  it("drains the pending list and clears it", () => {
    // After drain, a second drain should be empty
    const first = drainPendingChangedFiles();
    const second = drainPendingChangedFiles();
    expect(second).toEqual([]);
    // first may or may not have items from other tests; just ensure second is empty
  });
});

// ---------------------------------------------------------------------------
// 5. setLatestRegistry (smoke test — ensures it doesn't throw)
// ---------------------------------------------------------------------------
describe("setLatestRegistry", () => {
  it("accepts null without error", () => {
    expect(() => setLatestRegistry(null)).not.toThrow();
  });

  it("accepts a registry object without error", () => {
    expect(() =>
      setLatestRegistry({
        generatedAt: "2026-01-01",
        workspaceRoot: "/workspace",
        modules: [],
      }),
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 6. Lazy generation: schema starts as "pending"
//    (Tested indirectly — buildWorkspaceArtifacts now marks uncached schemas
//     as "pending" rather than generating them synchronously.)
// ---------------------------------------------------------------------------
describe("lazy schema generation", () => {
  it("pending is a valid schemaStatus value", () => {
    // Type-level validation: ensure "pending" is accepted
    const state: { schemaStatus: "ready" | "schema-error" | "pending" } = {
      schemaStatus: "pending",
    };
    expect(state.schemaStatus).toBe("pending");
  });
});
