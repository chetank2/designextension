import type { FrameworkAdapter } from "./types.js";
import { reactAdapter } from "./react/index.js";

export type {
  FrameworkAdapter,
  DiscoveredComponent,
  ResolvedPropSchema,
  ComponentKind,
  DataConfidence,
  StyleSignal,
} from "./types.js";

const frameworkAdapters: FrameworkAdapter[] = [
  reactAdapter,
];

export function getFrameworkAdapter(filePath: string, sourceText: string): FrameworkAdapter | undefined {
  return frameworkAdapters.find((adapter) => adapter.canHandle(filePath, sourceText));
}

export function getFrameworkAdapterById(id: string): FrameworkAdapter | undefined {
  return frameworkAdapters.find((adapter) => adapter.id === id);
}

export function registerFrameworkAdapter(adapter: FrameworkAdapter): void {
  frameworkAdapters.push(adapter);
}
