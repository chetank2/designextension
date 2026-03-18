/**
 * Lightweight performance measurement for activation and refresh timing.
 * Logs to the VS Code output channel when available.
 */

const timings: Map<string, number> = new Map();

export function markStart(label: string): void {
  timings.set(label, performance.now());
}

export function markEnd(label: string): { label: string; durationMs: number } | undefined {
  const start = timings.get(label);
  if (start === undefined) return undefined;
  timings.delete(label);
  const durationMs = Math.round((performance.now() - start) * 100) / 100;
  return { label, durationMs };
}

export function measure<T>(label: string, fn: () => T): T {
  markStart(label);
  const result = fn();
  if (result instanceof Promise) {
    return result.then((value) => {
      const timing = markEnd(label);
      if (timing) console.log(`[scenario-perf] ${timing.label}: ${timing.durationMs}ms`);
      return value;
    }) as T;
  }
  const timing = markEnd(label);
  if (timing) console.log(`[scenario-perf] ${timing.label}: ${timing.durationMs}ms`);
  return result;
}

export function getTimings(): Map<string, number> {
  return new Map(timings);
}
