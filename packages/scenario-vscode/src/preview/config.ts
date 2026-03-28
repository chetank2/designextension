import * as vscode from "vscode";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import type { PreviewConfig, EnrichedWrapper } from "scenario-core";
import { validatePreviewConfig } from "scenario-core";
import { getPreviewUrlPlaceholder, getPreviewUrlSuggestion } from "./resolve-url.js";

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
    baseUrl: "",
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

/** Known package → CSS entry point mapping */
function detectDesignSystemCss(packageJson: Record<string, unknown>): string[] {
  const knownCssMap: Record<string, string> = {
    "ft-design-system": "ft-design-system/styles.css",
  };
  const deps = {
    ...(typeof packageJson.dependencies === "object" && packageJson.dependencies !== null
      ? packageJson.dependencies as Record<string, string>
      : {}),
    ...(typeof packageJson.devDependencies === "object" && packageJson.devDependencies !== null
      ? packageJson.devDependencies as Record<string, string>
      : {}),
  };
  const entries: string[] = [];
  for (const [pkg, cssPath] of Object.entries(knownCssMap)) {
    if (pkg in deps) {
      entries.push(cssPath);
    }
  }
  return entries;
}

/** Known package → provider mapping */
const KNOWN_PROVIDER_MAP: Record<string, EnrichedWrapper> = {
  "@tanstack/react-query": { name: "QueryClientProvider", importFrom: "@tanstack/react-query" },
  "react-router-dom": { name: "MemoryRouter", importFrom: "react-router-dom" },
};

/** Extract CSS imports from source text */
function extractCssImports(source: string): string[] {
  const matches = Array.from(source.matchAll(/import\s+['"]([^'"]+\.css)['"]/g));
  return matches.map((m) => m[1]).filter((s): s is string => Boolean(s));
}

/** Extract provider/context imports from source text */
function extractProviderImports(
  source: string,
): Array<{ name: string; importFrom: string }> {
  const matches = Array.from(
    source.matchAll(/import\s+\{\s*([^}]+)\s*\}\s+from\s+['"]([^'"]+)['"]/g),
  );
  const builtins = new Set(["QueryClientProvider", "MemoryRouter", "BrowserRouter", "RouterProvider", "StrictMode"]);
  const results: Array<{ name: string; importFrom: string }> = [];

  for (const match of matches) {
    const names = (match[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const specifier = match[2] ?? "";
    for (const name of names) {
      if ((name.endsWith("Provider") || name.endsWith("Context")) && !builtins.has(name)) {
        results.push({ name, importFrom: specifier });
      }
    }
  }
  return results;
}

async function readSourceSafe(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

async function autoDetectConfig(workspaceRoot: string): Promise<PreviewConfig> {
  const config: PreviewConfig = {
    ...DEFAULT_CONFIG,
    cssEntries: [...DEFAULT_CONFIG.cssEntries],
    preview: { ...DEFAULT_CONFIG.preview, wrappers: [...DEFAULT_CONFIG.preview.wrappers] },
    capture: { ...DEFAULT_CONFIG.capture },
  };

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

  // Read source files for scanning
  const mainSource = await readSourceSafe(path.join(workspaceRoot, "src", "main.tsx"));
  const appSource = await readSourceSafe(path.join(workspaceRoot, "src", "App.tsx"));
  const indexSource = await readSourceSafe(path.join(workspaceRoot, "src", "index.tsx"));

  // Detect CSS entries from main, App, and index files
  const allCss = new Set<string>();
  for (const css of extractCssImports(mainSource)) allCss.add(css);
  for (const css of extractCssImports(appSource)) allCss.add(css);
  for (const css of extractCssImports(indexSource)) allCss.add(css);

  // Detect design system CSS from package.json deps
  try {
    const pkgRaw = await readFile(path.join(workspaceRoot, "package.json"), "utf8");
    const packageJson = JSON.parse(pkgRaw) as Record<string, unknown>;
    for (const css of detectDesignSystemCss(packageJson)) allCss.add(css);
  } catch {
    // no package.json
  }

  config.cssEntries = Array.from(allCss);

  // Detect providers from main AND App files
  const builtins = new Set(["QueryClientProvider", "MemoryRouter", "BrowserRouter", "RouterProvider", "StrictMode"]);
  const seenProviders = new Set<string>();

  for (const source of [mainSource, appSource]) {
    for (const provider of extractProviderImports(source)) {
      if (!builtins.has(provider.name) && !seenProviders.has(provider.name)) {
        seenProviders.add(provider.name);
        config.preview.wrappers.push({ name: provider.name, importFrom: provider.importFrom });
      }
    }
  }

  // Add known providers from package.json deps
  try {
    const pkgRaw = await readFile(path.join(workspaceRoot, "package.json"), "utf8");
    const packageJson = JSON.parse(pkgRaw) as Record<string, unknown>;
    const deps = {
      ...(typeof packageJson.dependencies === "object" && packageJson.dependencies !== null
        ? packageJson.dependencies as Record<string, string>
        : {}),
      ...(typeof packageJson.devDependencies === "object" && packageJson.devDependencies !== null
        ? packageJson.devDependencies as Record<string, string>
        : {}),
    };
    for (const [pkg, wrapper] of Object.entries(KNOWN_PROVIDER_MAP)) {
      if (pkg in deps && !seenProviders.has(wrapper.name)) {
        seenProviders.add(wrapper.name);
        config.preview.wrappers.push(wrapper);
      }
    }
  } catch {
    // no package.json
  }

  return config;
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function getConfiguredPreviewBaseUrl(config: PreviewConfig): string | undefined {
  const value = normalizeBaseUrl(config.preview.baseUrl ?? "");
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

export async function setPreviewBaseUrl(
  workspaceRoot: string,
  baseUrl: string,
): Promise<string> {
  const config = await loadPreviewConfig(workspaceRoot);
  return writeDefaultPreviewConfig(workspaceRoot, {
    ...config,
    preview: {
      ...config.preview,
      baseUrl: normalizeBaseUrl(baseUrl),
    },
  });
}

export async function ensurePreviewBaseUrl(
  workspaceRoot: string,
  options?: {
    title?: string;
    prompt?: string;
    placeHolder?: string;
    ignoreFocusOut?: boolean;
  },
): Promise<string | undefined> {
  const config = await loadPreviewConfig(workspaceRoot);
  const configured = getConfiguredPreviewBaseUrl(config);
  if (configured) {
    return configured;
  }

  const suggested = getPreviewUrlSuggestion();
  const input = await vscode.window.showInputBox({
    title: options?.title ?? "Set app preview URL",
    prompt: options?.prompt ?? "Start your app locally, then enter the full URL where it is running.",
    placeHolder: options?.placeHolder ?? getPreviewUrlPlaceholder(),
    value: suggested,
    valueSelection: [0, suggested.length],
    ignoreFocusOut: options?.ignoreFocusOut ?? true,
    validateInput: (value) => {
      const normalized = normalizeBaseUrl(value);
      if (!normalized) return "A running app URL is required.";
      try {
        const parsed = new URL(normalized);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return "Use an http:// or https:// URL.";
        }
        return undefined;
      } catch {
        return `Enter a valid absolute URL, for example ${suggested}`;
      }
    },
  });

  if (!input) {
    return undefined;
  }

  const normalized = normalizeBaseUrl(input);
  await setPreviewBaseUrl(workspaceRoot, normalized);
  return normalized;
}

export function buildScenarioPreviewUrl(
  baseUrl: string,
  generatorVersion: string,
  scenarioName?: string,
): string {
  const root = normalizeBaseUrl(baseUrl);
  const query = new URLSearchParams({
    scenarioToolsVersion: generatorVersion,
    t: String(Date.now()),
  });
  if (scenarioName) {
    query.set("scenario", scenarioName);
  }
  return `${root}/scenario-preview.html?${query.toString()}`;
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
