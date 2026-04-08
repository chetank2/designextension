import { describe, it, expect, vi, beforeEach } from "vitest";
import { SourceCache } from "../source-cache.js";

// Mock fs
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  stat: vi.fn(),
}));

import { readFile, stat } from "node:fs/promises";

const mockStat = vi.mocked(stat);
const mockReadFile = vi.mocked(readFile);

describe("SourceCache", () => {
  let cache: SourceCache;

  beforeEach(() => {
    cache = new SourceCache();
    vi.clearAllMocks();
  });

  it("get() reads file from disk on first call", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 1;");
    expect(entry.mtime).toBe(1000);
    expect(entry.ast).toBeDefined();
    expect(entry.ast.fileName).toBe("/src/Button.tsx");
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("get() returns cached entry when mtime unchanged", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const first = await cache.get("/src/Button.tsx");
    const second = await cache.get("/src/Button.tsx");

    expect(second).toBe(first);
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });

  it("get() re-reads file when mtime changes", async () => {
    mockStat.mockResolvedValueOnce({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValueOnce("const x = 1;");

    await cache.get("/src/Button.tsx");

    mockStat.mockResolvedValueOnce({ mtimeMs: 2000 } as any);
    mockReadFile.mockResolvedValueOnce("const x = 2;");

    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 2;");
    expect(entry.mtime).toBe(2000);
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("invalidate() forces re-read on next get()", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    await cache.get("/src/Button.tsx");
    cache.invalidate("/src/Button.tsx");

    mockReadFile.mockResolvedValue("const x = 2;");
    const entry = await cache.get("/src/Button.tsx");

    expect(entry.source).toBe("const x = 2;");
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("invalidateAll() clears entire cache", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValueOnce("file-a");

    await cache.get("/src/A.tsx");
    cache.invalidateAll();

    mockReadFile.mockResolvedValueOnce("file-a-new");
    const entry = await cache.get("/src/A.tsx");

    expect(entry.source).toBe("file-a-new");
    expect(mockReadFile).toHaveBeenCalledTimes(2);
  });

  it("getSource() returns only source text (convenience)", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("export function Foo() {}");

    const source = await cache.getSource("/src/Foo.tsx");
    expect(source).toBe("export function Foo() {}");
  });

  it("concurrent get() calls for same file coalesce into one read", async () => {
    mockStat.mockResolvedValue({ mtimeMs: 1000 } as any);
    mockReadFile.mockResolvedValue("const x = 1;");

    const [a, b] = await Promise.all([
      cache.get("/src/Button.tsx"),
      cache.get("/src/Button.tsx"),
    ]);

    expect(a).toBe(b);
    expect(mockReadFile).toHaveBeenCalledTimes(1);
  });
});
