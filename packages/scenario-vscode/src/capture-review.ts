import type { ComponentScenarioFile } from "scenario-core";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CapturedPropDiff {
  propName: string;
  existingValue: unknown;
  capturedValue: unknown;
  action: "add" | "update" | "keep";
}

export interface CapturedPropsReview {
  componentId: string;
  scenarioName: string;
  capturedProps: Record<string, unknown>;
  existingProps: Record<string, unknown>;
  diff: CapturedPropDiff[];
}

// ---------------------------------------------------------------------------
// Build a review diff comparing captured props against existing scenario props
// ---------------------------------------------------------------------------

export function buildCaptureReview(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  capturedProps: Record<string, unknown>,
): CapturedPropsReview {
  const scenario = sidecar.scenarios.find(
    (s) => s.scenarioName === scenarioName,
  );

  const existingProps: Record<string, unknown> = scenario
    ? { ...scenario.conditions, ...scenario.props }
    : {};

  const diff: CapturedPropDiff[] = [];

  // Walk captured props to determine action for each
  for (const [propName, capturedValue] of Object.entries(capturedProps)) {
    if (!(propName in existingProps)) {
      diff.push({
        propName,
        existingValue: undefined,
        capturedValue,
        action: "add",
      });
    } else {
      const existingValue = existingProps[propName];
      const matches = JSON.stringify(existingValue) === JSON.stringify(capturedValue);
      diff.push({
        propName,
        existingValue,
        capturedValue,
        action: matches ? "keep" : "update",
      });
    }
  }

  return {
    componentId: sidecar.componentId,
    scenarioName,
    capturedProps,
    existingProps,
    diff,
  };
}

// ---------------------------------------------------------------------------
// Apply a review — only "add" and "update" actions are written
// ---------------------------------------------------------------------------

export function applyCaptureReview(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  review: CapturedPropsReview,
): ComponentScenarioFile {
  // Deep clone to preserve immutability
  const result: ComponentScenarioFile = JSON.parse(JSON.stringify(sidecar));

  const scenario = result.scenarios.find(
    (s) => s.scenarioName === scenarioName,
  );
  if (!scenario) {
    return result;
  }

  for (const entry of review.diff) {
    if (entry.action === "add" || entry.action === "update") {
      scenario.props[entry.propName] = entry.capturedValue;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Promote a single prop from mockData to props in the given scenario
// ---------------------------------------------------------------------------

export function promoteToDefault(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  propName: string,
): ComponentScenarioFile {
  // Deep clone to preserve immutability
  const result: ComponentScenarioFile = JSON.parse(JSON.stringify(sidecar));

  const scenario = result.scenarios.find(
    (s) => s.scenarioName === scenarioName,
  );
  if (!scenario) {
    return result;
  }

  if (!scenario.mockData || !(propName in scenario.mockData)) {
    return result;
  }

  scenario.props[propName] = scenario.mockData[propName];
  delete scenario.mockData[propName];

  return result;
}
