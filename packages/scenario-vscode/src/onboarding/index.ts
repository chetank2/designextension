import * as vscode from "vscode";
import { diagnoseRepo } from "./diagnostics.js";
import { runSetupWizard } from "./wizard.js";
import { checkPreviewConfig } from "./diagnostics.js";

/**
 * Orchestrates the repo initialization flow:
 * 1. Run diagnostics
 * 2. If config already exists, ask if user wants to re-run setup
 * 3. Run the setup wizard
 * 4. Show a summary of what was configured
 * 5. Trigger initial workspace scan
 */
export async function initializeRepo(workspaceRoot: string): Promise<void> {
  // Check if config already exists
  const previewStatus = await checkPreviewConfig(workspaceRoot);

  if (previewStatus.configExists) {
    const choice = await vscode.window.showQuickPick(
      [
        {
          label: "Re-run setup",
          description: "Overwrite existing configuration",
        },
        {
          label: "Show diagnostics",
          description: "View current repo health without changing config",
        },
        {
          label: "Cancel",
          description: "Keep existing configuration",
        },
      ],
      {
        title: "Scenario: Configuration Already Exists",
        placeHolder: "A preview config already exists. What would you like to do?",
      },
    );

    if (!choice || choice.label === "Cancel") {
      return;
    }

    if (choice.label === "Show diagnostics") {
      await vscode.commands.executeCommand("scenarioTools.showRepoDiagnostics");
      return;
    }
  }

  // Run the setup wizard
  await runSetupWizard(workspaceRoot);

  // Run diagnostics after wizard completes to show summary
  const report = await diagnoseRepo(workspaceRoot);

  const statusIcon =
    report.overallHealth === "ready"
      ? "$(check)"
      : report.overallHealth === "needs-config"
        ? "$(warning)"
        : "$(error)";

  const summary = [
    `${statusIcon} Repo Health: ${report.overallHealth}`,
    `Runtime: ${report.runtime.detected ?? "none"}`,
    `CSS: ${report.css.framework ?? "plain CSS"} (${report.css.entries.length} entries)`,
    `Components: ${report.components.total} total, ${report.components.visual} visual`,
  ].join(" | ");

  void vscode.window.showInformationMessage(summary);

  // Trigger workspace scan
  await vscode.commands.executeCommand("scenarioTools.refreshExplorer");
}

/**
 * Show a notification prompting the user to initialize if no config exists.
 * Called during extension activation.
 */
export async function promptIfNoConfig(workspaceRoot: string): Promise<void> {
  const previewStatus = await checkPreviewConfig(workspaceRoot);

  if (!previewStatus.configExists) {
    const choice = await vscode.window.showInformationMessage(
      "Scenario Tools: No configuration found. Run the setup wizard to get started.",
      "Initialize Repo",
      "Dismiss",
    );

    if (choice === "Initialize Repo") {
      await vscode.commands.executeCommand("scenarioTools.initRepo");
    }
  }
}
