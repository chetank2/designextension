import type { PropSchema } from "scenario-core";

export type ComponentKind =
  | "visual-component"
  | "layout-shell"
  | "provider"
  | "wrapper"
  | "hook-adjacent"
  | "non-previewable";

export type DataConfidence = "explicit" | "captured" | "inferred" | "stubbed";

export interface DiscoveredComponent {
  componentId: string;
  exportName: string;
  filePath: string;
  framework: string;
  exportKind: "default" | "named";
  propsTypeName: string;
  styleSignals: StyleSignal[];
  providerRisk: boolean;
  previewability: "ready" | "needs-config" | "blocked";
}

export type StyleSignal =
  | "inline-style"
  | "utility-classes"
  | "css-modules"
  | "styled-components"
  | "emotion"
  | "design-system"
  | "unknown";

export interface ResolvedPropSchema {
  schema: PropSchema;
  editableProps: string[];
  variantDrivers: string[];
  requiredProps: string[];
  optionalProps: string[];
  confidence: Record<string, DataConfidence>;
  warnings: string[];
}

export interface FrameworkAdapter {
  id: string;
  canHandle(filePath: string, sourceText: string): boolean;
  discoverComponents(
    workspaceRoot: string,
    files: Array<{ filePath: string; sourceText: string }>,
  ): DiscoveredComponent[];
  classify(
    component: DiscoveredComponent,
    propSchema: ResolvedPropSchema,
  ): ComponentKind;
}
