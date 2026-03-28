import type { PreviewRegistryFile } from "../types.js";

let cachedRegistry: PreviewRegistryFile | null = null;

export function getCachedRegistry(): PreviewRegistryFile | null {
  return cachedRegistry;
}

export function setCachedRegistry(registry: PreviewRegistryFile | null): void {
  cachedRegistry = registry;
}
