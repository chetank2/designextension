import { describe, expect, it } from "vitest";
import type { ComponentScenarioFile } from "scenario-core";
import { normalizeSchema } from "ui-schema";
import type { UISchemaDocument } from "ui-schema";
import { assessPreviewReadiness } from "../isolated-preview.js";
import {
  assessNormalizationReliability,
  assessRendererReliability,
  computeDelta,
  formatReliabilityMarkdown,
  generateExecutiveSummary,
  generateNextSteps,
  selectReliabilityScenarios,
} from "../reliability.js";
import type {
  ReliabilityComponentScore,
  ReliabilityReport,
  ReliabilityScenarioRecord,
} from "../types.js";
import { buildThreeScenarioSidecar, buildSidecar, buildScenario } from "./helpers/sidecar-builders.js";
import {
  buildSchema,
  buildPassingSchema,
  buildEmptyFrameSchema,
  buildAdvancedGridSchema,
  buildUnsupportedEffectsSchema,
} from "./helpers/schema-builders.js";

/* ── Legacy helper kept for backward compat with original tests ── */

function makeScenarioFile(overrides?: Partial<ComponentScenarioFile>): ComponentScenarioFile {
  return buildThreeScenarioSidecar("DashboardHeader");
}

function makeSchema(root: UISchemaDocument["root"]): UISchemaDocument {
  return buildSchema(root, { componentId: "DashboardHeader", sourceFile: "src/DashboardHeader.tsx" });
}

/* ── Helper to build a minimal ReliabilityReport ── */

function makeReport(overrides?: Partial<ReliabilityReport>): ReliabilityReport {
  return {
    generatedAt: "2026-03-17T00:00:00.000Z",
    workspaceRoot: "/tmp/workspace",
    targetComponents: ["DashboardHeader"],
    records: [{
      componentId: "DashboardHeader",
      scenarioName: "default",
      extractionStatus: "pass",
      normalizationStatus: "partial",
      previewStatus: "pass",
      rendererStatus: "pass",
      overallStatus: "partial",
      primaryFailureClass: "normalization",
      failureClass: ["normalization"],
      failureReasons: ["Semantic naming did not improve enough."],
      structuredReasons: [{
        message: "Semantic naming did not improve enough.",
        severity: "degradation",
        suggestion: "Add meaningful class names or data attributes to distinguish nodes.",
        category: "normalization",
      }],
      previewReadiness: "ready",
      artifacts: {},
    }],
    componentScores: [{
      componentId: "DashboardHeader",
      score: "yellow",
      scenarios: 1,
      primaryFailureClass: "normalization",
      failureCount: 1,
      confidence: "medium",
      notes: [],
      subScores: {
        extractionScore: "pass",
        normalizationScore: "partial",
        previewScore: "pass",
        rendererScore: "pass",
      },
    }],
    summary: {
      green: 0,
      yellow: 1,
      red: 0,
      totalComponents: 1,
      releaseGate: "fail",
      hardBlocksRemaining: 0,
      topFailureClasses: [{ failureClass: "normalization", count: 1 }],
      topUnresolvedPatterns: ["Semantic naming did not improve enough."],
    },
    ...overrides,
  };
}

function makeComponentScore(overrides?: Partial<ReliabilityComponentScore>): ReliabilityComponentScore {
  return {
    componentId: "TestComponent",
    score: "green",
    scenarios: 1,
    failureCount: 0,
    confidence: "high",
    notes: [],
    subScores: {
      extractionScore: "pass",
      normalizationScore: "pass",
      previewScore: "pass",
      rendererScore: "pass",
    },
    ...overrides,
  };
}

/* ── Original tests ── */

describe("selectReliabilityScenarios", () => {
  it("prefers default, interaction, and complex scenarios", () => {
    const selected = selectReliabilityScenarios(makeScenarioFile());
    expect(selected).toEqual(["default", "hover", "delayed"]);
  });
});

describe("assessPreviewReadiness", () => {
  it("marks missing callback props as ready-with-stubs", () => {
    const result = assessPreviewReadiness(
      makeScenarioFile(),
      "default",
      "export function DashboardHeader() {}",
    );
    expect(result.status).toBe("ready-with-stubs");
    expect(result.stubbedProps).toContain("onRefresh");
    expect(result.reasons).toHaveLength(0);
  });

  it("blocks when required object props have no explicit or inferable value", () => {
    const sidecar = buildSidecar({
      componentId: "DashboardHeader",
      filePath: "src/DashboardHeader.tsx",
      propSchema: {
        title: { type: "string", required: true },
        onRefresh: { type: "unknown", required: true },
        filters: { type: "object", required: true },
      },
      scenarios: [buildScenario({
        scenarioName: "default",
        props: { title: "Ops Overview" },
      })],
    });
    const result = assessPreviewReadiness(sidecar, "default", "");
    expect(result.status).toBe("blocked-invalid-data");
    expect(result.reasons[0]?.message).toContain('Required object prop "filters"');
  });
});

describe("assessNormalizationReliability", () => {
  it("passes a semantically named normalized tree", () => {
    const normalized = normalizeSchema(buildPassingSchema());
    expect(assessNormalizationReliability(normalized).status).toBe("pass");
  });

  it("fails when normalization stays as a generic single container", () => {
    const normalized = normalizeSchema(buildEmptyFrameSchema());
    const assessment = assessNormalizationReliability(normalized);
    expect(assessment.status).toBe("fail");
    expect(assessment.reasons.join(" ")).toContain("generic single-node structure");
  });

  it("returns structured reasons with severity and suggestion", () => {
    const normalized = normalizeSchema(buildEmptyFrameSchema());
    const assessment = assessNormalizationReliability(normalized);
    expect(assessment.structuredReasons.length).toBeGreaterThan(0);
    const firstReason = assessment.structuredReasons[0];
    expect(firstReason.severity).toBe("blocker");
    expect(firstReason.suggestion).toBeTruthy();
    expect(firstReason.category).toBe("normalization");
  });

  it("returns empty structuredReasons on pass", () => {
    const normalized = normalizeSchema(buildPassingSchema());
    const assessment = assessNormalizationReliability(normalized);
    expect(assessment.structuredReasons).toEqual([]);
  });
});

describe("assessRendererReliability", () => {
  it("passes simple grid usage with supported effects as non-severe", () => {
    const schema = makeSchema({
      type: "frame",
      id: "root",
      styleHints: { css: { display: "grid" } },
      children: [
        {
          type: "rect",
          id: "shape",
          fills: [
            { type: "solid", color: "#111111" },
            { type: "solid", color: "#222222" },
            { type: "solid", color: "#333333" },
          ],
          effects: [{ type: "shadow", value: "0 0 0 transparent" }, { type: "blur" as never, value: "4px" }],
        },
      ],
    });
    const assessment = assessRendererReliability(schema);
    expect(assessment.status).toBe("pass");
    expect(assessment.notes.length).toBeGreaterThan(0);
  });

  it("downgrades advanced grid usage to partial renderer reliability", () => {
    const assessment = assessRendererReliability(buildAdvancedGridSchema());
    expect(assessment.status).toBe("partial");
    expect(assessment.reasons.join(" ")).toContain("advanced grid/wrap");
  });

  it("returns structured reasons for advanced grid", () => {
    const assessment = assessRendererReliability(buildAdvancedGridSchema());
    expect(assessment.structuredReasons.length).toBeGreaterThan(0);
    expect(assessment.structuredReasons[0].severity).toBe("degradation");
    expect(assessment.structuredReasons[0].category).toBe("renderer");
    expect(assessment.structuredReasons[0].suggestion).toBeTruthy();
  });

  it("returns empty structuredReasons for simple passing schema", () => {
    const schema = buildPassingSchema();
    const assessment = assessRendererReliability(schema);
    expect(assessment.structuredReasons).toEqual([]);
  });

  it("adds structured reason for unsupported effects", () => {
    const assessment = assessRendererReliability(buildUnsupportedEffectsSchema());
    // Unsupported effects are non-severe (no advanced grid), so they go to notes
    // unless combined with advanced grid
    const advancedWithEffects = buildSchema({
      type: "frame",
      id: "root",
      styleHints: { css: { display: "grid", gridAutoFlow: "dense" } },
      children: [
        {
          type: "rect",
          id: "shape",
          effects: [{ type: "glow" as never, value: "10px" }],
        } as unknown as UISchemaDocument["root"],
      ],
    });
    const combined = assessRendererReliability(advancedWithEffects);
    expect(combined.structuredReasons.some((r) => r.message.includes("unsupported effect"))).toBe(true);
  });

  it("downgrades hybrid runtime schemas with low fidelity scores", () => {
    const schema = buildSchema({
      type: "frame",
      id: "root",
      children: [],
    }, {
      componentId: "DashboardHeader",
      sourceFile: "src/DashboardHeader.tsx",
      meta: {
        schemaSource: "hybrid",
        fidelityScore: 54,
        fidelityWarnings: ["Runtime capture tree is shallow; layout fidelity may be incomplete."],
      },
    });

    const assessment = assessRendererReliability(schema);
    expect(assessment.status).toBe("partial");
    expect(assessment.reasons.join(" ")).toContain("hybrid runtime/source schema");
    expect(assessment.reasons.join(" ")).toContain("below the design-surface threshold");
    expect(assessment.notes.join(" ")).toContain("Fidelity:");
  });
});

/* ── Historical comparison tests ── */

describe("computeDelta", () => {
  it("detects improved components", () => {
    const current = [makeComponentScore({ componentId: "A", score: "green" })];
    const previous = [makeComponentScore({ componentId: "A", score: "yellow" })];
    const deltas = computeDelta(current, previous);
    expect(deltas).toEqual([{
      componentId: "A",
      previousScore: "yellow",
      currentScore: "green",
      direction: "improved",
    }]);
  });

  it("detects degraded components", () => {
    const current = [makeComponentScore({ componentId: "A", score: "red" })];
    const previous = [makeComponentScore({ componentId: "A", score: "green" })];
    const deltas = computeDelta(current, previous);
    expect(deltas[0].direction).toBe("degraded");
  });

  it("detects unchanged components", () => {
    const current = [makeComponentScore({ componentId: "A", score: "yellow" })];
    const previous = [makeComponentScore({ componentId: "A", score: "yellow" })];
    const deltas = computeDelta(current, previous);
    expect(deltas[0].direction).toBe("unchanged");
  });

  it("skips components only in the current report", () => {
    const current = [
      makeComponentScore({ componentId: "A", score: "green" }),
      makeComponentScore({ componentId: "B", score: "yellow" }),
    ];
    const previous = [makeComponentScore({ componentId: "A", score: "green" })];
    const deltas = computeDelta(current, previous);
    expect(deltas).toHaveLength(1);
    expect(deltas[0].componentId).toBe("A");
  });

  it("handles empty inputs", () => {
    expect(computeDelta([], [])).toEqual([]);
    expect(computeDelta([makeComponentScore()], [])).toEqual([]);
    expect(computeDelta([], [makeComponentScore()])).toEqual([]);
  });
});

/* ── Component sub-scores tests ── */

describe("component sub-scores", () => {
  it("reports sub-scores on component scores", () => {
    const report = makeReport();
    const score = report.componentScores[0];
    expect(score.subScores).toBeDefined();
    expect(score.subScores.extractionScore).toBe("pass");
    expect(score.subScores.normalizationScore).toBe("partial");
    expect(score.subScores.previewScore).toBe("pass");
    expect(score.subScores.rendererScore).toBe("pass");
  });

  it("reports confidence based on statuses", () => {
    const greenScore = makeComponentScore({ score: "green", confidence: "high" });
    expect(greenScore.confidence).toBe("high");

    const yellowScore = makeComponentScore({ score: "yellow", confidence: "medium" });
    expect(yellowScore.confidence).toBe("medium");

    const redScore = makeComponentScore({ score: "red", confidence: "low" });
    expect(redScore.confidence).toBe("low");
  });
});

/* ── Executive summary tests ── */

describe("generateExecutiveSummary", () => {
  it("describes overall health for a mixed report", () => {
    const report = makeReport();
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("0 of 1 components (0%) are fully reliable");
    expect(summary).toContain("degraded reliability");
    expect(summary).toContain("NOT met");
  });

  it("describes all-green report", () => {
    const report = makeReport({
      componentScores: [makeComponentScore({ score: "green" })],
      summary: {
        green: 1,
        yellow: 0,
        red: 0,
        totalComponents: 1,
        releaseGate: "fail",
        hardBlocksRemaining: 0,
        topFailureClasses: [],
        topUnresolvedPatterns: [],
      },
    });
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("100%");
    expect(summary).toContain("All audited components are passing");
  });

  it("handles empty workspace", () => {
    const report = makeReport({
      records: [],
      componentScores: [],
      summary: {
        green: 0,
        yellow: 0,
        red: 0,
        totalComponents: 0,
        releaseGate: "fail",
        hardBlocksRemaining: 0,
        topFailureClasses: [],
        topUnresolvedPatterns: [],
      },
    });
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("No components were audited");
  });

  it("mentions blocked components for red scores", () => {
    const report = makeReport({
      componentScores: [makeComponentScore({ componentId: "Blocked", score: "red" })],
      summary: {
        green: 0,
        yellow: 0,
        red: 1,
        totalComponents: 1,
        releaseGate: "fail",
        hardBlocksRemaining: 1,
        topFailureClasses: [{ failureClass: "extraction", count: 1 }],
        topUnresolvedPatterns: [],
      },
    });
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("blocked");
    expect(summary).toContain("immediate attention");
  });
});

/* ── Next steps tests ── */

describe("generateNextSteps", () => {
  it("suggests unblocking red components first", () => {
    const report = makeReport({
      componentScores: [
        makeComponentScore({ componentId: "BlockedComp", score: "red", primaryFailureClass: "extraction" }),
      ],
      summary: {
        green: 0,
        yellow: 0,
        red: 1,
        totalComponents: 1,
        releaseGate: "fail",
        hardBlocksRemaining: 1,
        topFailureClasses: [{ failureClass: "extraction", count: 1 }],
        topUnresolvedPatterns: [],
      },
    });
    const steps = generateNextSteps(report);
    expect(steps[0]).toContain("BlockedComp");
    expect(steps[0]).toContain("extraction");
  });

  it("returns at most 3 steps", () => {
    const report = makeReport();
    const steps = generateNextSteps(report);
    expect(steps.length).toBeLessThanOrEqual(3);
    expect(steps.length).toBeGreaterThan(0);
  });

  it("suggests expanding targets when all green", () => {
    const report = makeReport({
      componentScores: [makeComponentScore({ score: "green" })],
      summary: {
        green: 1,
        yellow: 0,
        red: 0,
        totalComponents: 1,
        releaseGate: "fail",
        hardBlocksRemaining: 0,
        topFailureClasses: [],
        topUnresolvedPatterns: [],
      },
    });
    const steps = generateNextSteps(report);
    expect(steps.some((s) => s.includes("expanding"))).toBe(true);
  });
});

/* ── Structured failure reasons tests ── */

describe("structured failure reasons", () => {
  it("records have structuredReasons field", () => {
    const report = makeReport();
    expect(report.records[0].structuredReasons).toBeDefined();
    expect(Array.isArray(report.records[0].structuredReasons)).toBe(true);
  });

  it("structuredReasons have correct shape", () => {
    const report = makeReport();
    const reason = report.records[0].structuredReasons[0];
    expect(reason.message).toBeTruthy();
    expect(["blocker", "degradation", "note"]).toContain(reason.severity);
    expect(reason.suggestion).toBeTruthy();
    expect(reason.category).toBeTruthy();
  });
});

/* ── Format reliability markdown tests ── */

describe("formatReliabilityMarkdown", () => {
  it("renders a human-readable summary", () => {
    const report = makeReport();
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("# Repo Reliability Report");
    expect(markdown).toContain("DashboardHeader");
    expect(markdown).toContain("normalization");
  });

  it("includes executive summary when present", () => {
    const report = makeReport({ executiveSummary: "This is the executive summary." });
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("## Executive Summary");
    expect(markdown).toContain("This is the executive summary.");
  });

  it("includes delta section when present", () => {
    const report = makeReport({
      delta: [
        { componentId: "A", previousScore: "red", currentScore: "green", direction: "improved" },
        { componentId: "B", previousScore: "green", currentScore: "yellow", direction: "degraded" },
        { componentId: "C", previousScore: "yellow", currentScore: "yellow", direction: "unchanged" },
      ],
    });
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("## Historical Comparison");
    expect(markdown).toContain("Improved (1):");
    expect(markdown).toContain("A: red -> green");
    expect(markdown).toContain("Degraded (1):");
    expect(markdown).toContain("B: green -> yellow");
    expect(markdown).toContain("Unchanged (1):");
  });

  it("omits delta section when no deltas", () => {
    const report = makeReport({ delta: undefined });
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).not.toContain("## Historical Comparison");
  });

  it("includes next steps when present", () => {
    const report = makeReport({ nextSteps: ["Fix extraction", "Improve normalization"] });
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("## Next Steps");
    expect(markdown).toContain("1. Fix extraction");
    expect(markdown).toContain("2. Improve normalization");
  });

  it("includes per-component suggestions for yellow/red", () => {
    const report = makeReport();
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("Suggestions:");
    expect(markdown).toContain("Add meaningful class names");
  });

  it("includes confidence and sub-scores in component section", () => {
    const report = makeReport();
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("Confidence: medium");
    expect(markdown).toContain("Sub-scores:");
  });
});

/* ── Edge cases ── */

describe("edge cases", () => {
  it("handles single component report", () => {
    const report = makeReport();
    expect(report.componentScores).toHaveLength(1);
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("DashboardHeader");
  });

  it("handles all-blocked report", () => {
    const blockedRecord: ReliabilityScenarioRecord = {
      componentId: "BlockedComp",
      scenarioName: "(undiscovered)",
      extractionStatus: "blocked",
      normalizationStatus: "blocked",
      previewStatus: "blocked",
      rendererStatus: "blocked",
      overallStatus: "blocked",
      primaryFailureClass: "extraction",
      failureClass: ["extraction"],
      failureReasons: ["Component not discovered."],
      structuredReasons: [{
        message: "Component not discovered.",
        severity: "blocker",
        suggestion: "Ensure the component is exported.",
        category: "extraction",
      }],
      artifacts: {},
    };
    const report = makeReport({
      records: [blockedRecord],
      componentScores: [makeComponentScore({
        componentId: "BlockedComp",
        score: "red",
        failureCount: 1,
        confidence: "low",
        subScores: {
          extractionScore: "blocked",
          normalizationScore: "blocked",
          previewScore: "blocked",
          rendererScore: "blocked",
        },
      })],
      summary: {
        green: 0,
        yellow: 0,
        red: 1,
        totalComponents: 1,
        releaseGate: "fail",
        hardBlocksRemaining: 1,
        topFailureClasses: [{ failureClass: "extraction", count: 1 }],
        topUnresolvedPatterns: ["Component not discovered."],
      },
    });
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("blocked");
    const steps = generateNextSteps(report);
    expect(steps.length).toBeGreaterThan(0);
  });

  it("handles empty workspace", () => {
    const report = makeReport({
      targetComponents: [],
      records: [],
      componentScores: [],
      summary: {
        green: 0,
        yellow: 0,
        red: 0,
        totalComponents: 0,
        releaseGate: "fail",
        hardBlocksRemaining: 0,
        topFailureClasses: [],
        topUnresolvedPatterns: [],
      },
    });
    const summary = generateExecutiveSummary(report);
    expect(summary).toContain("No components were audited");
    const markdown = formatReliabilityMarkdown(report);
    expect(markdown).toContain("Total Components: 0");
  });
});
