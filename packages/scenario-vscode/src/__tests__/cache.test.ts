import { describe, it, expect } from "vitest";
import { FileCache } from "../cache.js";

describe("FileCache", () => {
  it("get() returns undefined for unknown keys", () => {
    const cache = new FileCache<string>();
    expect(cache.get("/unknown/file.ts", 1000)).toBeUndefined();
  });

  it("get() returns cached result when mtime matches", () => {
    const cache = new FileCache<string>();
    cache.set("/src/app.ts", 1000, "parsed-result");
    expect(cache.get("/src/app.ts", 1000)).toBe("parsed-result");
  });

  it("get() returns undefined when mtime has changed (stale cache)", () => {
    const cache = new FileCache<string>();
    cache.set("/src/app.ts", 1000, "old-result");
    expect(cache.get("/src/app.ts", 2000)).toBeUndefined();
  });

  it("set() stores a result that can be retrieved", () => {
    const cache = new FileCache<{ data: number }>();
    const value = { data: 42 };
    cache.set("/file.ts", 500, value);
    expect(cache.get("/file.ts", 500)).toBe(value);
  });

  it("invalidate() removes a specific entry", () => {
    const cache = new FileCache<string>();
    cache.set("/a.ts", 100, "a-result");
    cache.set("/b.ts", 200, "b-result");
    cache.invalidate("/a.ts");
    expect(cache.get("/a.ts", 100)).toBeUndefined();
    expect(cache.get("/b.ts", 200)).toBe("b-result");
  });

  it("clear() removes all entries", () => {
    const cache = new FileCache<string>();
    cache.set("/a.ts", 100, "a");
    cache.set("/b.ts", 200, "b");
    cache.set("/c.ts", 300, "c");
    cache.clear();
    expect(cache.get("/a.ts", 100)).toBeUndefined();
    expect(cache.get("/b.ts", 200)).toBeUndefined();
    expect(cache.get("/c.ts", 300)).toBeUndefined();
  });

  it("multiple files are cached independently", () => {
    const cache = new FileCache<string>();
    cache.set("/one.ts", 100, "one");
    cache.set("/two.ts", 200, "two");
    cache.set("/three.ts", 300, "three");
    expect(cache.get("/one.ts", 100)).toBe("one");
    expect(cache.get("/two.ts", 200)).toBe("two");
    expect(cache.get("/three.ts", 300)).toBe("three");
  });

  it("set() overwrites previous entry for the same key", () => {
    const cache = new FileCache<string>();
    cache.set("/file.ts", 100, "first");
    cache.set("/file.ts", 200, "second");
    expect(cache.get("/file.ts", 100)).toBeUndefined();
    expect(cache.get("/file.ts", 200)).toBe("second");
  });
});
