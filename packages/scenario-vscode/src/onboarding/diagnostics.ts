import { readFile, access, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { validatePreviewConfig } from "scenario-core";
import type { PreviewConfig } from "scenario-core";

export interface RepoHealthReport {
  runtime: {
    detected: string | null; // "vite", "next", "cra", etc.
    available: boolean;
  };
  css: {
    entries: string[]; // detected CSS entry files
    framework: string | null; // "tailwind", "css-modules", "styled-components", etc.
  };
  components: {
    total: number;
    visual: number;
    providers: number;
    wrappers: number;
    withSidecars: number;
    blocked: number;
  };
  storybook: {
    detected: boolean;
    storyCount: number;
  };
  preview: {
    configExists: boolean;
    configValid: boolean;
    issues: string[];
  };
  overallHealth: "ready" | "needs-config" | "blocked";
  extractability: {
    /** Whether TypeScript/TSX files are parseable. */
    canParse: boolean;
    /** Number of components successfully extracted. */
    extractedCount: number;
    /** Number of components that failed extraction. */
    failedCount: number;
    /** Common failure reasons. */
    topIssues: string[];
  };
  writebackReadiness: {
    /** Whether any components have sidecars. */
    hasSidecars: boolean;
    /** Number of scenarios with writeback-safe changes. */
    safeWritebackCount: number;
    /** Number of scenarios requiring review. */
    reviewRequiredCount: number;
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readPackageJson(
  workspaceRoot: string,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readFile(
      path.join(workspaceRoot, "package.json"),
      "utf8",
    );
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getDeps(
  pkg: Record<string, unknown>,
): Record<string, string> {
  const deps: Record<string, string> = {};
  for (const key of ["dependencies", "devDependencies", "peerDependencies"]) {
    const section = pkg[key];
    if (section && typeof section === "object") {
      Object.assign(deps, section);
    }
  }
  return deps;
}

// ---------------------------------------------------------------------------
// Runtime detection
// ---------------------------------------------------------------------------

export async function detectRuntimeFromRepo(
  workspaceRoot: string,
): Promise<{ detected: string | null; available: boolean }> {
  // Check for vite config files
  for (const name of ["vite.config.ts", "vite.config.js", "vite.config.mts"]) {
    if (await fileExists(path.join(workspaceRoot, name))) {
      return { detected: "vite", available: true };
    }
  }

  // Check for next config files
  for (const name of ["next.config.js", "next.config.mjs", "next.config.ts"]) {
    if (await fileExists(path.join(workspaceRoot, name))) {
      return { detected: "next", available: true };
    }
  }

  // Check package.json for react-scripts (CRA)
  const pkg = await readPackageJson(workspaceRoot);
  if (pkg) {
    const deps = getDeps(pkg);
    if ("react-scripts" in deps) {
      return { detected: "cra", available: true };
    }
    // Fallback: check for webpack config
    if (
      (await fileExists(path.join(workspaceRoot, "webpack.config.js"))) ||
      (await fileExists(path.join(workspaceRoot, "webpack.config.ts")))
    ) {
      return { detected: "webpack", available: true };
    }
  }

  return { detected: null, available: false };
}

// ---------------------------------------------------------------------------
// CSS detection
// ---------------------------------------------------------------------------

export async function detectCssFromRepo(
  workspaceRoot: string,
): Promise<{ entries: string[]; framework: string | null }> {
  const entries: string[] = [];
  let framework: string | null = null;

  // Check for tailwind
  for (const name of [
    "tailwind.config.js",
    "tailwind.config.ts",
    "tailwind.config.cjs",
    "tailwind.config.mjs",
  ]) {
    if (await fileExists(path.join(workspaceRoot, name))) {
      framework = "tailwind";
      break;
    }
  }

  // Check package.json deps for CSS-in-JS
  if (!framework) {
    const pkg = await readPackageJson(workspaceRoot);
    if (pkg) {
      const deps = getDeps(pkg);
      if ("styled-components" in deps) {
        framework = "styled-components";
      } else if ("@emotion/react" in deps || "@emotion/styled" in deps) {
        framework = "emotion";
      }
    }
  }

  // Detect CSS entry files from src/main.tsx or src/index.tsx
  for (const mainFile of ["src/main.tsx", "src/index.tsx", "src/main.ts", "src/index.ts"]) {
    const mainPath = path.join(workspaceRoot, mainFile);
    if (await fileExists(mainPath)) {
      try {
        const source = await readFile(mainPath, "utf8");
        const cssMatches = Array.from(
          source.matchAll(/import\s+['"]([^'"]+\.css)['"]/g),
        );
        for (const match of cssMatches) {
          if (match[1]) entries.push(match[1]);
        }
      } catch {
        // ignore
      }
    }
  }

  // If no CSS-in-JS framework and we found .css files, check for CSS modules usage
  if (!framework && entries.length > 0) {
    // Check for css modules by looking at the detected entries
    const hasModules = entries.some((e) => e.includes(".module."));
    if (hasModules) {
      framework = "css-modules";
    }
  }

  return { entries, framework };
}

// ---------------------------------------------------------------------------
// Storybook detection
// ---------------------------------------------------------------------------

export async function detectStorybookFromRepo(
  workspaceRoot: string,
): Promise<{ detected: boolean; storyCount: number }> {
  const storybookDir = path.join(workspaceRoot, ".storybook");
  const hasStorybookDir = await fileExists(storybookDir);

  // Also check package.json
  let hasStorybookDep = false;
  const pkg = await readPackageJson(workspaceRoot);
  if (pkg) {
    const deps = getDeps(pkg);
    hasStorybookDep = Object.keys(deps).some((d) => d.startsWith("@storybook/"));
  }

  const detected = hasStorybookDir || hasStorybookDep;
  let storyCount = 0;

  if (detected) {
    // Quick count of story files in src/
    storyCount = await countStoryFiles(path.join(workspaceRoot, "src"));
  }

  return { detected, storyCount };
}

async function countStoryFiles(dir: string): Promise<number> {
  let count = 0;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        count += await countStoryFiles(fullPath);
      } else if (
        entry.name.endsWith(".stories.tsx") ||
        entry.name.endsWith(".stories.ts") ||
        entry.name.endsWith(".stories.jsx") ||
        entry.name.endsWith(".stories.js")
      ) {
        count++;
      }
    }
  } catch {
    // Directory doesn't exist or not readable
  }
  return count;
}

// ---------------------------------------------------------------------------
// Preview config validation
// ---------------------------------------------------------------------------

export async function checkPreviewConfig(
  workspaceRoot: string,
): Promise<{ configExists: boolean; configValid: boolean; issues: string[] }> {
  const configCandidates = [
    ".scenario/preview.config.json",
    "scenario.preview.json",
  ];

  for (const candidate of configCandidates) {
    const configPath = path.join(workspaceRoot, candidate);
    if (await fileExists(configPath)) {
      try {
        const raw = JSON.parse(await readFile(configPath, "utf8")) as unknown;
        const validationIssues = validatePreviewConfig(raw);
        const errors = validationIssues.filter((i) => i.severity === "error");
        return {
          configExists: true,
          configValid: errors.length === 0,
          issues: validationIssues.map(
            (i) =>
              `[${i.severity}]${i.path ? ` ${i.path}:` : ""} ${i.message}`,
          ),
        };
      } catch {
        return {
          configExists: true,
          configValid: false,
          issues: ["Config file exists but contains invalid JSON."],
        };
      }
    }
  }

  return { configExists: false, configValid: false, issues: [] };
}

// ---------------------------------------------------------------------------
// Component counting (lightweight — counts .tsx files with uppercase exports)
// ---------------------------------------------------------------------------

export async function countComponents(
  workspaceRoot: string,
): Promise<{
  total: number;
  visual: number;
  providers: number;
  wrappers: number;
  withSidecars: number;
  blocked: number;
}> {
  const srcDir = path.join(workspaceRoot, "src");
  const componentFiles = await collectTsxFiles(srcDir);

  let total = 0;
  let providers = 0;
  let wrappers = 0;
  let blocked = 0;

  for (const filePath of componentFiles) {
    try {
      const source = await readFile(filePath, "utf8");
      // Quick heuristic: count exported components (uppercase named exports)
      const exportMatches = Array.from(
        source.matchAll(/export\s+(?:default\s+)?(?:function|const|class)\s+([A-Z]\w*)/g),
      );
      for (const match of exportMatches) {
        total++;
        const name = match[1] ?? "";
        if (name.endsWith("Provider") || name.endsWith("Context")) {
          providers++;
        } else if (
          name.endsWith("Layout") ||
          name.endsWith("Shell") ||
          name.endsWith("Wrapper")
        ) {
          wrappers++;
        }
      }
    } catch {
      blocked++;
    }
  }

  // Count sidecars
  let withSidecars = 0;
  const sidecarsDir = path.join(workspaceRoot, ".scenario", "sidecars");
  try {
    const sidecarFiles = await readdir(sidecarsDir);
    withSidecars = sidecarFiles.filter((f) => f.endsWith(".scenario.json")).length;
  } catch {
    // No sidecars directory
  }

  const visual = total - providers - wrappers;

  return { total, visual, providers, wrappers, withSidecars, blocked };
}

async function collectTsxFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".git" ||
        entry.name === "dist" ||
        entry.name === "build" ||
        entry.name === ".scenario"
      ) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await collectTsxFiles(fullPath)));
      } else if (entry.name.endsWith(".tsx")) {
        files.push(fullPath);
      }
    }
  } catch {
    // Directory doesn't exist
  }
  return files;
}

// ---------------------------------------------------------------------------
// Overall health calculation
// ---------------------------------------------------------------------------

export function calculateOverallHealth(
  runtime: { available: boolean },
  preview: { configExists: boolean; configValid: boolean },
): "ready" | "needs-config" | "blocked" {
  if (!runtime.available) return "blocked";
  if (!preview.configExists || !preview.configValid) return "needs-config";
  return "ready";
}

// ---------------------------------------------------------------------------
// Main diagnosis entry point
// ---------------------------------------------------------------------------

export async function diagnoseRepo(
  workspaceRoot: string,
): Promise<RepoHealthReport> {
  const [runtime, css, storybook, preview, components] = await Promise.all([
    detectRuntimeFromRepo(workspaceRoot),
    detectCssFromRepo(workspaceRoot),
    detectStorybookFromRepo(workspaceRoot),
    checkPreviewConfig(workspaceRoot),
    countComponents(workspaceRoot),
  ]);

  const overallHealth = calculateOverallHealth(runtime, preview);

  return {
    runtime,
    css,
    components,
    storybook,
    preview,
    overallHealth,
    extractability: {
      canParse: components.total > 0,
      extractedCount: components.visual,
      failedCount: components.blocked,
      topIssues: [],
    },
    writebackReadiness: {
      hasSidecars: components.withSidecars > 0,
      safeWritebackCount: 0,
      reviewRequiredCount: 0,
    },
  };
}
