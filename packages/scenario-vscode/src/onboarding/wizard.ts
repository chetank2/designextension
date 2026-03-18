import * as vscode from "vscode";
import path from "node:path";
import { readFile, access } from "node:fs/promises";
import type { PreviewConfig } from "scenario-core";
import { writeDefaultPreviewConfig } from "../preview/config.js";
import {
  detectRuntimeFromRepo,
  detectCssFromRepo,
} from "./diagnostics.js";

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Step 1: Runtime selection
// ---------------------------------------------------------------------------

async function stepSelectRuntime(
  workspaceRoot: string,
): Promise<string | undefined> {
  const detection = await detectRuntimeFromRepo(workspaceRoot);

  const runtimeOptions = ["vite", "next", "cra", "webpack", "storybook"];
  const items: vscode.QuickPickItem[] = runtimeOptions.map((r) => ({
    label: r,
    description:
      r === detection.detected ? "(detected)" : undefined,
    picked: r === detection.detected,
  }));

  const pick = await vscode.window.showQuickPick(items, {
    title: "Step 1/4: Select Runtime",
    placeHolder: detection.detected
      ? `Detected: ${detection.detected}. Confirm or change.`
      : "No runtime detected. Select your build tool.",
  });

  return pick?.label;
}

// ---------------------------------------------------------------------------
// Step 2: CSS entries
// ---------------------------------------------------------------------------

async function stepSelectCss(
  workspaceRoot: string,
): Promise<{ cssEntries: string[]; cssFramework: string | null } | undefined> {
  const detection = await detectCssFromRepo(workspaceRoot);

  const currentEntries = [...detection.entries];
  const cssFramework = detection.framework;

  if (cssFramework) {
    void vscode.window.showInformationMessage(
      `CSS framework detected: ${cssFramework}`,
    );
  }

  if (currentEntries.length > 0) {
    const items: vscode.QuickPickItem[] = currentEntries.map((e) => ({
      label: e,
      picked: true,
    }));

    const picks = await vscode.window.showQuickPick(items, {
      title: "Step 2/4: CSS Entries",
      placeHolder: "Confirm detected CSS entries or deselect to remove.",
      canPickMany: true,
    });

    if (!picks) return undefined; // cancelled

    const selectedEntries = picks.map((p) => p.label);

    // Offer to add more
    const addMore = await vscode.window.showQuickPick(
      [
        { label: "Done", description: "Continue with selected entries" },
        { label: "Add more", description: "Manually add CSS entry paths" },
      ],
      { title: "Step 2/4: CSS Entries" },
    );

    if (addMore?.label === "Add more") {
      const additional = await vscode.window.showInputBox({
        title: "Additional CSS entries",
        prompt: "Enter comma-separated CSS file paths (relative to src/)",
        placeHolder: "e.g. styles/globals.css, theme.css",
      });

      if (additional) {
        const extras = additional
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        selectedEntries.push(...extras);
      }
    }

    return { cssEntries: selectedEntries, cssFramework };
  }

  // No auto-detected entries — ask user
  const input = await vscode.window.showInputBox({
    title: "Step 2/4: CSS Entries",
    prompt: "Enter comma-separated CSS file paths (relative to src/), or leave blank for none",
    placeHolder: "e.g. index.css, App.css",
  });

  if (input === undefined) return undefined; // cancelled

  const entries = input
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return { cssEntries: entries, cssFramework };
}

// ---------------------------------------------------------------------------
// Step 3: Provider/wrapper exclusions
// ---------------------------------------------------------------------------

async function stepSelectExclusions(
  workspaceRoot: string,
): Promise<string[] | undefined> {
  // Detect providers from main entry file
  const detectedProviders: string[] = [];

  for (const mainFile of ["src/main.tsx", "src/index.tsx"]) {
    const mainPath = path.join(workspaceRoot, mainFile);
    if (await fileExists(mainPath)) {
      try {
        const source = await readFile(mainPath, "utf8");
        const importMatches = Array.from(
          source.matchAll(
            /import\s+\{\s*([^}]+)\s*\}\s+from\s+['"][^'"]+['"]/g,
          ),
        );
        for (const match of importMatches) {
          const names = (match[1] ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          for (const name of names) {
            if (
              name.endsWith("Provider") ||
              name.endsWith("Context") ||
              name.endsWith("Layout") ||
              name.endsWith("Shell") ||
              name.endsWith("Wrapper")
            ) {
              detectedProviders.push(name);
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (detectedProviders.length > 0) {
    const items: vscode.QuickPickItem[] = detectedProviders.map((p) => ({
      label: p,
      description: "detected from entry file",
      picked: true,
    }));

    const picks = await vscode.window.showQuickPick(items, {
      title: "Step 3/4: Exclude Providers & Wrappers",
      placeHolder:
        "These components look like providers/wrappers and will be excluded from previews.",
      canPickMany: true,
    });

    if (!picks) return undefined; // cancelled
    return picks.map((p) => p.label);
  }

  // No auto-detected providers — ask user
  const input = await vscode.window.showInputBox({
    title: "Step 3/4: Exclude Providers & Wrappers",
    prompt:
      "Enter comma-separated component names to exclude from previews, or leave blank",
    placeHolder: "e.g. ThemeProvider, AuthContext",
  });

  if (input === undefined) return undefined; // cancelled

  return input
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Step 4: Write config
// ---------------------------------------------------------------------------

async function stepWriteConfig(
  workspaceRoot: string,
  runtime: string,
  cssEntries: string[],
  excludeComponents: string[],
  wrappers: string[],
): Promise<string> {
  const config: PreviewConfig = {
    framework: "react",
    runtime,
    cssEntries,
    excludeComponents,
    preview: {
      wrappers,
      routeWrapper: "MemoryRouter",
    },
    capture: {
      enabled: false,
      include: [],
    },
  };

  const outputPath = await writeDefaultPreviewConfig(workspaceRoot, config);
  return outputPath;
}

// ---------------------------------------------------------------------------
// Main wizard entry point
// ---------------------------------------------------------------------------

export async function runSetupWizard(
  workspaceRoot: string,
): Promise<void> {
  // Step 1: Runtime
  const runtime = await stepSelectRuntime(workspaceRoot);
  if (!runtime) {
    void vscode.window.showWarningMessage("Setup wizard cancelled.");
    return;
  }

  // Step 2: CSS
  const cssResult = await stepSelectCss(workspaceRoot);
  if (!cssResult) {
    void vscode.window.showWarningMessage("Setup wizard cancelled.");
    return;
  }

  // Step 3: Exclusions
  const exclusions = await stepSelectExclusions(workspaceRoot);
  if (exclusions === undefined) {
    void vscode.window.showWarningMessage("Setup wizard cancelled.");
    return;
  }

  // Separate providers (used as wrappers) from non-provider exclusions
  const wrappers = exclusions.filter(
    (name) => name.endsWith("Provider") || name.endsWith("Context"),
  );

  // Step 4: Write config
  const outputPath = await stepWriteConfig(
    workspaceRoot,
    runtime,
    cssResult.cssEntries,
    exclusions,
    wrappers,
  );

  void vscode.window
    .showInformationMessage(
      `Scenario config written to ${path.relative(workspaceRoot, outputPath)}`,
      "Open Config",
    )
    .then(async (choice) => {
      if (choice === "Open Config") {
        const doc = await vscode.workspace.openTextDocument(outputPath);
        await vscode.window.showTextDocument(doc);
      }
    });
}
