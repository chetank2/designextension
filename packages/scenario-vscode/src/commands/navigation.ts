import * as vscode from "vscode";
import { markComponentViewed } from "../explorer.js";
import { openComponentCanvas, openRenderSchemaCanvas } from "../canvas.js";
import { getCachedRegistry } from "../extension/state.js";
import type { TreeItem } from "vscode";

export interface ScenarioExplorerCommandTarget {
  type?: "component" | "scenario";
  component?: {
    sidecarPath?: string;
  };
  scenario?: {
    scenarioName?: string;
    schemaPath?: string;
  };
}

export async function pickComponentSidecarFromRegistry(): Promise<string | undefined> {
  const cachedRegistry = getCachedRegistry();
  if (!cachedRegistry) {
    return undefined;
  }

  const picks = cachedRegistry.modules.flatMap((module) =>
    module.components.map((component) => ({
      label: component.componentId,
      description: module.moduleLabel,
      detail: component.filePath,
      sidecarPath: component.sidecarPath,
    })),
  );

  if (picks.length === 0) {
    return undefined;
  }

  const selection = await vscode.window.showQuickPick(
    picks.sort((left, right) => left.label.localeCompare(right.label)),
    {
      title: "Select a component",
      matchOnDescription: true,
      matchOnDetail: true,
    },
  );

  return selection?.sidecarPath;
}

export async function openScenarioSchemaFromTarget(
  target: string | ScenarioExplorerCommandTarget | TreeItem,
): Promise<void> {
  if (typeof target === "string") {
    await openRenderSchemaCanvas(target);
    return;
  }

  const sidecarPath = (target as ScenarioExplorerCommandTarget)?.component?.sidecarPath;

  if (!sidecarPath) {
    const existingSchemaPath = (target as ScenarioExplorerCommandTarget)?.scenario?.schemaPath;
    if (existingSchemaPath) {
      await openRenderSchemaCanvas(existingSchemaPath);
      return;
    }
    void vscode.window.showErrorMessage(
      "No render schema is available for this scenario yet. Ensure the sidecar and scenario exist.",
    );
    return;
  }

  markComponentViewed(sidecarPath);
  return openComponentCanvas(sidecarPath, getCachedRegistry());
}
