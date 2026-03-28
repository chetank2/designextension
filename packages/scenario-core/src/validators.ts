import type {
  ComponentScenario,
  ComponentScenarioFile,
  PreviewConfig,
  Priority,
  ScenarioStatus,
  ValidationIssue,
} from "./types.js";

const validPriorities: Priority[] = ["critical", "standard", "edge"];
const validStatuses: ScenarioStatus[] = ["draft", "approved", "deprecated"];

function pushIssue(
  issues: ValidationIssue[],
  path: string,
  message: string,
  severity: ValidationIssue["severity"],
): void {
  issues.push({ path, message, severity });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateScenarioArrays(
  scenario: ComponentScenario,
  index: number,
  issues: ValidationIssue[],
): void {
  const arrayFields = [
    "visualChanges",
    "preserveBehavior",
    "conditionalLogic",
  ] as const;

  for (const field of arrayFields) {
    const value = scenario[field];
    if (!Array.isArray(value)) {
      pushIssue(
        issues,
        `scenarios[${index}].${field}`,
        `${field} must be an array.`,
        "error",
      );
      continue;
    }

    if (scenario.status === "approved" && value.length === 0) {
      pushIssue(
        issues,
        `scenarios[${index}].${field}`,
        `${field} must not be empty for approved scenarios.`,
        "error",
      );
    }
  }
}

export function validateScenarioFile(
  file: ComponentScenarioFile,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!isNonEmptyString(file.componentId)) {
    pushIssue(issues, "componentId", "componentId is required.", "error");
  }

  if (!isNonEmptyString(file.filePath)) {
    pushIssue(issues, "filePath", "filePath is required.", "error");
  }

  if (!file.propSchema || typeof file.propSchema !== "object") {
    pushIssue(issues, "propSchema", "propSchema is required.", "error");
  }

  if (!Array.isArray(file.editableProps)) {
    pushIssue(
      issues,
      "editableProps",
      "editableProps must be an array.",
      "error",
    );
  } else {
    for (const [index, editableProp] of file.editableProps.entries()) {
      if (!(editableProp in file.propSchema)) {
        pushIssue(
          issues,
          `editableProps[${index}]`,
          `Editable prop "${editableProp}" does not exist in propSchema.`,
          "error",
        );
      }
    }
  }

  if (!Array.isArray(file.scenarios)) {
    pushIssue(issues, "scenarios", "scenarios must be an array.", "error");
    return issues;
  }

  const scenarioNames = new Set<string>();

  file.scenarios.forEach((scenario, index) => {
    if (!isNonEmptyString(scenario.scenarioName)) {
      pushIssue(
        issues,
        `scenarios[${index}].scenarioName`,
        "scenarioName is required.",
        "error",
      );
    } else if (scenarioNames.has(scenario.scenarioName)) {
      pushIssue(
        issues,
        `scenarios[${index}].scenarioName`,
        `Duplicate scenario name "${scenario.scenarioName}".`,
        "error",
      );
    } else {
      scenarioNames.add(scenario.scenarioName);
    }

    if (
      scenario.derivedFrom !== null &&
      typeof scenario.derivedFrom === "string" &&
      !file.scenarios.some(
        (candidate) => candidate.scenarioName === scenario.derivedFrom,
      )
    ) {
      pushIssue(
        issues,
        `scenarios[${index}].derivedFrom`,
        `derivedFrom "${scenario.derivedFrom}" does not reference an existing scenario.`,
        "error",
      );
    }

    if (!validPriorities.includes(scenario.priority)) {
      pushIssue(
        issues,
        `scenarios[${index}].priority`,
        `Invalid priority "${String(scenario.priority)}".`,
        "error",
      );
    }

    if (!validStatuses.includes(scenario.status)) {
      pushIssue(
        issues,
        `scenarios[${index}].status`,
        `Invalid status "${String(scenario.status)}".`,
        "error",
      );
    }

    for (const key of Object.keys(scenario.conditions ?? {})) {
      if (!(key in file.propSchema)) {
        pushIssue(
          issues,
          `scenarios[${index}].conditions.${key}`,
          `Condition key "${key}" does not exist in propSchema.`,
          "warning",
        );
      }
    }

    for (const key of Object.keys(scenario.props ?? {})) {
      if (!(key in file.propSchema)) {
        pushIssue(
          issues,
          `scenarios[${index}].props.${key}`,
          `Prop key "${key}" does not exist in propSchema.`,
          "warning",
        );
      }
    }

    // Variant metadata validation
    const validInteractionStates = ["default", "hover", "active", "focus", "disabled"];
    if (
      scenario.interactionState !== undefined &&
      !validInteractionStates.includes(scenario.interactionState)
    ) {
      pushIssue(
        issues,
        `scenarios[${index}].interactionState`,
        `Invalid interaction state "${String(scenario.interactionState)}".`,
        "error",
      );
    }

    if (
      scenario.linkedBaseVariant !== undefined &&
      typeof scenario.linkedBaseVariant === "string" &&
      !file.scenarios.some(
        (candidate) => candidate.scenarioName === scenario.linkedBaseVariant,
      )
    ) {
      pushIssue(
        issues,
        `scenarios[${index}].linkedBaseVariant`,
        `linkedBaseVariant "${scenario.linkedBaseVariant}" does not reference an existing scenario.`,
        "warning",
      );
    }

    // Check only one default interaction state per group
    if (scenario.variantGroup && scenario.interactionState === "default") {
      const othersInGroup = file.scenarios.filter(
        (s, i) =>
          i !== index &&
          s.variantGroup === scenario.variantGroup &&
          s.interactionState === "default",
      );
      if (othersInGroup.length > 0) {
        pushIssue(
          issues,
          `scenarios[${index}].interactionState`,
          `Multiple "default" interaction states in variant group "${scenario.variantGroup}".`,
          "warning",
        );
      }
    }

    validateScenarioArrays(scenario, index, issues);
  });

  return issues;
}

const validFrameworks = ["react", "vue", "svelte", "angular"];
const validRuntimes = ["vite", "next", "webpack", "storybook"];

export function validatePreviewConfig(config: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!config || typeof config !== "object") {
    pushIssue(issues, "", "Preview config must be a non-null object.", "error");
    return issues;
  }

  const cfg = config as Record<string, unknown>;

  // framework
  if (!isNonEmptyString(cfg.framework)) {
    pushIssue(issues, "framework", "framework is required and must be a non-empty string.", "error");
  } else if (!validFrameworks.includes(cfg.framework)) {
    pushIssue(issues, "framework", `Unknown framework "${cfg.framework}". Expected one of: ${validFrameworks.join(", ")}.`, "warning");
  }

  // runtime
  if (!isNonEmptyString(cfg.runtime)) {
    pushIssue(issues, "runtime", "runtime is required and must be a non-empty string.", "error");
  } else if (!validRuntimes.includes(cfg.runtime)) {
    pushIssue(issues, "runtime", `Unknown runtime "${cfg.runtime}". Expected one of: ${validRuntimes.join(", ")}.`, "warning");
  }

  // cssEntries
  if (cfg.cssEntries !== undefined && !Array.isArray(cfg.cssEntries)) {
    pushIssue(issues, "cssEntries", "cssEntries must be an array of strings.", "error");
  }

  // excludeComponents
  if (cfg.excludeComponents !== undefined && !Array.isArray(cfg.excludeComponents)) {
    pushIssue(issues, "excludeComponents", "excludeComponents must be an array of strings.", "error");
  }

  // preview
  if (cfg.preview !== undefined) {
    if (typeof cfg.preview !== "object" || cfg.preview === null) {
      pushIssue(issues, "preview", "preview must be an object.", "error");
    } else {
      const preview = cfg.preview as Record<string, unknown>;
      if (preview.wrappers !== undefined && !Array.isArray(preview.wrappers)) {
        pushIssue(issues, "preview.wrappers", "preview.wrappers must be an array of strings or wrapper objects.", "error");
      } else if (Array.isArray(preview.wrappers)) {
        for (const wrapper of preview.wrappers) {
          if (typeof wrapper !== "string" && (typeof wrapper !== "object" || wrapper === null || typeof (wrapper as Record<string, unknown>).name !== "string")) {
            pushIssue(issues, "preview.wrappers", "Each wrapper must be a string or an object with at least a 'name' property.", "error");
            break;
          }
        }
      }
      if (preview.routeWrapper !== undefined && typeof preview.routeWrapper !== "string") {
        pushIssue(issues, "preview.routeWrapper", "preview.routeWrapper must be a string.", "error");
      }
      if (preview.baseUrl !== undefined && typeof preview.baseUrl !== "string") {
        pushIssue(issues, "preview.baseUrl", "preview.baseUrl must be a string.", "error");
      }
    }
  }

  // capture
  if (cfg.capture !== undefined) {
    if (typeof cfg.capture !== "object" || cfg.capture === null) {
      pushIssue(issues, "capture", "capture must be an object.", "error");
    } else {
      const capture = cfg.capture as Record<string, unknown>;
      if (capture.enabled !== undefined && typeof capture.enabled !== "boolean") {
        pushIssue(issues, "capture.enabled", "capture.enabled must be a boolean.", "error");
      }
      if (capture.include !== undefined && !Array.isArray(capture.include)) {
        pushIssue(issues, "capture.include", "capture.include must be an array of strings.", "error");
      }
    }
  }

  return issues;
}
