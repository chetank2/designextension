import type {
  ComponentKind,
  DiscoveredComponent,
  ResolvedPropSchema,
} from "../types.js";

export function classifyReactComponent(
  component: DiscoveredComponent,
  propSchema: ResolvedPropSchema,
): ComponentKind {
  // Provider detection
  if (/Provider$/.test(component.componentId)) {
    return "provider";
  }
  if (component.providerRisk) {
    return "provider";
  }

  const propNames = Object.keys(propSchema.schema);
  const required = propNames.filter((name) => propSchema.schema[name]?.required);

  // Wrapper detection: only children prop required
  if (required.length === 0 && propNames.length === 1 && propNames[0] === "children") {
    return "wrapper";
  }
  if (required.length === 1 && required[0] === "children") {
    return "wrapper";
  }
  if (
    required.length <= 2 &&
    required.every((name) => name === "children" || name === "theme" || name === "value")
  ) {
    return "wrapper";
  }

  // Layout shell: name patterns
  if (/^(App|Root|Main)?Layout$/.test(component.componentId)) {
    return "layout-shell";
  }
  if (/Shell$/.test(component.componentId)) {
    return "layout-shell";
  }

  // Hook-adjacent: names like useXxx suggest hooks, not components
  // (but these would rarely be found since they start lowercase)
  if (/^use[A-Z]/.test(component.componentId)) {
    return "hook-adjacent";
  }

  // Non-previewable: no props at all and no required props
  if (propNames.length === 0) {
    return "non-previewable";
  }

  return "visual-component";
}
