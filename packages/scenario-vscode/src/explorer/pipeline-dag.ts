export interface PipelineStage {
  name: string;
  deps: string[];
  blocking: boolean;
  run: () => Promise<void>;
}

export interface StageResult {
  completed: string[];
  failed: string[];
  skipped: string[];
  timings: Map<string, number>;
}

export async function runStages(
  stages: PipelineStage[],
  isCancelled?: () => boolean,
): Promise<StageResult> {
  const completed = new Set<string>();
  const failed = new Set<string>();
  const skipped = new Set<string>();
  const timings = new Map<string, number>();

  // Per-stage settlement promises
  const resolvers = new Map<string, () => void>();
  const waitFor = new Map<string, Promise<void>>();

  for (const stage of stages) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => { resolve = r; });
    resolvers.set(stage.name, resolve);
    waitFor.set(stage.name, promise);
  }

  function settle(name: string) {
    resolvers.get(name)?.();
  }

  async function executeStage(stage: PipelineStage): Promise<void> {
    // Wait for all dependencies to settle
    for (const dep of stage.deps) {
      const depWait = waitFor.get(dep);
      if (depWait) await depWait;
    }

    // Check if any dependency failed or was skipped
    for (const dep of stage.deps) {
      if (failed.has(dep) || skipped.has(dep)) {
        skipped.add(stage.name);
        settle(stage.name);
        return;
      }
    }

    // Check cancellation
    if (isCancelled?.()) {
      skipped.add(stage.name);
      settle(stage.name);
      return;
    }

    const start = performance.now();
    try {
      await stage.run();
      const duration = Math.round((performance.now() - start) * 100) / 100;
      timings.set(stage.name, duration);
      completed.add(stage.name);
    } catch (err) {
      const duration = Math.round((performance.now() - start) * 100) / 100;
      timings.set(stage.name, duration);
      failed.add(stage.name);
      console.error(`[scenario-pipeline] stage "${stage.name}" failed:`, err);
    }
    settle(stage.name);
  }

  // Launch all stages — each waits for its own deps internally
  const blockingPromises: Promise<void>[] = [];

  for (const stage of stages) {
    const promise = executeStage(stage);
    if (stage.blocking) {
      blockingPromises.push(promise);
    }
    // Background stages: launched but not collected for awaiting
  }

  await Promise.all(blockingPromises);

  return {
    completed: [...completed],
    failed: [...failed],
    skipped: [...skipped],
    timings,
  };
}
