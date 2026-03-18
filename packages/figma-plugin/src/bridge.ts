import type { ComponentScenarioFile } from "scenario-core";
import type { SelectionContext } from "./state.js";

export type PluginMessage =
  | { type: "selection-context"; context: SelectionContext }
  | {
      type: "selection-scenario-loaded";
      scenarioFile: ComponentScenarioFile;
      sourceLabel: string;
    }
  | {
      type: "selection-scenario-saved";
      sourceLabel: string;
      context: SelectionContext;
    }
  | { type: "plugin-error"; message: string };

export function copyText(value: string): Promise<void> {
  return navigator.clipboard.writeText(value);
}

export function notifyHost(message: string): void {
  parent.postMessage({ pluginMessage: { type: "notify", message } }, "*");
}

export function requestSelectionContext(): void {
  parent.postMessage(
    { pluginMessage: { type: "request-selection-context" } },
    "*",
  );
}

export function requestLoadSelectionScenario(): void {
  parent.postMessage(
    { pluginMessage: { type: "load-selection-scenario" } },
    "*",
  );
}

export function requestSaveSelectionScenario(
  scenarioFile: ComponentScenarioFile,
): void {
  parent.postMessage(
    { pluginMessage: { type: "save-selection-scenario", scenarioFile } },
    "*",
  );
}

export function subscribeToPluginMessages(
  listener: (message: PluginMessage) => void,
): void {
  window.onmessage = (event: MessageEvent<{ pluginMessage?: PluginMessage }>) => {
    const pluginMessage = event.data?.pluginMessage;
    if (pluginMessage) {
      listener(pluginMessage);
    }
  };
}
