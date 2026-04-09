import type { PropSchema } from "scenario-core";

export type ComponentProcessingPhase =
  | "scanning"
  | "generating"
  | "capturing"
  | "ready"
  | "partial"
  | "error";

export interface ComponentProcessingState {
  phase: ComponentProcessingPhase;
  message?: string;
  captureProgress?: { done: number; total: number };
  error?: string;
}
import type { DesignSchemaDocument, UISchemaDocument } from "ui-schema";

export interface ComponentRegistryEntry {
  componentId: string;
  exportName: string;
  filePath: string;
  propsTypeName: string;
  propSchema: PropSchema;
  propSchemaStatus: "resolved" | "unresolved";
  editableProps: string[];
  variantDrivers: string[];
  requiredProps: string[];
  optionalProps: string[];
  warnings: string[];
}

export interface ComponentRegistryFile {
  generatedAt: string;
  workspaceRoot: string;
  components: ComponentRegistryEntry[];
}

export type DataSource = "defined" | "captured" | "storybook" | "inferred";
export type DataConfidence = "explicit" | "captured" | "inferred" | "stubbed";
export type TokenCategory =
  | "color"
  | "spacing"
  | "radius"
  | "shadow"
  | "typography"
  | "sizing"
  | "other";
export type TokenSource =
  | "css-custom-property"
  | "scss-variable"
  | "tailwind-config"
  | "design-token-json"
  | "css-in-js-theme";
export type ComponentKind =
  | "visual-component"
  | "layout-shell"
  | "provider"
  | "wrapper"
  | "hook-adjacent"
  | "non-previewable";

export interface PreviewStateEntry {
  scenarioName: string;
  description: string;
  sidecarPath: string;
  schemaPath?: string;
  warnings: number;
  schemaStatus: "ready" | "schema-error" | "pending";
  previewStatus: "ready" | "blocked";
  previewMessage?: string;
  dataSource?: DataSource;
  dataConfidence?: DataConfidence;
  variantLabel?: string;
  variantGroup?: string;
  interactionState?: string;
  linkedBaseVariant?: string;
  breakpoint?: string;
  variantSource?: string;
}

export interface PreviewComponentEntry {
  componentId: string;
  filePath: string;
  sidecarPath: string;
  moduleId: string;
  moduleLabel: string;
  warnings: string[];
  componentKind?: ComponentKind;
  hasStories?: boolean;
  previewStates: PreviewStateEntry[];
}

export interface UIModuleEntry {
  moduleId: string;
  moduleLabel: string;
  sourceRoot: string;
  components: PreviewComponentEntry[];
}

export interface PreviewRegistryFile {
  generatedAt: string;
  workspaceRoot: string;
  modules: UIModuleEntry[];
}

export interface ScenarioSuggestion {
  componentId: string;
  filePath: string;
  suggestions: Array<SuggestedScenario>;
}

export interface SuggestedScenario {
    scenarioName: string;
    priority: "critical" | "standard" | "edge";
    rationale: string;
    conditions: Record<string, unknown>;
    props: Record<string, unknown>;
    confidence: "high" | "medium";
}

export interface ScenarioSuggestionsFile {
  generatedAt: string;
  workspaceRoot: string;
  suggestions: ScenarioSuggestion[];
}

/* ── Re-export canonical UISchema types from ui-schema ── */
export type {
  UISchemaNode,
  UISchemaDocument,
} from "ui-schema";

export interface RenderSchemaEdit {
  nodeId: string;
  kind: string;
  before: unknown;
  after: unknown;
}

export interface RenderSchemaEditsFile {
  generatedAt: string;
  componentId: string;
  sourceFile: string;
  scenarioName: string;
  schemaPath: string;
  changes: RenderSchemaEdit[];
}

/* ── Component Canvas (variant matrix editor) ── */

export interface AxisConfig {
  xAxis: { property: string; values: string[] } | null;
  yAxis: { property: string; values: string[] } | null;
  additional: Array<{ property: string; values: string[] }>;
}

export interface ComponentCanvasVariant {
  scenarioName: string;
  description?: string;
  mergedProps: Record<string, unknown>;
  schema: UISchemaDocument;
  baseSchema?: UISchemaDocument;
  designSchema?: DesignSchemaDocument;
  confidence: "defined" | "partial" | "inferred" | "unknown";
  schemaSource?: "runtime" | "hybrid" | "extracted" | "source-fallback";
  fidelityScore?: number;
  fidelityWarnings?: string[];
  trustLevel?: "verified" | "partial" | "inferred" | "degraded" | "stale";
  trustLabel?: string;
  runtimeState?:
    | "idle"
    | "harness-building"
    | "preview-loading"
    | "bridge-ready"
    | "capture-requested"
    | "capture-saved"
    | "failed";
  captureError?: string;
  lastCaptureAt?: string;
  runtimeArtifactPath?: string;
  variantLabel?: string;
  variantGroup?: string;
  interactionState?: string;
  linkedBaseVariant?: string;
  breakpoint?: string;
  variantSource?: string;
}

export interface DesignToken {
  name: string;
  value: string;
  category: TokenCategory;
  source: TokenSource;
  filePath: string;
}

export interface TokenCollection {
  tokens: DesignToken[];
  sources: Array<{ type: TokenSource; filePath: string }>;
  scannedAt: string;
}

export interface RuntimeCaptureNode {
  id: string;
  tagName: string;
  role?: string;
  componentName?: string;
  className?: string;
  text?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  checked?: boolean;
  selected?: boolean;
  expanded?: boolean;
  hidden?: boolean;
  attrs?: Record<string, string>;
  rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  styles: {
    display?: string;
    position?: string;
    flexDirection?: string;
    flexWrap?: string;
    justifyContent?: string;
    alignItems?: string;
    gridTemplateColumns?: string;
    gridTemplateRows?: string;
    gap?: string;
    rowGap?: string;
    columnGap?: string;
    paddingTop?: string;
    paddingRight?: string;
    paddingBottom?: string;
    paddingLeft?: string;
    marginTop?: string;
    marginRight?: string;
    marginBottom?: string;
    marginLeft?: string;
    borderRadius?: string;
    border?: string;
    borderTop?: string;
    borderRight?: string;
    borderBottom?: string;
    borderLeft?: string;
    backgroundColor?: string;
    color?: string;
    fontSize?: string;
    fontWeight?: string;
    lineHeight?: string;
    letterSpacing?: string;
    fontFamily?: string;
    textAlign?: string;
    boxShadow?: string;
    opacity?: string;
    textDecoration?: string;
    textTransform?: string;
    textOverflow?: string;
    whiteSpace?: string;
    wordBreak?: string;
    fontStyle?: string;
    backgroundImage?: string;
    backgroundSize?: string;
    backgroundPosition?: string;
    backgroundRepeat?: string;
    borderTopLeftRadius?: string;
    borderTopRightRadius?: string;
    borderBottomLeftRadius?: string;
    borderBottomRightRadius?: string;
    overflow?: string;
    overflowX?: string;
    overflowY?: string;
    width?: string;
    height?: string;
    minWidth?: string;
    maxWidth?: string;
    minHeight?: string;
    maxHeight?: string;
    flexGrow?: string;
    flexShrink?: string;
    flexBasis?: string;
    alignSelf?: string;
    justifySelf?: string;
    gridColumn?: string;
    gridRow?: string;
    gridAutoFlow?: string;
    gridAutoColumns?: string;
    filter?: string;
    backdropFilter?: string;
    mixBlendMode?: string;
    transform?: string;
    transformOrigin?: string;
    transition?: string;
    cursor?: string;
    pointerEvents?: string;
    outline?: string;
    outlineOffset?: string;
    top?: string;
    left?: string;
    zIndex?: string;
    visibility?: string;
    objectFit?: string;
  };
  semantic?: {
    kind?: "tab" | "tablist" | "badge" | "alert" | "table" | "row" | "cell" | "header-cell" | "input" | "textarea" | "select" | "icon" | "button";
    tableRole?: "table" | "thead" | "tbody" | "tr" | "th" | "td";
  };
  children: RuntimeCaptureNode[];
}

export interface RuntimeCaptureArtifact {
  generatedAt: string;
  componentId: string;
  scenarioName: string;
  sourceUrl?: string;
  viewport?: { width: number; height: number };
  root: RuntimeCaptureNode;
  warnings?: string[];
}

export interface RuntimeCaptureErrorArtifact {
  generatedAt: string;
  componentId: string;
  scenarioName: string;
  failure:
    | "missing-component"
    | "missing-scenario"
    | "missing-root"
    | "bridge-not-ready"
    | "capture-timeout"
    | "save-failed"
    | "preview-load-failed"
    | "bridge-error";
  message: string;
  requestId?: string;
  sourceUrl?: string;
}

export type ReliabilityStatus = "pass" | "partial" | "fail" | "blocked";
export type ReliabilityFailureClass =
  | "extraction"
  | "normalization"
  | "preview-data"
  | "renderer";
export type PreviewReadinessStatus =
  | "ready"
  | "ready-with-stubs"
  | "blocked-invalid-data"
  | "blocked-runtime-error";

export interface ReliabilityReason {
  message: string;
  severity: "blocker" | "degradation" | "note";
  suggestion: string;
  category: string;
}

export interface ComponentSubScores {
  extractionScore: ReliabilityStatus;
  normalizationScore: ReliabilityStatus;
  previewScore: ReliabilityStatus;
  rendererScore: ReliabilityStatus;
}

export interface ReliabilityDelta {
  componentId: string;
  previousScore: "green" | "yellow" | "red";
  currentScore: "green" | "yellow" | "red";
  direction: "improved" | "degraded" | "unchanged";
}

export interface ReliabilityArtifacts {
  sourceComponentPath?: string;
  sidecarPath?: string;
  extractedSchemaPath?: string;
  normalizedSchemaPath?: string;
  previewResultPath?: string;
  screenshotPath?: string;
  extractionWarningsPath?: string;
  previewDiagnosticsPath?: string;
  rendererNotesPath?: string;
  summaryPath?: string;
}

export interface ReliabilityScenarioRecord {
  componentId: string;
  scenarioName: string;
  extractionStatus: ReliabilityStatus;
  normalizationStatus: ReliabilityStatus;
  previewStatus: ReliabilityStatus;
  rendererStatus: ReliabilityStatus;
  overallStatus: ReliabilityStatus;
  primaryFailureClass?: ReliabilityFailureClass;
  failureClass: ReliabilityFailureClass[];
  /** @deprecated Use structuredReasons for new code */
  failureReasons: string[];
  structuredReasons: ReliabilityReason[];
  previewReadiness?: PreviewReadinessStatus;
  artifacts: ReliabilityArtifacts;
}

export interface ReliabilityComponentScore {
  componentId: string;
  score: "green" | "yellow" | "red";
  scenarios: number;
  primaryFailureClass?: ReliabilityFailureClass;
  failureCount: number;
  confidence: "high" | "medium" | "low";
  notes: string[];
  subScores: ComponentSubScores;
}

export interface ReliabilityReport {
  generatedAt: string;
  workspaceRoot: string;
  targetComponents: string[];
  records: ReliabilityScenarioRecord[];
  componentScores: ReliabilityComponentScore[];
  delta?: ReliabilityDelta[];
  executiveSummary?: string;
  nextSteps?: string[];
  summary: {
    green: number;
    yellow: number;
    red: number;
    totalComponents: number;
    releaseGate: "pass" | "fail";
    hardBlocksRemaining: number;
    topFailureClasses: Array<{ failureClass: ReliabilityFailureClass; count: number }>;
    topUnresolvedPatterns: string[];
  };
}

/* ── Canvas-to-Code Writeback ── */

export type ChangeKind =
  | "text"
  | "style"
  | "layout"
  | "token"
  | "asset"
  | "variant-meta"
  | "data";

export type WritebackTarget =
  | "sidecar-scenario"
  | "storybook-args"
  | "component-props"
  | "token-reference"
  | "className-style-literal"
  | "mock-data";

export type WritebackStrategy =
  | "deterministic"
  | "llm-recommended"
  | "manual-review";

export interface PatchIntentEntry {
  nodeId: string;
  changeKind: ChangeKind;
  field: string;
  before: unknown;
  after: unknown;
  confidence: "high" | "medium" | "low";
  suggestedTarget: WritebackTarget;
  suggestedStrategy: WritebackStrategy;
  reason: string;
  /** Safety classification from writeback-safety policy. */
  safetyLabel?: string;
  /** Whether this change requires human review per policy. */
  requiresReview?: boolean;
}

export interface PatchIntentFile {
  generatedAt: string;
  componentId: string;
  scenarioName: string;
  sourceFile: string;
  sidecarPath: string;
  changeSet: PatchIntentEntry[];
}

export interface WritebackResult {
  applied: PatchIntentEntry[];
  skipped: Array<{ entry: PatchIntentEntry; reason: string }>;
}

export type WritebackStatus =
  | "saved-in-variant"
  | "applied-to-code"
  | "partially-applied"
  | "needs-ai-help"
  | "needs-manual-review";

export interface WritebackChange {
  nodeId: string;
  label: string;           // designer-friendly: "Text change", "Color change", etc.
  field: string;
  before: unknown;
  after: unknown;
  status: WritebackStatus;
  canAutoApply: boolean;
  reason: string;           // designer-friendly reason
}

export interface WritebackReviewState {
  componentId: string;
  scenarioName: string;
  changes: WritebackChange[];
  appliedCount: number;
  skippedCount: number;
  briefAvailable: boolean;
  overallStatus: WritebackStatus;
}

export interface WritebackActivityEntry {
  componentId: string;
  scenarioName: string;
  timestamp: string;
  changeCount: number;
  status: WritebackStatus;
  summary: string;
}

export interface ComponentCanvasDocument {
  componentId: string;
  filePath: string;
  propSchema: PropSchema;
  variantDrivers: string[];
  variants: ComponentCanvasVariant[];
  axisConfig: AxisConfig;
  generationWarnings?: string[];
  tokens?: DesignToken[];
}

/* ── Canvas Control Support Matrix ── */

export type CanvasControlStatus = "supported" | "degraded" | "read-only" | "remove";

export interface CanvasControlEntry {
  id: string;
  label: string;
  status: CanvasControlStatus;
  editTarget?: string;      // what node field it edits
  rendererParity: boolean;  // does the renderer actually apply this?
  saveable: boolean;        // does save/writeback persist this?
  notes?: string;
}

export type CanvasIconName =
  | "save" | "save-as" | "sync" | "more"
  | "zoom-in" | "zoom-out" | "zoom-fit"
  | "matrix" | "strip" | "detail"
  | "row" | "column" | "wrap" | "grid"
  | "flip-h" | "flip-v" | "rotate"
  | "align-left" | "align-center" | "align-right"
  | "opacity" | "radius"
  | "padding-h" | "padding-v" | "gap"
  | "color-pick" | "remove" | "add"
  | "warning" | "placeholder" | "layers"
  | "chevron-down" | "chevron-left" | "chevron-right"
  | "preview" | "capture" | "edit-data" | "brief";

export interface PropertyMutationHandler {
  prop: string;
  parse: (rawValue: string) => unknown;
  apply: (node: Record<string, unknown>, value: unknown) => void;
  clearFallback?: (node: Record<string, unknown>) => void;
  requiresRefresh: boolean;
  saveable: boolean;
}
