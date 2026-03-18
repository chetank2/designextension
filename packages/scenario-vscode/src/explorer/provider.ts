import * as vscode from "vscode";
import type {
  PreviewComponentEntry,
  PreviewRegistryFile,
  PreviewStateEntry,
  UIModuleEntry,
} from "../types.js";

type ExplorerNode =
  | { type: "module"; module: UIModuleEntry }
  | { type: "component"; module: UIModuleEntry; component: PreviewComponentEntry }
  | { type: "variant-group"; module: UIModuleEntry; component: PreviewComponentEntry; groupName: string; scenarios: PreviewStateEntry[] }
| {
      type: "scenario";
      module: UIModuleEntry;
      component: PreviewComponentEntry;
      scenario: PreviewStateEntry;
    };

const TECHNICAL_LABEL_CONFIG = "showTechnicalLabels";

function loadTechnicalLabelSetting(): boolean {
  return vscode.workspace.getConfiguration("scenarioTools").get<boolean>(TECHNICAL_LABEL_CONFIG, false);
}

export function formatScenarioNodeLabel(scenario: PreviewStateEntry, showTechnical: boolean): string {
  if (showTechnical) return scenario.scenarioName;
  return scenario.variantLabel || scenario.scenarioName;
}

function variantOrderScore(state: PreviewStateEntry): number {
  const interaction = state.interactionState ?? "default";
  if (interaction !== "default") return 1;
  if (state.breakpoint) return 2;
  return 0;
}

function sortVariantStates(states: PreviewStateEntry[]): PreviewStateEntry[] {
  return [...states].sort((left, right) => {
    const score = variantOrderScore(left) - variantOrderScore(right);
    if (score !== 0) return score;
    return left.scenarioName.localeCompare(right.scenarioName);
  });
}

export function groupPreviewStates(states: PreviewStateEntry[]): {
  groups: Array<{ groupName: string; scenarios: PreviewStateEntry[] }>;
  ungrouped: PreviewStateEntry[];
} {
  const grouped = new Map<string, PreviewStateEntry[]>();
  const ungrouped: PreviewStateEntry[] = [];

  for (const state of states) {
    const groupKey = state.variantGroup || state.linkedBaseVariant;
    if (groupKey) {
      const bucket = grouped.get(groupKey) ?? [];
      bucket.push(state);
      grouped.set(groupKey, bucket);
      continue;
    }
    ungrouped.push(state);
  }

  const sortedGroups = Array.from(grouped.entries())
    .map(([groupName, scenarios]) => ({ groupName, scenarios: sortVariantStates(scenarios) }))
    .sort((left, right) => left.groupName.localeCompare(right.groupName));

  return { groups: sortedGroups, ungrouped: sortVariantStates(ungrouped) };
}

function describeVariantGroupSummary(scenarios: PreviewStateEntry[]): string | undefined {
  const baseCount = scenarios.filter((state) => variantOrderScore(state) === 0).length;
  const stateCount = scenarios.filter((state) => variantOrderScore(state) === 1).length;
  const breakpointCount = scenarios.filter((state) => variantOrderScore(state) === 2).length;
  const parts: string[] = [];
  if (baseCount) parts.push(`${baseCount} base`);
  if (stateCount) parts.push(`${stateCount} state${stateCount !== 1 ? "s" : ""}`);
  if (breakpointCount) parts.push(`${breakpointCount} breakpoint${breakpointCount !== 1 ? "s" : ""}`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export class ScenarioExplorerProvider implements vscode.TreeDataProvider<ExplorerNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<ExplorerNode | undefined>();
  readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
  private modules: UIModuleEntry[] = [];
  private showInfrastructure = false;
  private showTechnicalLabels = loadTechnicalLabelSetting();

  setRegistry(registry: PreviewRegistryFile): void {
    this.modules = registry.modules;
    this.showTechnicalLabels = loadTechnicalLabelSetting();
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  refresh(): void {
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  toggleInfrastructure(): void {
    this.showInfrastructure = !this.showInfrastructure;
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  toggleTechnicalLabels(): void {
    this.showTechnicalLabels = !this.showTechnicalLabels;
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  get isShowingInfrastructure(): boolean {
    return this.showInfrastructure;
  }

  getTreeItem(element: ExplorerNode): vscode.TreeItem {
    if (element.type === "module") {
      const totalCount = element.module.components.length;
      const visibleComponents = element.module.components.filter(
        (c) => c.componentKind === "visual-component" || c.componentKind === "layout-shell" || !c.componentKind,
      );
      const visibleCount = visibleComponents.length;
      const item = new vscode.TreeItem(
        element.module.moduleLabel,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = this.showInfrastructure || visibleCount === totalCount
        ? `${totalCount} components`
        : `${visibleCount} of ${totalCount} components`;
      item.tooltip = element.module.sourceRoot;
      item.contextValue = "scenario-module";
      return item;
    }

    if (element.type === "component") {
      const readyCount = element.component.previewStates.filter((state) => state.previewStatus === "ready").length;
      const kind = element.component.componentKind;
      const kindSuffixMap: Record<string, string> = {
        "provider": " [Provider]",
        "wrapper": " [Wrapper]",
        "layout-shell": " [Layout]",
        "hook-adjacent": " [Hook]",
        "non-previewable": " [No Preview]",
      };
      const kindLabel = kind ? (kindSuffixMap[kind] ?? "") : "";
      const storiesBadge = element.component.hasStories ? " [Stories]" : "";
      const item = new vscode.TreeItem(
        element.component.componentId,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = element.component.previewStates.length > 0
        ? `${readyCount}/${element.component.previewStates.length} states${kindLabel}${storiesBadge}`
        : (kindLabel.trim() || "no preview") + storiesBadge;
      item.tooltip = `${element.component.filePath}\nKind: ${kind ?? "unknown"}\n${element.component.warnings.join("\n")}`.trim();
      item.contextValue = "scenario-component";
      item.command = {
        command: "scenarioTools.openComponentCanvas",
        title: "Open Component Canvas",
        arguments: [{
          component: { sidecarPath: element.component.sidecarPath },
        }],
      };
      return item;
    }

    if (element.type === "variant-group") {
      const item = new vscode.TreeItem(
        element.groupName,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.description = describeVariantGroupSummary(element.scenarios)
        ?? `${element.scenarios.length} variants`;
      item.contextValue = "scenario-variant-group";
      return item;
    }

    const item = new vscode.TreeItem(
      formatScenarioNodeLabel(element.scenario, this.showTechnicalLabels),
      vscode.TreeItemCollapsibleState.None,
    );
    const confidenceLabel = element.scenario.dataConfidence
      ? ` · ${element.scenario.dataConfidence}`
      : "";
    const sourceBadge = element.scenario.dataSource === "storybook"
      ? " · storybook"
      : "";
    const stateParts: string[] = [];
    if (element.scenario.interactionState && element.scenario.interactionState !== "default") {
      stateParts.push(element.scenario.interactionState);
    }
    if (element.scenario.breakpoint) {
      stateParts.push(element.scenario.breakpoint);
    }
    const stateSuffix = stateParts.length > 0 ? ` \u00B7 ${stateParts.join(" / ")}` : "";
    item.description = element.scenario.previewStatus === "ready"
      ? (element.scenario.warnings > 0 ? `${element.scenario.warnings} warnings${confidenceLabel}${sourceBadge}${stateSuffix}` : `preview ready${confidenceLabel}${sourceBadge}${stateSuffix}`)
      : `preview blocked${confidenceLabel}${sourceBadge}${stateSuffix}`;
    item.tooltip = [
      element.scenario.description,
      element.scenario.dataSource ? `Data source: ${element.scenario.dataSource}` : undefined,
      element.scenario.dataConfidence ? `Confidence: ${element.scenario.dataConfidence}` : undefined,
      element.scenario.previewMessage,
    ]
      .filter(Boolean)
      .join("\n\n");
    item.contextValue = "scenario-scenario";
    item.command = {
      command: "scenarioTools.openComponentCanvas",
      title: "Open Component Canvas",
      arguments: [element.component.sidecarPath],
    };
    return item;
  }

  private filterComponents(components: PreviewComponentEntry[]): PreviewComponentEntry[] {
    if (this.showInfrastructure) return components;
    return components.filter(
      (c) => c.componentKind === "visual-component" || c.componentKind === "layout-shell" || !c.componentKind,
    );
  }

  getChildren(element?: ExplorerNode): Thenable<ExplorerNode[]> {
    if (!element) {
      // Filter out modules that have 0 visible components after filtering
      const visibleModules = this.modules.filter(
        (module) => this.filterComponents(module.components).length > 0,
      );
      return Promise.resolve(
        visibleModules.map((module) => ({ type: "module" as const, module })),
      );
    }

    if (element.type === "module") {
      const filtered = this.filterComponents(element.module.components);
      return Promise.resolve(
        filtered.map((component) => ({
          type: "component" as const,
          module: element.module,
          component,
        })),
      );
    }

    if (element.type === "component") {
      const { groups, ungrouped } = groupPreviewStates(element.component.previewStates);
      const children: ExplorerNode[] = [
        ...groups.map((group) => ({
          type: "variant-group" as const,
          module: element.module,
          component: element.component,
          groupName: group.groupName,
          scenarios: group.scenarios,
        })),
        ...ungrouped.map((scenario) => ({
          type: "scenario" as const,
          module: element.module,
          component: element.component,
          scenario,
        })),
      ];
      return Promise.resolve(children);
    }

    if (element.type === "variant-group") {
      return Promise.resolve(
        element.scenarios.map((scenario) => ({
          type: "scenario" as const,
          module: element.module,
          component: element.component,
          scenario,
        })),
      );
    }

    return Promise.resolve([]);
  }
}
