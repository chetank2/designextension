export type Priority = "critical" | "standard" | "edge";
export type ScenarioStatus = "draft" | "approved" | "deprecated";
export type PropType =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | "object"
  | "array"
  | "function"
  | "node"
  | "unknown";

export interface PropSchemaField {
  type: PropType;
  required?: boolean;
  values?: string[];
}

export type PropSchema = Record<string, PropSchemaField>;

export type InteractionState = "default" | "hover" | "active" | "focus" | "disabled";
export type VariantSource = "manual" | "generated" | "captured" | "storybook" | "inferred-style-state";

export interface ComponentScenario {
  scenarioName: string;
  derivedFrom: string | null;
  priority: Priority;
  description: string;
  conditions: Record<string, unknown>;
  props: Record<string, unknown>;
  mockData: Record<string, unknown>;
  visualChanges: string[];
  preserveBehavior: string[];
  conditionalLogic: string[];
  notes: string[];
  status: ScenarioStatus;
  variantLabel?: string;
  variantGroup?: string;
  interactionState?: InteractionState;
  linkedBaseVariant?: string;
  breakpoint?: string;
  sortOrder?: number;
  variantSource?: VariantSource;
  designOverrides?: Record<string, unknown>;
}

export interface ComponentScenarioFile {
  componentId: string;
  filePath: string;
  figmaComponentId?: string;
  propSchema: PropSchema;
  /** Hash of the canonical propSchema from the registry at sidecar creation/update time. */
  propSchemaHash?: string;
  editableProps: string[];
  scenarios: ComponentScenario[];
}

export interface ValidationIssue {
  path: string;
  message: string;
  severity: "error" | "warning";
}

export interface EnrichedWrapper {
  name: string;
  importFrom: string;
  props?: Record<string, unknown>;
}

export interface PreviewConfig {
  framework: string;
  runtime: string;
  cssEntries: string[];
  excludeComponents: string[];
  preview: {
    wrappers: Array<string | EnrichedWrapper>;
    routeWrapper: string;
    baseUrl?: string;
  };
  capture: {
    enabled: boolean;
    include: string[];
  };
}
