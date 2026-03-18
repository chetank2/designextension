import { readFile, access } from "node:fs/promises";
import path from "node:path";
import type { PreviewConfig } from "scenario-core";
import { validatePreviewConfig } from "scenario-core";

const CONFIG_CANDIDATES = [
  ".scenario/preview.config.json",
  "scenario.preview.json",
];

const DEFAULT_CONFIG: PreviewConfig = {
  framework: "react",
  runtime: "vite",
  cssEntries: [],
  excludeComponents: [],
  preview: {
    wrappers: [],
    routeWrapper: "MemoryRouter",
  },
  capture: {
    enabled: false,
    include: [],
  },
};

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load preview configuration from a repo-local config file.
 * Falls back to sensible defaults if no config is found.
 */
export async function loadPreviewConfig(workspaceRoot: string): Promise<PreviewConfig> {
  for (const candidate of CONFIG_CANDIDATES) {
    const configPath = path.join(workspaceRoot, candidate);
    if (await fileExists(configPath)) {
      try {
        const raw = JSON.parse(await readFile(configPath, "utf8")) as Partial<PreviewConfig>;
        const merged: PreviewConfig = {
          ...DEFAULT_CONFIG,
          ...raw,
          preview: { ...DEFAULT_CONFIG.preview, ...raw.preview },
          capture: { ...DEFAULT_CONFIG.capture, ...raw.capture },
        };

        const issues = validatePreviewConfig(merged);
        for (const issue of issues) {
          const label = issue.severity === "error" ? "ERROR" : "WARN";
          console.warn(`[scenario-preview] config ${label}: ${issue.path ? issue.path + " — " : ""}${issue.message}`);
        }

        return merged;
      } catch {
        // Invalid config — fall through to defaults
      }
    }
  }

  // Auto-detect framework and runtime if no config
  return await autoDetectConfig(workspaceRoot);
}

async function autoDetectConfig(workspaceRoot: string): Promise<PreviewConfig> {
  const config = { ...DEFAULT_CONFIG };

  // Detect runtime
  if (
    await fileExists(path.join(workspaceRoot, "vite.config.ts")) ||
    await fileExists(path.join(workspaceRoot, "vite.config.js"))
  ) {
    config.runtime = "vite";
  } else if (await fileExists(path.join(workspaceRoot, "next.config.js")) ||
             await fileExists(path.join(workspaceRoot, "next.config.mjs"))) {
    config.runtime = "next";
  }

  // Detect CSS entries from main file
  const mainPath = path.join(workspaceRoot, "src", "main.tsx");
  if (await fileExists(mainPath)) {
    try {
      const mainSource = await readFile(mainPath, "utf8");
      const cssMatches = Array.from(
        mainSource.matchAll(/import\s+['"]([^'"]+\.css)['"]/g),
      );
      config.cssEntries = cssMatches
        .map((match) => match[1])
        .filter((s): s is string => Boolean(s));
    } catch {
      // ignore
    }
  }

  // Detect providers from main file
  try {
    const mainSource = await readFile(
      path.join(workspaceRoot, "src", "main.tsx"),
      "utf8",
    );
    const providerMatches = Array.from(
      mainSource.matchAll(/import\s+\{\s*([^}]+)\s*\}\s+from\s+['"]([^'"]+)['"]/g),
    );
    const builtins = new Set(["QueryClientProvider", "MemoryRouter", "BrowserRouter", "RouterProvider", "StrictMode"]);
    for (const match of providerMatches) {
      const names = (match[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      for (const name of names) {
        if (name.endsWith("Provider") && !builtins.has(name)) {
          config.preview.wrappers.push(name);
        }
      }
    }
  } catch {
    // ignore
  }

  return config;
}

/**
 * Write a default preview config to the workspace.
 */
export async function writeDefaultPreviewConfig(
  workspaceRoot: string,
  config: PreviewConfig,
): Promise<string> {
  const { mkdir, writeFile } = await import("node:fs/promises");
  const outputDir = path.join(workspaceRoot, ".scenario");
  await mkdir(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, "preview.config.json");
  await writeFile(outputPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return outputPath;
}
