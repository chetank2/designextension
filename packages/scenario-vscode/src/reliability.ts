import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { sourceCache } from "./source-cache.js";
import path from "node:path";
import type { ComponentScenarioFile } from "scenario-core";
import { normalizeSchema } from "ui-schema";
import type { UISchemaDocument, DesignNode } from "ui-schema";
import { assessPreviewReadiness } from "./isolated-preview.js";
import { generateRenderSchemaFromSidecar } from "./render-schema.js";
import { getWorkspaceRoot, loadJsonFile, scanWorkspaceComponents } from "./scanner.js";
import type {
  ComponentSubScores,
  ReliabilityComponentScore,
  ReliabilityDelta,
  ReliabilityFailureClass,
  ReliabilityReason,
  ReliabilityReport,
  ReliabilityScenarioRecord,
  ReliabilityStatus,
} from "./types.js";

const RELIABILITY_DIR = path.join(".scenario", "reliability");
const RELIABILITY_SCHEMA_DIR = path.join(RELIABILITY_DIR, "schemas");

const DEFAULT_TARGET_COMPONENTS = [
  "CriticalJourneyCard",
  "DashboardHeader",
  "DashboardTabs",
  "DateRangePicker",
  "DelayedHealthSection",
  "DelayedInsightsDrawer",
  "DelayedInsightsPanel",
  "DrawerSkeleton",
  "EmptyState",
  "ErrorBanner",
] as const;

interface ReliabilityRunArtifacts {
  report: ReliabilityReport;
  jsonPath: string;
  markdownPath: string;
}

type RendererAssessment = {
  status: ReliabilityStatus;
  reasons: string[];
  structuredReasons: ReliabilityReason[];
  notes: string[];
};

function unique<T>(values: T[]): T[] {
  return Array.from(new Set(values));
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function traverseDesign(node: DesignNode | undefined, visit: (node: DesignNode) => void): void {
  if (!node) return;
  visit(node);
  node.children?.forEach((child) => traverseDesign(child, visit));
}

function traverseUi(
  node: UISchemaDocument["root"] | undefined,
  visit: (node: UISchemaDocument["root"]) => void,
): void {
  if (!node) return;
  visit(node);
  if (node.type === "frame") {
    node.children.forEach((child) => traverseUi(child, visit));
  }
}

function inferPrimaryFailureClass(
  extractionStatus: ReliabilityStatus,
  normalizationStatus: ReliabilityStatus,
  previewStatus: ReliabilityStatus,
  rendererStatus: ReliabilityStatus,
): ReliabilityFailureClass | undefined {
  if (extractionStatus === "fail" || extractionStatus === "blocked") return "extraction";
  if (previewStatus === "fail" || previewStatus === "blocked") return "preview-data";
  if (normalizationStatus === "fail" || normalizationStatus === "blocked") return "normalization";
  if (rendererStatus === "fail" || rendererStatus === "blocked") return "renderer";
  if (extractionStatus === "partial") return "extraction";
  if (previewStatus === "partial") return "preview-data";
  if (normalizationStatus === "partial") return "normalization";
  if (rendererStatus === "partial") return "renderer";
  return undefined;
}

function deriveOverallStatus(statuses: ReliabilityStatus[]): ReliabilityStatus {
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("partial")) return "partial";
  return "pass";
}

function isGenericSemanticName(value: string | undefined): boolean {
  return new Set([
    "Container",
    "Group",
    "Row",
    "Text",
    "Image",
    "Rectangle",
    "Item List",
    "Text List",
    "Card Grid",
  ]).has(value ?? "");
}

export function selectReliabilityScenarios(sidecar: ComponentScenarioFile): string[] {
  const names = sidecar.scenarios.map((scenario) => scenario.scenarioName);
  if (names.length === 0) return [];
  const picked: string[] = [];
  const defaultScenario = sidecar.scenarios.find((scenario) => /default/i.test(scenario.scenarioName));
  if (defaultScenario) picked.push(defaultScenario.scenarioName);
  const interactionScenario = sidecar.scenarios.find((scenario) =>
    Boolean(scenario.interactionState) ||
    /(hover|active|focus|disabled|error|loading|open|expanded|delayed)/i.test(scenario.scenarioName),
  );
  if (interactionScenario) picked.push(interactionScenario.scenarioName);
  const complexScenario = sidecar.scenarios.find((scenario) =>
    scenario.status === "draft" ||
    Object.keys(scenario.mockData ?? {}).length > 0 ||
    Object.keys(scenario.props ?? {}).length > 2,
  );
  if (complexScenario) picked.push(complexScenario.scenarioName);
  if (picked.length === 0) picked.push(names[0]);
  if (picked.length < 3) {
    for (const name of names) {
      if (picked.length >= 3) break;
      picked.push(name);
    }
  }
  return unique(picked).slice(0, 3);
}

export function assessNormalizationReliability(document: ReturnType<typeof normalizeSchema>): {
  status: ReliabilityStatus;
  reasons: string[];
  structuredReasons: ReliabilityReason[];
} {
  const reasons: string[] = [];
  const structuredReasons: ReliabilityReason[] = [];
  const stats = document.meta?.normalizationStats;
  let nodeCount = 0;
  let genericNameCount = 0;
  let inferredCount = 0;
  traverseDesign(document.root, (node) => {
    nodeCount += 1;
    if (isGenericSemanticName(node.semanticName)) genericNameCount += 1;
    if (node.confidence === "inferred") inferredCount += 1;
  });

  if (!stats) {
    reasons.push("Normalization stats are missing.");
    structuredReasons.push({
      message: "Normalization stats are missing.",
      severity: "blocker",
      suggestion: "Re-run schema extraction to ensure normalization metadata is included.",
      category: "normalization",
    });
    return { status: "fail", reasons, structuredReasons };
  }
  if (nodeCount <= 1 && isGenericSemanticName(document.root.semanticName)) {
    reasons.push("Normalized tree collapsed into a generic single-node structure.");
    structuredReasons.push({
      message: "Normalized tree collapsed into a generic single-node structure.",
      severity: "blocker",
      suggestion: "Ensure the component renders visible child elements in its default state.",
      category: "normalization",
    });
  }
  if (stats.nodesRenamed === 0 && genericNameCount > 0) {
    reasons.push("Semantic naming did not improve beyond generic container labels.");
    structuredReasons.push({
      message: "Semantic naming did not improve beyond generic container labels.",
      severity: "blocker",
      suggestion: "Add semantic names or aria-labels to key elements in the component.",
      category: "normalization",
    });
  }
  if (nodeCount >= 4 && genericNameCount / nodeCount > 0.6) {
    reasons.push("Most normalized nodes still use generic design labels.");
    structuredReasons.push({
      message: "Most normalized nodes still use generic design labels.",
      severity: "degradation",
      suggestion: "Add meaningful class names or data attributes to distinguish nodes.",
      category: "normalization",
    });
  }
  if (nodeCount >= 4 && inferredCount / nodeCount > 0.8) {
    reasons.push("Most normalized nodes remain inferred instead of exact.");
    structuredReasons.push({
      message: "Most normalized nodes remain inferred instead of exact.",
      severity: "degradation",
      suggestion: "Provide explicit layout hints or semantic structure in the component markup.",
      category: "normalization",
    });
  }

  if (reasons.length === 0) return { status: "pass", reasons, structuredReasons };
  if (reasons.some((reason) => reason.includes("single-node") || reason.includes("did not improve"))) {
    return { status: "fail", reasons, structuredReasons };
  }
  return { status: "partial", reasons, structuredReasons };
}

export function assessRendererReliability(schema: UISchemaDocument): {
  status: ReliabilityStatus;
  reasons: string[];
  structuredReasons: ReliabilityReason[];
  notes: string[];
} {
  const reasons: string[] = [];
  const structuredReasons: ReliabilityReason[] = [];
  const notes: string[] = [];
  const fidelityWarnings = schema.meta?.fidelityWarnings ?? [];
  let simpleGridOrWrap = 0;
  let advancedLayout = 0;
  let unsupportedEffects = 0;
  let complexPaint = 0;

  traverseUi(schema.root, (node) => {
    const maybeNode = node as UISchemaDocument["root"] & {
      effects?: Array<{ type?: string }>;
      fills?: unknown[];
      strokes?: unknown[];
    };
    if (node.type === "frame") {
      const css = node.styleHints?.css ?? {};
      const usesGrid = css.display === "grid";
      const usesWrap = css.flexWrap === "wrap";
      if (usesGrid || usesWrap) {
        const advancedKeys = ["gridTemplateAreas", "gridAutoFlow", "gridAutoColumns", "gridAutoRows"];
        const isAdvanced = advancedKeys.some((key) => typeof css[key] === "string" && css[key].length > 0);
        if (isAdvanced) {
          advancedLayout += 1;
        } else {
          simpleGridOrWrap += 1;
        }
      }
    }
    if (maybeNode.effects?.some((effect) => !["shadow", "blur", "backdrop-blur", "inner-shadow"].includes(effect.type ?? ""))) unsupportedEffects += 1;
    if ((maybeNode.fills?.length ?? 0) > 2 || (maybeNode.strokes?.length ?? 0) > 2) complexPaint += 1;
  });

  if (simpleGridOrWrap > 0) {
    notes.push(`Renderer is approximating ${simpleGridOrWrap} grid/wrap layout node(s).`);
  }
  if (advancedLayout > 0) {
    reasons.push(`Renderer is degrading ${advancedLayout} advanced grid/wrap layout node(s).`);
    structuredReasons.push({
      message: `Renderer is degrading ${advancedLayout} advanced grid/wrap layout node(s).`,
      severity: "degradation",
      suggestion: "Simplify grid layout to basic grid-template-columns/rows without auto-flow or template-areas.",
      category: "renderer",
    });
  }
  if (unsupportedEffects > 0) {
    reasons.push(`Renderer only supports shadow effects, but found ${unsupportedEffects} unsupported effect node(s).`);
    structuredReasons.push({
      message: `Renderer only supports shadow effects, but found ${unsupportedEffects} unsupported effect node(s).`,
      severity: "degradation",
      suggestion: "Replace unsupported effects with shadow or blur equivalents.",
      category: "renderer",
    });
  }
  if (complexPaint > 0) {
    reasons.push(`Renderer simplifies ${complexPaint} complex fill/stroke stack(s).`);
    structuredReasons.push({
      message: `Renderer simplifies ${complexPaint} complex fill/stroke stack(s).`,
      severity: "note",
      suggestion: "Reduce fill/stroke stacks to 2 or fewer layers per node.",
      category: "renderer",
    });
  }

  if (schema.meta?.schemaSource === "source-fallback") {
    notes.push("Renderer is using source-fallback schema instead of runtime capture.");
  }

  if (schema.meta?.schemaSource === "hybrid") {
    reasons.push("Renderer is using hybrid runtime/source schema due to incomplete runtime capture.");
    structuredReasons.push({
      message: "Renderer is using hybrid runtime/source schema due to incomplete runtime capture.",
      severity: "degradation",
      suggestion: "Capture the screen from a live preview with stable data and fully rendered design-system components.",
      category: "renderer",
    });
  }

  if (typeof schema.meta?.fidelityScore === "number" && schema.meta.fidelityScore < 70) {
    reasons.push(`Runtime fidelity score is ${schema.meta.fidelityScore}, below the design-surface threshold.`);
    structuredReasons.push({
      message: `Runtime fidelity score is ${schema.meta.fidelityScore}, below the design-surface threshold.`,
      severity: "degradation",
      suggestion: "Re-capture the screen and verify visible text, styles, and expanded design-system components are present.",
      category: "renderer",
    });
  }

  fidelityWarnings.forEach((warning) => {
    notes.push(`Fidelity: ${warning}`);
  });

  if (reasons.length === 0) {
    return {
      status: "pass",
      reasons,
      structuredReasons,
      notes,
    };
  }

  const severe = reasons.some((reason) =>
    reason.includes("advanced grid/wrap") ||
    reason.includes("hybrid runtime/source schema") ||
    reason.includes("below the design-surface threshold"),
  );
  return {
    status: severe ? "partial" : "pass",
    reasons: severe ? reasons : [],
    structuredReasons: severe ? structuredReasons : [],
    notes: severe ? notes : [...notes, ...reasons],
  };
}

function scoreComponents(records: ReliabilityScenarioRecord[]): ReliabilityComponentScore[] {
  const byComponent = new Map<string, ReliabilityScenarioRecord[]>();
  records.forEach((record) => {
    const existing = byComponent.get(record.componentId) ?? [];
    existing.push(record);
    byComponent.set(record.componentId, existing);
  });

  return Array.from(byComponent.entries())
    .map(([componentId, componentRecords]) => {
      const statuses = componentRecords.map((record) => record.overallStatus);
      const failureCount = componentRecords.reduce((sum, record) => sum + record.failureClass.length, 0);
      const primaryFailureClass = componentRecords.find((record) => record.primaryFailureClass)?.primaryFailureClass;
      let score: ReliabilityComponentScore["score"] = "green";
      if (statuses.some((status) => status === "blocked")) {
        score = "red";
      } else if (statuses.some((status) => status === "fail" || status === "partial")) {
        score = "yellow";
      }

      // Compute confidence
      const hasAnyFail = statuses.some((s) => s === "fail" || s === "blocked");
      const hasAnyPartial = statuses.some((s) => s === "partial");
      let confidence: ReliabilityComponentScore["confidence"] = "high";
      if (hasAnyFail) {
        confidence = "low";
      } else if (hasAnyPartial) {
        confidence = "medium";
      }

      // Collect notes from structured reasons
      const notes: string[] = [];
      for (const record of componentRecords) {
        for (const reason of record.structuredReasons) {
          if (reason.severity === "note") {
            notes.push(reason.message);
          }
        }
      }

      // Compute sub-scores by aggregating per-stage statuses
      const subScores: ComponentSubScores = {
        extractionScore: deriveOverallStatus(componentRecords.map((r) => r.extractionStatus)),
        normalizationScore: deriveOverallStatus(componentRecords.map((r) => r.normalizationStatus)),
        previewScore: deriveOverallStatus(componentRecords.map((r) => r.previewStatus)),
        rendererScore: deriveOverallStatus(componentRecords.map((r) => r.rendererStatus)),
      };

      return {
        componentId,
        score,
        scenarios: componentRecords.length,
        primaryFailureClass,
        failureCount,
        confidence,
        notes,
        subScores,
      };
    })
    .sort((left, right) => {
      if (left.score !== right.score) return left.score.localeCompare(right.score);
      if (left.failureCount !== right.failureCount) return right.failureCount - left.failureCount;
      return left.componentId.localeCompare(right.componentId);
    });
}

export function computeDelta(
  currentScores: ReliabilityComponentScore[],
  previousScores: ReliabilityComponentScore[],
): ReliabilityDelta[] {
  const previousMap = new Map(previousScores.map((s) => [s.componentId, s]));
  const deltas: ReliabilityDelta[] = [];
  const scoreOrder = { green: 0, yellow: 1, red: 2 };

  for (const current of currentScores) {
    const previous = previousMap.get(current.componentId);
    if (!previous) continue;
    const prevOrd = scoreOrder[previous.score];
    const curOrd = scoreOrder[current.score];
    let direction: ReliabilityDelta["direction"] = "unchanged";
    if (curOrd < prevOrd) direction = "improved";
    else if (curOrd > prevOrd) direction = "degraded";
    deltas.push({
      componentId: current.componentId,
      previousScore: previous.score,
      currentScore: current.score,
      direction,
    });
  }

  return deltas;
}

export function generateExecutiveSummary(report: ReliabilityReport): string {
  const { green, yellow, red, totalComponents } = report.summary;
  const parts: string[] = [];

  if (totalComponents === 0) {
    return "No components were audited. Ensure target components exist in the workspace.";
  }

  const healthPct = totalComponents > 0 ? Math.round((green / totalComponents) * 100) : 0;
  parts.push(`${green} of ${totalComponents} components (${healthPct}%) are fully reliable.`);

  if (red > 0) {
    parts.push(`${red} component(s) are blocked and require immediate attention.`);
  } else if (yellow > 0) {
    parts.push(`${yellow} component(s) have degraded reliability and should be reviewed.`);
  } else {
    parts.push("All audited components are passing with no degradations.");
  }

  if (report.summary.releaseGate === "pass") {
    parts.push("The release gate criteria are met.");
  } else {
    parts.push("The release gate criteria are NOT met.");
  }

  return parts.join(" ");
}

export function generateNextSteps(report: ReliabilityReport): string[] {
  const steps: string[] = [];

  // Prioritize blockers from red components
  const redComponents = report.componentScores.filter((s) => s.score === "red");
  if (redComponents.length > 0) {
    const first = redComponents[0];
    steps.push(`Unblock ${first.componentId}: resolve ${first.primaryFailureClass ?? "extraction"} failures to move from red to yellow.`);
  }

  // Top failure class
  if (report.summary.topFailureClasses.length > 0) {
    const top = report.summary.topFailureClasses[0];
    steps.push(`Address the most common failure class "${top.failureClass}" (${top.count} occurrence(s)) across all components.`);
  }

  // Yellow components
  const yellowComponents = report.componentScores.filter((s) => s.score === "yellow");
  if (yellowComponents.length > 0) {
    steps.push(`Improve ${yellowComponents.length} yellow component(s) by resolving their partial/fail scenarios.`);
  }

  // If everything is green
  if (steps.length === 0) {
    steps.push("All components are green. Consider expanding the target component list.");
  }

  return steps.slice(0, 3);
}

export function formatReliabilityMarkdown(report: ReliabilityReport): string {
  const lines: string[] = [
    "# Repo Reliability Report",
    "",
    `Generated: ${report.generatedAt}`,
    `Workspace: ${report.workspaceRoot}`,
    "",
  ];

  // Executive summary
  if (report.executiveSummary) {
    lines.push("## Executive Summary", "", report.executiveSummary, "");
  }

  lines.push(
    "## Scoreboard",
    "",
    `- Green: ${report.summary.green}`,
    `- Yellow: ${report.summary.yellow}`,
    `- Red: ${report.summary.red}`,
    `- Total Components: ${report.summary.totalComponents}`,
    "",
    "## Top Failure Classes",
    "",
  );

  report.summary.topFailureClasses.forEach((entry) => {
    lines.push(`- ${entry.failureClass}: ${entry.count}`);
  });

  lines.push("");
  lines.push(`Release Gate: ${report.summary.releaseGate}`);
  lines.push(`Hard Blocks Remaining: ${report.summary.hardBlocksRemaining}`);
  lines.push("");
  lines.push("## Top Unresolved Patterns");
  lines.push("");
  report.summary.topUnresolvedPatterns.forEach((entry) => {
    lines.push(`- ${entry}`);
  });

  // Delta section
  if (report.delta && report.delta.length > 0) {
    lines.push("", "## Historical Comparison", "");
    const improved = report.delta.filter((d) => d.direction === "improved");
    const degraded = report.delta.filter((d) => d.direction === "degraded");
    const unchanged = report.delta.filter((d) => d.direction === "unchanged");
    if (improved.length > 0) {
      lines.push(`Improved (${improved.length}):`);
      improved.forEach((d) => lines.push(`- ${d.componentId}: ${d.previousScore} -> ${d.currentScore}`));
    }
    if (degraded.length > 0) {
      lines.push(`Degraded (${degraded.length}):`);
      degraded.forEach((d) => lines.push(`- ${d.componentId}: ${d.previousScore} -> ${d.currentScore}`));
    }
    if (unchanged.length > 0) {
      lines.push(`Unchanged (${unchanged.length}):`);
      unchanged.forEach((d) => lines.push(`- ${d.componentId}: ${d.currentScore}`));
    }
  }

  lines.push("", "## Components", "");

  report.componentScores.forEach((componentScore) => {
    lines.push(`### ${componentScore.componentId}`);
    lines.push(`- Score: ${componentScore.score}`);
    lines.push(`- Confidence: ${componentScore.confidence}`);
    lines.push(`- Scenarios Audited: ${componentScore.scenarios}`);
    if (componentScore.primaryFailureClass) {
      lines.push(`- Primary Failure Class: ${componentScore.primaryFailureClass}`);
    }
    lines.push(`- Failure Count: ${componentScore.failureCount}`);
    lines.push(`- Sub-scores: extraction=${componentScore.subScores.extractionScore}, normalization=${componentScore.subScores.normalizationScore}, preview=${componentScore.subScores.previewScore}, renderer=${componentScore.subScores.rendererScore}`);
    if (componentScore.notes.length > 0) {
      lines.push("- Notes:");
      componentScore.notes.forEach((note) => lines.push(`  - ${note}`));
    }

    // Per-component suggestions for yellow/red
    if (componentScore.score === "yellow" || componentScore.score === "red") {
      const componentReasons = report.records
        .filter((r) => r.componentId === componentScore.componentId)
        .flatMap((r) => r.structuredReasons);
      const suggestions = unique(componentReasons.filter((r) => r.suggestion).map((r) => r.suggestion));
      if (suggestions.length > 0) {
        lines.push("- Suggestions:");
        suggestions.forEach((s) => lines.push(`  - ${s}`));
      }
    }

    const records = report.records
      .filter((record) => record.componentId === componentScore.componentId)
      .sort((left, right) => left.scenarioName.localeCompare(right.scenarioName));
    records.forEach((record) => {
      lines.push(
        `  - ${record.scenarioName}: overall=${record.overallStatus}, extraction=${record.extractionStatus}, normalization=${record.normalizationStatus}, preview=${record.previewStatus}, renderer=${record.rendererStatus}`,
      );
      record.failureReasons.forEach((reason) => lines.push(`    - ${reason}`));
    });
    lines.push("");
  });

  // Next steps section
  if (report.nextSteps && report.nextSteps.length > 0) {
    lines.push("## Next Steps", "");
    report.nextSteps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

export async function auditWorkspaceReliability(
  targetComponents = Array.from(DEFAULT_TARGET_COMPONENTS),
): Promise<ReliabilityRunArtifacts> {
  const workspaceRoot = await getWorkspaceRoot();
  const registry = await scanWorkspaceComponents();
  const artifactsRoot = path.join(workspaceRoot, RELIABILITY_SCHEMA_DIR);
  await mkdir(artifactsRoot, { recursive: true });

  const componentMap = new Map(registry.components.map((component) => [component.componentId, component]));
  const records: ReliabilityScenarioRecord[] = [];

  for (const componentId of targetComponents) {
    const registryEntry = componentMap.get(componentId);
    if (!registryEntry) {
      records.push({
        componentId,
        scenarioName: "(undiscovered)",
        extractionStatus: "blocked",
        normalizationStatus: "blocked",
        previewStatus: "blocked",
        rendererStatus: "blocked",
        overallStatus: "blocked",
        primaryFailureClass: "extraction",
        failureClass: ["extraction"],
        failureReasons: ["Component was not discovered during workspace scanning."],
        structuredReasons: [{
          message: "Component was not discovered during workspace scanning.",
          severity: "blocker",
          suggestion: "Ensure the component is exported and located in a scanned directory.",
          category: "extraction",
        }],
        artifacts: {},
      });
      continue;
    }

    const sidecarPath = path.join(workspaceRoot, ".scenario", "sidecars", `${componentId}.scenario.json`);
    const sourceComponentPath = path.join(workspaceRoot, registryEntry.filePath);
    if (!(await fileExists(sidecarPath))) {
      records.push({
        componentId,
        scenarioName: "(missing-sidecar)",
        extractionStatus: "pass",
        normalizationStatus: "blocked",
        previewStatus: "blocked",
        rendererStatus: "blocked",
        overallStatus: "blocked",
        primaryFailureClass: "preview-data",
        failureClass: ["preview-data"],
        failureReasons: ["Component was discovered, but no sidecar exists under .scenario/sidecars."],
        structuredReasons: [{
          message: "Component was discovered, but no sidecar exists under .scenario/sidecars.",
          severity: "blocker",
          suggestion: "Run scenario generation to create a sidecar file for this component.",
          category: "preview-data",
        }],
        artifacts: {
          sourceComponentPath: registryEntry.filePath,
          sidecarPath,
        },
      });
      continue;
    }

    const sidecar = await loadJsonFile<ComponentScenarioFile>(sidecarPath);
    const sourceText = await sourceCache.getSource(sourceComponentPath).catch(() => "");
    const scenarioNames = selectReliabilityScenarios(sidecar);

    for (const scenarioName of scenarioNames) {
      const previewReadiness = assessPreviewReadiness(sidecar, scenarioName, sourceText);
      const failureReasons: string[] = [];
      const structuredReasons: ReliabilityReason[] = [];
      const failureClass: ReliabilityFailureClass[] = [];
      const schemaArtifactBase = `${componentId}.${scenarioName}`;
      let extractionStatus: ReliabilityStatus = "pass";
      let normalizationStatus: ReliabilityStatus = "blocked";
      let previewStatus: ReliabilityStatus = previewReadiness.status.startsWith("blocked") ? "blocked" : "pass";
      let rendererStatus: ReliabilityStatus = "blocked";
      const artifacts = {
        sourceComponentPath: registryEntry.filePath,
        sidecarPath,
      } as ReliabilityScenarioRecord["artifacts"];

      if (previewReadiness.status.startsWith("blocked") && previewReadiness.reasons.length > 0) {
        failureReasons.push(...previewReadiness.reasons.map((reason) => reason.message));
        for (const reason of previewReadiness.reasons) {
          structuredReasons.push({
            message: reason.message,
            severity: "blocker",
            suggestion: reason.category === "object"
              ? "Provide an explicit value for this prop in the scenario or add a default shape."
              : "Review the prop schema and ensure required props have valid values.",
            category: "preview-data",
          });
        }
        failureClass.push("preview-data");
      }

      // Save preview diagnostics
      if (previewReadiness.reasons.length > 0 || previewReadiness.stubbedProps.length > 0) {
        const previewDiagPath = path.join(artifactsRoot, `${schemaArtifactBase}.preview-diagnostics.json`);
        await writeFile(previewDiagPath, `${JSON.stringify(previewReadiness, null, 2)}\n`, "utf8");
        artifacts.previewDiagnosticsPath = previewDiagPath;
      }

      try {
        const extracted = await generateRenderSchemaFromSidecar({
          workspaceRoot,
          sidecarPath,
          scenarioName,
        });
        const extractedSchemaPath = path.join(artifactsRoot, `${schemaArtifactBase}.extracted.json`);
        await writeFile(extractedSchemaPath, `${JSON.stringify(extracted, null, 2)}\n`, "utf8");
        artifacts.extractedSchemaPath = extractedSchemaPath;

        // Save extraction warnings if any exist
        const extractionWarnings = (extracted as unknown as { warnings?: string[] }).warnings;
        if (extractionWarnings && extractionWarnings.length > 0) {
          const warningsPath = path.join(artifactsRoot, `${schemaArtifactBase}.extraction-warnings.json`);
          await writeFile(warningsPath, `${JSON.stringify(extractionWarnings, null, 2)}\n`, "utf8");
          artifacts.extractionWarningsPath = warningsPath;
        }

        const normalized = normalizeSchema(extracted);
        const normalizedSchemaPath = path.join(artifactsRoot, `${schemaArtifactBase}.normalized.json`);
        await writeFile(normalizedSchemaPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
        artifacts.normalizedSchemaPath = normalizedSchemaPath;

        const normalizationAssessment = assessNormalizationReliability(normalized);
        normalizationStatus = normalizationAssessment.status;
        if (normalizationAssessment.reasons.length > 0) {
          failureReasons.push(...normalizationAssessment.reasons);
          structuredReasons.push(...normalizationAssessment.structuredReasons);
          failureClass.push("normalization");
        }

        const rendererAssessment = assessRendererReliability(extracted);
        rendererStatus = rendererAssessment.status;
        if (rendererAssessment.reasons.length > 0) {
          failureReasons.push(...rendererAssessment.reasons);
          structuredReasons.push(...rendererAssessment.structuredReasons);
          failureClass.push("renderer");
        }

        // Always save renderer notes (even for passing components)
        const rendererNotesPath = path.join(artifactsRoot, `${schemaArtifactBase}.renderer-notes.json`);
        await writeFile(rendererNotesPath, `${JSON.stringify(rendererAssessment, null, 2)}\n`, "utf8");
        artifacts.rendererNotesPath = rendererNotesPath;

        if (rendererAssessment.notes.length > 0) {
          artifacts.previewResultPath = rendererNotesPath;
        }
      } catch (error) {
        extractionStatus = "fail";
        normalizationStatus = "blocked";
        rendererStatus = "blocked";
        const errorMsg = error instanceof Error ? error.message : String(error);
        failureReasons.push(errorMsg);
        structuredReasons.push({
          message: errorMsg,
          severity: "blocker",
          suggestion: "Check that the component can be parsed and its schema extracted without errors.",
          category: "extraction",
        });
        failureClass.push("extraction");
      }

      const overallStatus = deriveOverallStatus([
        extractionStatus,
        normalizationStatus,
        previewStatus,
        rendererStatus,
      ]);

      records.push({
        componentId,
        scenarioName,
        extractionStatus,
        normalizationStatus,
        previewStatus,
        rendererStatus,
        overallStatus,
        primaryFailureClass: inferPrimaryFailureClass(
          extractionStatus,
          normalizationStatus,
          previewStatus,
          rendererStatus,
        ),
        failureClass: unique(failureClass),
        failureReasons: unique(failureReasons),
        structuredReasons,
        previewReadiness: previewReadiness.status,
        artifacts,
      });
    }
  }

  const componentScores = scoreComponents(records);
  const topFailureClassMap = new Map<ReliabilityFailureClass, number>();
  const unresolvedPatternCounts = new Map<string, number>();
  records.forEach((record) => {
    record.failureClass.forEach((failure) => {
      topFailureClassMap.set(failure, (topFailureClassMap.get(failure) ?? 0) + 1);
    });
    record.failureReasons.forEach((reason) => {
      unresolvedPatternCounts.set(reason, (unresolvedPatternCounts.get(reason) ?? 0) + 1);
    });
  });

  const report: ReliabilityReport = {
    generatedAt: new Date().toISOString(),
    workspaceRoot,
    targetComponents,
    records,
    componentScores,
    summary: {
      green: componentScores.filter((score) => score.score === "green").length,
      yellow: componentScores.filter((score) => score.score === "yellow").length,
      red: componentScores.filter((score) => score.score === "red").length,
      totalComponents: componentScores.length,
      releaseGate:
        componentScores.length >= targetComponents.length &&
        componentScores.filter((score) => score.score === "green").length >= 7 &&
        componentScores.every((score) => score.score !== "red")
          ? "pass"
          : "fail",
      hardBlocksRemaining: records.filter((record) => record.overallStatus === "blocked").length,
      topFailureClasses: Array.from(topFailureClassMap.entries())
        .map(([failureClass, count]) => ({ failureClass, count }))
        .sort((left, right) => right.count - left.count || left.failureClass.localeCompare(right.failureClass)),
      topUnresolvedPatterns: Array.from(unresolvedPatternCounts.entries())
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .slice(0, 3)
        .map(([reason]) => reason),
    },
  };

  // Generate executive summary and next steps
  report.executiveSummary = generateExecutiveSummary(report);
  report.nextSteps = generateNextSteps(report);

  // Historical comparison: check for existing report
  const reliabilityRoot = path.join(workspaceRoot, RELIABILITY_DIR);
  await mkdir(reliabilityRoot, { recursive: true });
  const jsonPath = path.join(reliabilityRoot, "reliability-report.json");
  const markdownPath = path.join(reliabilityRoot, "reliability-report.md");

  if (await fileExists(jsonPath)) {
    try {
      const previousRaw = await readFile(jsonPath, "utf8");
      const previousReport = JSON.parse(previousRaw) as ReliabilityReport;
      if (previousReport.componentScores) {
        report.delta = computeDelta(componentScores, previousReport.componentScores);
      }
    } catch {
      // Previous report is unreadable, skip delta
    }
  }

  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(markdownPath, formatReliabilityMarkdown(report), "utf8");

  // Write summary.json for quick comparison
  const summaryPath = path.join(reliabilityRoot, "summary.json");
  const summaryData = {
    generatedAt: report.generatedAt,
    scores: componentScores.map((s) => ({
      componentId: s.componentId,
      score: s.score,
      confidence: s.confidence,
      subScores: s.subScores,
    })),
    delta: report.delta ?? [],
    releaseGate: report.summary.releaseGate,
  };
  await writeFile(summaryPath, `${JSON.stringify(summaryData, null, 2)}\n`, "utf8");

  return { report, jsonPath, markdownPath };
}
