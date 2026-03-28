import * as vscode from "vscode";
import type {
  ComponentProcessingPhase,
  ComponentProcessingState,
  PreviewComponentEntry,
  PreviewRegistryFile,
  PreviewStateEntry,
  UIModuleEntry,
} from "../types.js";

type ExplorerNode =
  | { type: "summary" }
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

/**
 * Create a ThemeIcon. The legacy `vscode` npm package type stubs mark the
 * constructor as private, but the real VS Code API constructor is public.
 * We cast through `unknown` to work around the stale typings.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ThemeIconCtor = vscode.ThemeIcon as any;
function makeThemeIcon(id: string, color?: vscode.ThemeColor): vscode.ThemeIcon {
  return new ThemeIconCtor(id, color) as vscode.ThemeIcon;
}

/** Icon + color mapping for component processing phases. */
function getProcessingIcon(phase: ComponentProcessingPhase): vscode.ThemeIcon {
  switch (phase) {
    case "scanning":
      return makeThemeIcon("loading~spin");
    case "generating":
      return makeThemeIcon("sync~spin");
    case "capturing":
      return makeThemeIcon("sync~spin");
    case "ready":
      return makeThemeIcon("check", new vscode.ThemeColor("testing.iconPassed"));
    case "partial":
      return makeThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"));
    case "error":
      return makeThemeIcon("error", new vscode.ThemeColor("list.errorForeground"));
  }
}

/** Description suffix for in-progress processing phases. */
function getProcessingDescription(state: ComponentProcessingState): string | undefined {
  switch (state.phase) {
    case "scanning":
      return "Scanning...";
    case "generating":
      return "Generating...";
    case "capturing": {
      const prog = state.captureProgress;
      return prog ? `Capturing (${prog.done}/${prog.total})...` : "Capturing...";
    }
    case "ready":
    case "partial":
    case "error":
      return undefined;
  }
}

export class ScenarioExplorerProvider implements vscode.TreeDataProvider<ExplorerNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<ExplorerNode | undefined>();
  readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
  private modules: UIModuleEntry[] = [];
  private showInfrastructure = false;
  private showTechnicalLabels = loadTechnicalLabelSetting();
  private processingStates = new Map<string, ComponentProcessingState>();
  private _globalPhase: "idle" | "scanning" | "processing" | "ready" = "idle";

  setGlobalPhase(phase: "idle" | "scanning" | "processing" | "ready"): void {
    this._globalPhase = phase;
  }

  setRegistry(registry: PreviewRegistryFile): void {
    this.modules = registry.modules;
    this.showTechnicalLabels = loadTechnicalLabelSetting();
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  refresh(): void {
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  setProcessingState(componentId: string, state: ComponentProcessingState): void {
    this.processingStates.set(componentId, state);
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  getProcessingState(componentId: string): ComponentProcessingState | undefined {
    return this.processingStates.get(componentId);
  }

  clearProcessingStates(): void {
    this.processingStates.clear();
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

  /** Compute the summary counts for all visible components. */
  private computeSummaryCounts(): { ready: number; total: number } {
    let ready = 0;
    let total = 0;
    for (const mod of this.modules) {
      const filtered = this.filterComponents(mod.components);
      for (const comp of filtered) {
        total++;
        const procState = this.processingStates.get(comp.componentId);
        if (procState) {
          if (procState.phase === "ready" || procState.phase === "partial") {
            ready++;
          }
        } else {
          // No processing state — count as ready if it has preview states ready
          const allReady = comp.previewStates.length > 0 &&
            comp.previewStates.every((s) => s.previewStatus === "ready");
          if (allReady) ready++;
        }
      }
    }
    return { ready, total };
  }

  getTreeItem(element: ExplorerNode): vscode.TreeItem {
    if (element.type === "summary") {
      const { ready, total } = this.computeSummaryCounts();
      const item = new vscode.TreeItem(
        `\u{1F4CA} ${ready} of ${total} components ready`,
        vscode.TreeItemCollapsibleState.None,
      );
      item.contextValue = "scenario-summary";
      item.tooltip = `${ready} components are ready for preview out of ${total} total.`;
      return item;
    }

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

      // Apply processing state icon and description
      const procState = this.processingStates.get(element.component.componentId);
      if (procState) {
        item.iconPath = getProcessingIcon(procState.phase);
        const procDesc = getProcessingDescription(procState);
        if (procDesc) {
          // In-progress: show processing description instead of normal description
          item.description = procDesc;
        } else if (procState.phase === "error") {
          item.description = procState.error ?? "Error";
        } else {
          // ready / partial — show normal description
          item.description = element.component.previewStates.length > 0
            ? `${readyCount}/${element.component.previewStates.length} states${kindLabel}${storiesBadge}`
            : (kindLabel.trim() || "no preview") + storiesBadge;
        }
      } else {
        // No processing state — determine icon from component data
        const hasScenarios = element.component.previewStates.length > 0;
        if (hasScenarios && readyCount > 0) {
          // Component has scenarios and at least some are ready — show green check
          item.iconPath = readyCount === element.component.previewStates.length
            ? makeThemeIcon("check", new vscode.ThemeColor("testing.iconPassed"))
            : makeThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"));
        } else if (this._globalPhase === "idle" || this._globalPhase === "ready") {
          // Pipeline finished but no scenarios — show error
          item.iconPath = makeThemeIcon("circle-outline", new vscode.ThemeColor("disabledForeground"));
        } else {
          // Pipeline still running — show spinner
          item.iconPath = makeThemeIcon("loading~spin", new vscode.ThemeColor("disabledForeground"));
        }
        item.description = hasScenarios
          ? `${readyCount}/${element.component.previewStates.length} states${kindLabel}${storiesBadge}`
          : (kindLabel.trim() || "no preview") + storiesBadge;
      }

      item.tooltip = `${element.component.filePath}\nKind: ${kind ?? "unknown"}\n${element.component.warnings.join("\n")}`.trim();
      item.contextValue = "scenario-component";

      // Gate click behavior based on processing state
      const phase = procState?.phase;
      if (phase === "scanning" || phase === "generating" || phase === "capturing") {
        item.command = {
          command: "scenarioTools.showComponentStatus",
          title: "Show Component Status",
          arguments: [element.component.componentId],
        };
      } else if (phase === "error") {
        item.command = {
          command: "scenarioTools.showComponentError",
          title: "Show Component Error",
          arguments: [element.component.componentId, procState?.error],
        };
      } else {
        // ready, partial, or no state — open canvas
        item.command = {
          command: "scenarioTools.openComponentCanvas",
          title: "Open Component Canvas",
          arguments: [{
            component: { sidecarPath: element.component.sidecarPath },
          }],
        };
      }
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

      const children: ExplorerNode[] = [];

      // Insert summary node at the top when there are modules
      if (visibleModules.length > 0) {
        children.push({ type: "summary" as const });
      }

      children.push(
        ...visibleModules.map((module) => ({ type: "module" as const, module })),
      );

      return Promise.resolve(children);
    }

    if (element.type === "summary") {
      return Promise.resolve([]);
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
