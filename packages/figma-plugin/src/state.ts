import {
  duplicateScenario,
  generateAiPrompt,
  generateJsonSpec,
  validateScenarioFile,
  updateScenario,
  type ComponentScenario,
  type ComponentScenarioFile,
  type ValidationIssue,
} from "scenario-core";

export interface SelectionContext {
  nodeId: string | null;
  nodeName: string | null;
  nodeType: string | null;
  hasScenarioData: boolean;
  message: string;
}

export interface PluginState {
  scenarioFile: ComponentScenarioFile | null;
  selectedScenarioName: string | null;
  previewTab: "json" | "prompt";
  dataSourceLabel: string;
  issues: ValidationIssue[];
  selectionContext: SelectionContext;
}

export function createInitialState(): PluginState {
  return {
    scenarioFile: null,
    selectedScenarioName: null,
    previewTab: "json",
    dataSourceLabel: "No scenario file loaded",
    issues: [],
    selectionContext: {
      nodeId: null,
      nodeName: null,
      nodeType: null,
      hasScenarioData: false,
      message: "Select a Figma node with saved scenario data or import a scenario JSON file.",
    },
  };
}

export function getSelectedScenario(
  state: PluginState,
): ComponentScenario | undefined {
  if (!state.scenarioFile || !state.selectedScenarioName) {
    return undefined;
  }

  return state.scenarioFile.scenarios.find(
    (scenario) => scenario.scenarioName === state.selectedScenarioName,
  );
}

export function setSelectionContext(
  state: PluginState,
  selectionContext: SelectionContext,
): PluginState {
  return {
    ...state,
    selectionContext,
  };
}

export function setScenarioFile(
  state: PluginState,
  scenarioFile: ComponentScenarioFile,
  dataSourceLabel: string,
): PluginState {
  return {
    ...state,
    scenarioFile: structuredClone(scenarioFile),
    selectedScenarioName: scenarioFile.scenarios[0]?.scenarioName ?? null,
    dataSourceLabel,
    issues: validateScenarioFile(scenarioFile),
  };
}

export function setSelectedScenario(
  state: PluginState,
  scenarioName: string,
): PluginState {
  return {
    ...state,
    selectedScenarioName: scenarioName,
  };
}

export function setPreviewTab(
  state: PluginState,
  previewTab: "json" | "prompt",
): PluginState {
  return {
    ...state,
    previewTab,
  };
}

export function duplicateSelectedScenario(
  state: PluginState,
  newScenarioName: string,
): PluginState {
  if (!state.scenarioFile || !state.selectedScenarioName) {
    return state;
  }

  const scenarioFile = duplicateScenario(
    state.scenarioFile,
    state.selectedScenarioName,
    newScenarioName,
  );

  return {
    ...state,
    scenarioFile,
    selectedScenarioName: newScenarioName,
    issues: validateScenarioFile(scenarioFile),
  };
}

export function updateSelectedScenario(
  state: PluginState,
  patch: Partial<ComponentScenario>,
): PluginState {
  if (!state.scenarioFile || !state.selectedScenarioName) {
    return state;
  }

  const scenarioFile = updateScenario(
    state.scenarioFile,
    state.selectedScenarioName,
    patch,
  );

  return {
    ...state,
    scenarioFile,
    selectedScenarioName: patch.scenarioName ?? state.selectedScenarioName,
    issues: validateScenarioFile(scenarioFile),
  };
}

export function getJsonPreview(state: PluginState): string {
  if (!state.scenarioFile || !state.selectedScenarioName) {
    return "";
  }

  return generateJsonSpec(state.scenarioFile, state.selectedScenarioName);
}

export function getPromptPreview(state: PluginState): string {
  if (!state.scenarioFile || !state.selectedScenarioName) {
    return "";
  }

  return generateAiPrompt({
    componentFile: state.scenarioFile,
    scenarioName: state.selectedScenarioName,
  });
}
