import type { RuntimeAdapter } from "./types.js";
import { viteRuntimeAdapter } from "./vite.js";
import { storybookRuntimeAdapter } from "./storybook.js";

export type { RuntimeAdapter, PreviewConfig, PreviewShellInput, PreviewUrlInput } from "./types.js";

const runtimeAdapters: RuntimeAdapter[] = [
  viteRuntimeAdapter,
  storybookRuntimeAdapter,
];

export async function detectRuntime(workspaceRoot: string): Promise<RuntimeAdapter | undefined> {
  for (const adapter of runtimeAdapters) {
    if (await adapter.detect(workspaceRoot)) {
      return adapter;
    }
  }
  return undefined;
}

export function getRuntimeAdapter(id: string): RuntimeAdapter | undefined {
  return runtimeAdapters.find((adapter) => adapter.id === id);
}

export function registerRuntimeAdapter(adapter: RuntimeAdapter): void {
  runtimeAdapters.push(adapter);
}
