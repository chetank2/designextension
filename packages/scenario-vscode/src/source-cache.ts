import { readFile, stat } from "node:fs/promises";
import ts from "typescript";

export interface SourceCacheEntry {
  source: string;
  ast: ts.SourceFile;
  mtime: number;
}

/**
 * Centralised cache for component source files and their parsed ASTs.
 * Every consumer that needs file content or an AST must go through this cache.
 *
 * - Keyed by absolute file path + mtime
 * - Concurrent requests for the same file coalesce into a single disk read
 * - Call invalidate() when a file watcher fires; next get() will re-read
 */
export class SourceCache {
  private store = new Map<string, SourceCacheEntry>();
  private inflight = new Map<string, Promise<SourceCacheEntry>>();

  async get(filePath: string): Promise<SourceCacheEntry> {
    const pending = this.inflight.get(filePath);
    if (pending) return pending;

    const promise = this.resolveEntry(filePath);
    this.inflight.set(filePath, promise);

    try {
      const entry = await promise;
      return entry;
    } finally {
      this.inflight.delete(filePath);
    }
  }

  private async resolveEntry(filePath: string): Promise<SourceCacheEntry> {
    const cached = this.store.get(filePath);
    let currentMtime: number;
    try {
      const fileStat = await stat(filePath);
      currentMtime = fileStat.mtimeMs;
    } catch {
      this.store.delete(filePath);
      throw new Error(`Cannot stat file: ${filePath}`);
    }

    if (cached && cached.mtime === currentMtime) {
      return cached;
    }

    const entry = await this.readAndParse(filePath, currentMtime);
    this.store.set(filePath, entry);
    return entry;
  }

  async getSource(filePath: string): Promise<string> {
    const entry = await this.get(filePath);
    return entry.source;
  }

  invalidate(filePath: string): void {
    this.store.delete(filePath);
    this.inflight.delete(filePath);
  }

  invalidateAll(): void {
    this.store.clear();
    this.inflight.clear();
  }

  private async readAndParse(filePath: string, mtime: number): Promise<SourceCacheEntry> {
    const source = await readFile(filePath, "utf8");
    const scriptKind = filePath.endsWith(".tsx") || filePath.endsWith(".jsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
    const ast = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
    return { source, ast, mtime };
  }
}

/** Singleton instance shared across the extension. */
export const sourceCache = new SourceCache();
