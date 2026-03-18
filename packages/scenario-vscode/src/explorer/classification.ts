import type { ComponentKind, ComponentRegistryEntry } from "../types.js";
import { getFrameworkAdapter } from "../adapters/framework/index.js";
import type { DataConfidence } from "../adapters/framework/types.js";

export function classifyRegistryEntry(entry: ComponentRegistryEntry, sourceText?: string): ComponentKind {
  // Try framework adapter classification first
  if (sourceText) {
    try {
      const adapter = getFrameworkAdapter(entry.filePath, sourceText);
      if (adapter) {
        const discovered = adapter.discoverComponents("", [{ filePath: entry.filePath, sourceText }]);
        const match = discovered.find((dc) => dc.exportName === entry.exportName);
        if (match) {
          const resolvedSchema = {
            schema: entry.propSchema,
            editableProps: entry.editableProps,
            variantDrivers: entry.variantDrivers,
            requiredProps: entry.requiredProps,
            optionalProps: entry.optionalProps,
            confidence: {} as Record<string, DataConfidence>,
            warnings: entry.warnings,
          };
          return adapter.classify(match, resolvedSchema);
        }
      }
    } catch {
      // Adapter classification failed — fall through to local logic
    }
  }

  // Fallback: local classification
  if (/Provider$/.test(entry.componentId)) return "provider";

  const propNames = Object.keys(entry.propSchema);
  const required = propNames.filter((name) => entry.propSchema[name]?.required);

  if (required.length === 0 && propNames.length === 1 && propNames[0] === "children") return "wrapper";
  if (required.length === 1 && required[0] === "children") return "wrapper";
  if (
    propNames.length > 0 &&
    required.length <= 2 &&
    required.every((name) => name === "children" || name === "theme" || name === "value")
  ) return "wrapper";

  if (/^(App|Root|Main)?Layout$/.test(entry.componentId)) return "layout-shell";
  if (/Shell$/.test(entry.componentId)) return "layout-shell";

  if (propNames.length === 0) {
    return entry.propSchemaStatus === "unresolved" ? "visual-component" : "wrapper";
  }

  return "visual-component";
}

export function isProviderOrWrapper(entry: ComponentRegistryEntry): boolean {
  if (/Provider$/.test(entry.componentId)) {
    return true;
  }

  const propNames = Object.keys(entry.propSchema);
  const required = propNames.filter((name) => entry.propSchema[name]?.required);

  if (propNames.length === 0) {
    return entry.propSchemaStatus === "resolved";
  }

  if (required.length === 0 && propNames.length === 1 && propNames[0] === "children") {
    return true;
  }
  if (required.length === 1 && required[0] === "children") {
    return true;
  }
  if (
    required.length <= 2 &&
    required.every((name) => name === "children" || name === "theme" || name === "value")
  ) {
    return true;
  }

  return false;
}
