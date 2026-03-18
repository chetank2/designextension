/**
 * In-memory file-level cache keyed by file path and mtime.
 * Used to skip re-parsing / re-generating when files haven't changed.
 */
export class FileCache<T> {
  private store = new Map<string, { mtime: number; result: T }>();

  /** Returns the cached result if `mtime` matches, otherwise `undefined`. */
  get(filePath: string, mtime: number): T | undefined {
    const entry = this.store.get(filePath);
    if (entry && entry.mtime === mtime) {
      return entry.result;
    }
    return undefined;
  }

  /** Stores `result` for the given file path and mtime. */
  set(filePath: string, mtime: number, result: T): void {
    this.store.set(filePath, { mtime, result });
  }

  /** Removes a single entry by file path. */
  invalidate(filePath: string): void {
    this.store.delete(filePath);
  }

  /** Empties the entire cache. */
  clear(): void {
    this.store.clear();
  }
}
