import uiHtml from "./ui.html";

const PLUGIN_DATA_KEY = "scenario-file";

figma.showUI(uiHtml, { width: 960, height: 720 });

function getSelectionContext() {
  const node = figma.currentPage.selection[0];

  if (!node) {
    return {
      nodeId: null,
      nodeName: null,
      nodeType: null,
      hasScenarioData: false,
      message: "No Figma layer selected.",
    };
  }

  const hasScenarioData = Boolean(node.getPluginData(PLUGIN_DATA_KEY));

  return {
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
    hasScenarioData,
    message: hasScenarioData
      ? `Selected ${node.type} "${node.name}" contains saved scenario data.`
      : `Selected ${node.type} "${node.name}" does not contain saved scenario data yet.`,
  };
}

function postSelectionContext(): void {
  figma.ui.postMessage({
    type: "selection-context",
    context: getSelectionContext(),
  });
}

figma.on("selectionchange", () => {
  postSelectionContext();
});

figma.ui.onmessage = (
  message: {
    type: string;
    message?: string;
    scenarioFile?: unknown;
  },
) => {
  if (message.type === "notify" && message.message) {
    figma.notify(message.message);
    return;
  }

  if (message.type === "request-selection-context") {
    postSelectionContext();
    return;
  }

  if (message.type === "load-selection-scenario") {
    const node = figma.currentPage.selection[0];
    if (!node) {
      figma.ui.postMessage({
        type: "plugin-error",
        message: "Select a Figma layer before loading saved scenario data.",
      });
      return;
    }

    const raw = node.getPluginData(PLUGIN_DATA_KEY);
    if (!raw) {
      figma.ui.postMessage({
        type: "plugin-error",
        message: `No scenario data saved on ${node.type} "${node.name}".`,
      });
      return;
    }

    figma.ui.postMessage({
      type: "selection-scenario-loaded",
      scenarioFile: JSON.parse(raw),
      sourceLabel: `Loaded from selected ${node.type.toLowerCase()} "${node.name}"`,
    });
    return;
  }

  if (message.type === "save-selection-scenario") {
    const node = figma.currentPage.selection[0];
    if (!node) {
      figma.ui.postMessage({
        type: "plugin-error",
        message: "Select a Figma layer before saving scenario data.",
      });
      return;
    }

    node.setPluginData(PLUGIN_DATA_KEY, JSON.stringify(message.scenarioFile ?? {}));
    figma.ui.postMessage({
      type: "selection-scenario-saved",
      sourceLabel: `Saved to selected ${node.type.toLowerCase()} "${node.name}"`,
      context: getSelectionContext(),
    });
  }
};

postSelectionContext();
