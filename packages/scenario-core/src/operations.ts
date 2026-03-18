import { cloneScenario } from "./schema.js";
import type { ComponentScenario, ComponentScenarioFile, InteractionState } from "./types.js";

function ensureUniqueScenarioName(
  file: ComponentScenarioFile,
  scenarioName: string,
  ignoreScenarioName?: string,
): void {
  const exists = file.scenarios.some(
    (scenario) =>
      scenario.scenarioName === scenarioName &&
      scenario.scenarioName !== ignoreScenarioName,
  );

  if (exists) {
    throw new Error(`Scenario "${scenarioName}" already exists.`);
  }
}

export function addScenario(
  file: ComponentScenarioFile,
  scenario: ComponentScenario,
): ComponentScenarioFile {
  ensureUniqueScenarioName(file, scenario.scenarioName);

  return {
    ...structuredClone(file),
    scenarios: [...file.scenarios.map(cloneScenario), cloneScenario(scenario)],
  };
}

export function duplicateScenario(
  file: ComponentScenarioFile,
  sourceScenarioName: string,
  newScenarioName: string,
): ComponentScenarioFile {
  ensureUniqueScenarioName(file, newScenarioName);

  const source = file.scenarios.find(
    (scenario) => scenario.scenarioName === sourceScenarioName,
  );

  if (!source) {
    throw new Error(`Scenario "${sourceScenarioName}" does not exist.`);
  }

  const duplicate: ComponentScenario = {
    ...cloneScenario(source),
    scenarioName: newScenarioName,
    derivedFrom: sourceScenarioName,
    status: "draft",
  };

  return {
    ...structuredClone(file),
    scenarios: [...file.scenarios.map(cloneScenario), duplicate],
  };
}

export function updateScenario(
  file: ComponentScenarioFile,
  scenarioName: string,
  patch: Partial<ComponentScenario>,
): ComponentScenarioFile {
  const existing = file.scenarios.find(
    (scenario) => scenario.scenarioName === scenarioName,
  );

  if (!existing) {
    throw new Error(`Scenario "${scenarioName}" does not exist.`);
  }

  const nextName = patch.scenarioName ?? scenarioName;
  ensureUniqueScenarioName(file, nextName, scenarioName);

  return {
    ...structuredClone(file),
    scenarios: file.scenarios.map((scenario) => {
      if (scenario.scenarioName !== scenarioName) {
        return cloneScenario(scenario);
      }

      return {
        ...cloneScenario(scenario),
        ...structuredClone(patch),
      };
    }),
  };
}

export function deleteScenario(
  file: ComponentScenarioFile,
  scenarioName: string,
): ComponentScenarioFile {
  const exists = file.scenarios.some(
    (scenario) => scenario.scenarioName === scenarioName,
  );

  if (!exists) {
    throw new Error(`Scenario "${scenarioName}" does not exist.`);
  }

  return {
    ...structuredClone(file),
    scenarios: file.scenarios
      .filter((scenario) => scenario.scenarioName !== scenarioName)
      .map((scenario, index) => {
        const cloned = cloneScenario(scenario);
        if (cloned.derivedFrom === scenarioName) {
          cloned.derivedFrom = null;
        }
        if (cloned.linkedBaseVariant === scenarioName) {
          cloned.linkedBaseVariant = undefined;
        }
        cloned.sortOrder = index;
        return cloned;
      }),
  };
}

export function reorderScenarios(
  file: ComponentScenarioFile,
  orderedScenarioNames: string[],
): ComponentScenarioFile {
  const scenarioMap = new Map(
    file.scenarios.map((s) => [s.scenarioName, s]),
  );

  const reordered: ComponentScenario[] = [];
  for (const name of orderedScenarioNames) {
    const scenario = scenarioMap.get(name);
    if (scenario) {
      reordered.push(cloneScenario(scenario));
      scenarioMap.delete(name);
    }
  }

  // Append any scenarios not in the ordered list
  for (const scenario of scenarioMap.values()) {
    reordered.push(cloneScenario(scenario));
  }

  return {
    ...structuredClone(file),
    scenarios: reordered.map((scenario, index) => ({
      ...scenario,
      sortOrder: index,
    })),
  };
}

function generateUniqueScenarioName(
  file: ComponentScenarioFile,
  baseName: string,
): string {
  const existingNames = new Set(file.scenarios.map((s) => s.scenarioName));
  if (!existingNames.has(baseName)) return baseName;

  let counter = 2;
  while (existingNames.has(`${baseName}_${counter}`)) {
    counter++;
  }
  return `${baseName}_${counter}`;
}

export function createVariantFromScenario(
  file: ComponentScenarioFile,
  sourceScenarioName: string,
  config: {
    variantLabel?: string;
    variantGroup?: string;
    interactionState?: InteractionState;
    breakpoint?: string;
  },
): ComponentScenarioFile {
  const source = file.scenarios.find(
    (s) => s.scenarioName === sourceScenarioName,
  );

  if (!source) {
    throw new Error(`Scenario "${sourceScenarioName}" does not exist.`);
  }

  // Generate a machine-stable name from label or source
  const labelBase = config.variantLabel
    ? config.variantLabel.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")
    : sourceScenarioName;
  const newName = generateUniqueScenarioName(file, labelBase);

  const newScenario: ComponentScenario = {
    ...cloneScenario(source),
    scenarioName: newName,
    derivedFrom: sourceScenarioName,
    status: "draft",
    variantLabel: config.variantLabel ?? source.variantLabel,
    variantGroup: config.variantGroup ?? source.variantGroup,
    interactionState: config.interactionState,
    linkedBaseVariant: config.interactionState && config.interactionState !== "default"
      ? sourceScenarioName
      : undefined,
    breakpoint: config.breakpoint,
    variantSource: "manual",
    sortOrder: source.sortOrder != null ? source.sortOrder + 1 : sourceIndexSortOrder(file, sourceScenarioName) + 1,
  };

  // Place new variant after its source
  const sourceIndex = file.scenarios.findIndex(
    (s) => s.scenarioName === sourceScenarioName,
  );

  const scenarios = file.scenarios.map(cloneScenario);
  scenarios.splice(sourceIndex + 1, 0, newScenario);

  return {
    ...structuredClone(file),
    scenarios,
  };
}

function sourceIndexSortOrder(
  file: ComponentScenarioFile,
  scenarioName: string,
): number {
  return file.scenarios.findIndex((scenario) => scenario.scenarioName === scenarioName);
}

export function createInteractionVariant(
  file: ComponentScenarioFile,
  sourceScenarioName: string,
  state: InteractionState,
): ComponentScenarioFile {
  const source = file.scenarios.find(
    (s) => s.scenarioName === sourceScenarioName,
  );

  if (!source) {
    throw new Error(`Scenario "${sourceScenarioName}" does not exist.`);
  }

  const sourceLabel = source.variantLabel || source.scenarioName;
  const stateLabel = state.charAt(0).toUpperCase() + state.slice(1);
  const variantLabel = `${sourceLabel} \u00B7 ${stateLabel}`;
  const group = source.variantGroup || sourceScenarioName;

  return createVariantFromScenario(file, sourceScenarioName, {
    variantLabel,
    variantGroup: group,
    interactionState: state,
  });
}

export function renameVariant(
  file: ComponentScenarioFile,
  scenarioName: string,
  nextLabel: string,
): ComponentScenarioFile {
  return updateScenario(file, scenarioName, {
    variantLabel: nextLabel,
  });
}
