import { describe, it, expect, afterEach } from "vitest";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  detectRuntimeFromRepo,
  detectCssFromRepo,
  detectStorybookFromRepo,
  checkPreviewConfig,
  countComponents,
  calculateOverallHealth,
  diagnoseRepo,
} from "../onboarding/diagnostics.js";

// Helper: create a unique temp directory for each test
let tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = path.join(
    tmpdir(),
    `scenario-onboard-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  await mkdir(dir, { recursive: true });
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  tempDirs = [];
});

// ===========================================================================
// Runtime detection
// ===========================================================================
describe("detectRuntimeFromRepo", () => {
  it("detects vite from vite.config.ts", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("vite");
    expect(result.available).toBe(true);
  });

  it("detects vite from vite.config.js", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.js"), "export default {}", "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("vite");
    expect(result.available).toBe(true);
  });

  it("detects next from next.config.js", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "next.config.js"),
      "module.exports = {}",
      "utf8",
    );

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("next");
    expect(result.available).toBe(true);
  });

  it("detects next from next.config.mjs", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "next.config.mjs"),
      "export default {}",
      "utf8",
    );

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("next");
    expect(result.available).toBe(true);
  });

  it("detects cra from react-scripts in package.json", async () => {
    const root = await makeTempDir();
    const pkg = {
      dependencies: { "react-scripts": "5.0.0" },
    };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("cra");
    expect(result.available).toBe(true);
  });

  it("returns null when no runtime is found", async () => {
    const root = await makeTempDir();

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBeNull();
    expect(result.available).toBe(false);
  });

  it("prefers vite over cra when both exist", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");
    const pkg = { dependencies: { "react-scripts": "5.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("vite");
  });
});

// ===========================================================================
// CSS detection
// ===========================================================================
describe("detectCssFromRepo", () => {
  it("detects tailwind from tailwind.config.js", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "tailwind.config.js"),
      "module.exports = {}",
      "utf8",
    );

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("tailwind");
  });

  it("detects tailwind from tailwind.config.ts", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "tailwind.config.ts"),
      "export default {}",
      "utf8",
    );

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("tailwind");
  });

  it("detects styled-components from package.json", async () => {
    const root = await makeTempDir();
    const pkg = { dependencies: { "styled-components": "^6.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("styled-components");
  });

  it("detects emotion from package.json", async () => {
    const root = await makeTempDir();
    const pkg = { dependencies: { "@emotion/react": "^11.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("emotion");
  });

  it("detects CSS entries from src/main.tsx imports", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "main.tsx"),
      `import './index.css'\nimport './App.css'\n`,
      "utf8",
    );

    const result = await detectCssFromRepo(root);
    expect(result.entries).toContain("./index.css");
    expect(result.entries).toContain("./App.css");
  });

  it("returns empty when no CSS is found", async () => {
    const root = await makeTempDir();

    const result = await detectCssFromRepo(root);
    expect(result.entries).toEqual([]);
    expect(result.framework).toBeNull();
  });
});

// ===========================================================================
// Storybook detection
// ===========================================================================
describe("detectStorybookFromRepo", () => {
  it("detects storybook from .storybook directory", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".storybook"), { recursive: true });

    const result = await detectStorybookFromRepo(root);
    expect(result.detected).toBe(true);
  });

  it("detects storybook from @storybook/* deps", async () => {
    const root = await makeTempDir();
    const pkg = { devDependencies: { "@storybook/react": "^7.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectStorybookFromRepo(root);
    expect(result.detected).toBe(true);
  });

  it("counts story files in src/", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".storybook"), { recursive: true });
    await mkdir(path.join(root, "src", "components"), { recursive: true });
    await writeFile(
      path.join(root, "src", "components", "Button.stories.tsx"),
      "export default {}",
      "utf8",
    );
    await writeFile(
      path.join(root, "src", "components", "Card.stories.tsx"),
      "export default {}",
      "utf8",
    );

    const result = await detectStorybookFromRepo(root);
    expect(result.detected).toBe(true);
    expect(result.storyCount).toBe(2);
  });

  it("returns not detected when no storybook", async () => {
    const root = await makeTempDir();

    const result = await detectStorybookFromRepo(root);
    expect(result.detected).toBe(false);
    expect(result.storyCount).toBe(0);
  });
});

// ===========================================================================
// Preview config check
// ===========================================================================
describe("checkPreviewConfig", () => {
  it("returns configExists: false when no config file", async () => {
    const root = await makeTempDir();

    const result = await checkPreviewConfig(root);
    expect(result.configExists).toBe(false);
    expect(result.configValid).toBe(false);
    expect(result.issues).toEqual([]);
  });

  it("returns configValid: true for a valid config", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".scenario"), { recursive: true });
    const config = {
      framework: "react",
      runtime: "vite",
      cssEntries: [],
      excludeComponents: [],
      preview: { wrappers: [], routeWrapper: "MemoryRouter" },
      capture: { enabled: false, include: [] },
    };
    await writeFile(
      path.join(root, ".scenario", "preview.config.json"),
      JSON.stringify(config),
      "utf8",
    );

    const result = await checkPreviewConfig(root);
    expect(result.configExists).toBe(true);
    expect(result.configValid).toBe(true);
  });

  it("returns issues for an invalid config", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".scenario"), { recursive: true });
    const config = { framework: "", runtime: "" };
    await writeFile(
      path.join(root, ".scenario", "preview.config.json"),
      JSON.stringify(config),
      "utf8",
    );

    const result = await checkPreviewConfig(root);
    expect(result.configExists).toBe(true);
    expect(result.configValid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("handles invalid JSON gracefully", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".scenario"), { recursive: true });
    await writeFile(
      path.join(root, ".scenario", "preview.config.json"),
      "not valid json{{{",
      "utf8",
    );

    const result = await checkPreviewConfig(root);
    expect(result.configExists).toBe(true);
    expect(result.configValid).toBe(false);
    expect(result.issues[0]).toContain("invalid JSON");
  });
});

// ===========================================================================
// Component counting
// ===========================================================================
describe("countComponents", () => {
  it("counts exported components from .tsx files", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src", "components"), { recursive: true });
    await writeFile(
      path.join(root, "src", "components", "Button.tsx"),
      `export function Button() { return <button />; }`,
      "utf8",
    );
    await writeFile(
      path.join(root, "src", "components", "Card.tsx"),
      `export const Card = () => <div />;`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.total).toBe(2);
    expect(result.visual).toBe(2);
  });

  it("classifies providers by name", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "ThemeProvider.tsx"),
      `export function ThemeProvider() { return null; }`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.providers).toBe(1);
    expect(result.visual).toBe(0);
  });

  it("classifies wrappers by name", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "AppLayout.tsx"),
      `export function AppLayout() { return null; }`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.wrappers).toBe(1);
    expect(result.visual).toBe(0);
  });

  it("counts sidecars from .scenario/sidecars/", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, ".scenario", "sidecars"), { recursive: true });
    await writeFile(
      path.join(root, ".scenario", "sidecars", "Button.scenario.json"),
      "{}",
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.withSidecars).toBe(1);
  });

  it("returns zeros when no src directory", async () => {
    const root = await makeTempDir();

    const result = await countComponents(root);
    expect(result.total).toBe(0);
    expect(result.visual).toBe(0);
  });
});

// ===========================================================================
// Overall health calculation
// ===========================================================================
describe("calculateOverallHealth", () => {
  it("returns 'ready' when runtime available and config valid", () => {
    expect(
      calculateOverallHealth(
        { available: true },
        { configExists: true, configValid: true },
      ),
    ).toBe("ready");
  });

  it("returns 'needs-config' when config missing", () => {
    expect(
      calculateOverallHealth(
        { available: true },
        { configExists: false, configValid: false },
      ),
    ).toBe("needs-config");
  });

  it("returns 'needs-config' when config exists but invalid", () => {
    expect(
      calculateOverallHealth(
        { available: true },
        { configExists: true, configValid: false },
      ),
    ).toBe("needs-config");
  });

  it("returns 'blocked' when no runtime available", () => {
    expect(
      calculateOverallHealth(
        { available: false },
        { configExists: true, configValid: true },
      ),
    ).toBe("blocked");
  });

  it("returns 'blocked' even with no config if no runtime", () => {
    expect(
      calculateOverallHealth(
        { available: false },
        { configExists: false, configValid: false },
      ),
    ).toBe("blocked");
  });
});

// ===========================================================================
// Full diagnoseRepo integration
// ===========================================================================
describe("diagnoseRepo", () => {
  it("produces a complete health report for a vite project", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");
    await mkdir(path.join(root, ".scenario"), { recursive: true });
    const config = {
      framework: "react",
      runtime: "vite",
      cssEntries: [],
      excludeComponents: [],
      preview: { wrappers: [], routeWrapper: "MemoryRouter" },
      capture: { enabled: false, include: [] },
    };
    await writeFile(
      path.join(root, ".scenario", "preview.config.json"),
      JSON.stringify(config),
      "utf8",
    );

    const report = await diagnoseRepo(root);
    expect(report.runtime.detected).toBe("vite");
    expect(report.runtime.available).toBe(true);
    expect(report.preview.configExists).toBe(true);
    expect(report.preview.configValid).toBe(true);
    expect(report.overallHealth).toBe("ready");
  });

  it("reports 'blocked' for an empty directory", async () => {
    const root = await makeTempDir();

    const report = await diagnoseRepo(root);
    expect(report.runtime.detected).toBeNull();
    expect(report.overallHealth).toBe("blocked");
  });

  it("reports 'needs-config' for a project with runtime but no config", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");

    const report = await diagnoseRepo(root);
    expect(report.runtime.detected).toBe("vite");
    expect(report.preview.configExists).toBe(false);
    expect(report.overallHealth).toBe("needs-config");
  });
});

// ===========================================================================
// Additional edge case tests
// ===========================================================================

describe("detectRuntimeFromRepo — additional edge cases", () => {
  it("detects webpack from webpack.config.js", async () => {
    const root = await makeTempDir();
    // Need a package.json for the webpack fallback path
    await writeFile(path.join(root, "package.json"), JSON.stringify({ dependencies: {} }), "utf8");
    await writeFile(path.join(root, "webpack.config.js"), "module.exports = {}", "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("webpack");
    expect(result.available).toBe(true);
  });

  it("detects vite from vite.config.mts", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.mts"), "export default {}", "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("vite");
    expect(result.available).toBe(true);
  });

  it("detects next from next.config.ts", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "next.config.ts"), "export default {}", "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("next");
    expect(result.available).toBe(true);
  });

  it("detects cra from devDependencies", async () => {
    const root = await makeTempDir();
    const pkg = { devDependencies: { "react-scripts": "5.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectRuntimeFromRepo(root);
    expect(result.detected).toBe("cra");
    expect(result.available).toBe(true);
  });
});

describe("detectCssFromRepo — additional edge cases", () => {
  it("detects tailwind from tailwind.config.cjs", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "tailwind.config.cjs"), "module.exports = {}", "utf8");

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("tailwind");
  });

  it("detects emotion from @emotion/styled", async () => {
    const root = await makeTempDir();
    const pkg = { dependencies: { "@emotion/styled": "^11.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("emotion");
  });

  it("detects CSS modules from .module.css entries", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "main.tsx"),
      `import './styles.module.css'\n`,
      "utf8",
    );

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("css-modules");
    expect(result.entries).toContain("./styles.module.css");
  });

  it("detects CSS entries from src/index.tsx", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "index.tsx"),
      `import './globals.css'\n`,
      "utf8",
    );

    const result = await detectCssFromRepo(root);
    expect(result.entries).toContain("./globals.css");
  });

  it("prefers tailwind over CSS-in-JS when both exist", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "tailwind.config.js"), "module.exports = {}", "utf8");
    const pkg = { dependencies: { "styled-components": "^6.0.0" } };
    await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");

    const result = await detectCssFromRepo(root);
    expect(result.framework).toBe("tailwind");
  });
});

describe("detectStorybookFromRepo — additional edge cases", () => {
  it("counts .stories.js files (not just .tsx)", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".storybook"), { recursive: true });
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src", "Button.stories.js"), "export default {}", "utf8");
    await writeFile(path.join(root, "src", "Card.stories.jsx"), "export default {}", "utf8");
    await writeFile(path.join(root, "src", "Modal.stories.ts"), "export default {}", "utf8");

    const result = await detectStorybookFromRepo(root);
    expect(result.detected).toBe(true);
    expect(result.storyCount).toBe(3);
  });

  it("skips node_modules when counting stories", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".storybook"), { recursive: true });
    await mkdir(path.join(root, "src", "node_modules", "lib"), { recursive: true });
    await writeFile(
      path.join(root, "src", "node_modules", "lib", "Example.stories.tsx"),
      "export default {}",
      "utf8",
    );
    await mkdir(path.join(root, "src", "components"), { recursive: true });
    await writeFile(
      path.join(root, "src", "components", "Real.stories.tsx"),
      "export default {}",
      "utf8",
    );

    const result = await detectStorybookFromRepo(root);
    expect(result.storyCount).toBe(1);
  });
});

describe("checkPreviewConfig — additional edge cases", () => {
  it("checks scenario.preview.json fallback path", async () => {
    const root = await makeTempDir();
    const config = {
      framework: "react",
      runtime: "vite",
      cssEntries: [],
      excludeComponents: [],
      preview: { wrappers: [], routeWrapper: "MemoryRouter" },
      capture: { enabled: false, include: [] },
    };
    await writeFile(
      path.join(root, "scenario.preview.json"),
      JSON.stringify(config),
      "utf8",
    );

    const result = await checkPreviewConfig(root);
    expect(result.configExists).toBe(true);
    expect(result.configValid).toBe(true);
  });
});

describe("countComponents — additional edge cases", () => {
  it("classifies Shell suffix as wrapper", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "AppShell.tsx"),
      `export function AppShell() { return null; }`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.wrappers).toBe(1);
    expect(result.visual).toBe(0);
  });

  it("classifies Context suffix as provider", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "AuthContext.tsx"),
      `export const AuthContext = {};`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.providers).toBe(1);
  });

  it("skips dist and build directories", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "src", "dist"), { recursive: true });
    await mkdir(path.join(root, "src", "build"), { recursive: true });
    await writeFile(
      path.join(root, "src", "dist", "CompiledComponent.tsx"),
      `export function CompiledComponent() { return null; }`,
      "utf8",
    );
    await writeFile(
      path.join(root, "src", "build", "BuildComponent.tsx"),
      `export function BuildComponent() { return null; }`,
      "utf8",
    );
    await writeFile(
      path.join(root, "src", "RealComponent.tsx"),
      `export function RealComponent() { return <div />; }`,
      "utf8",
    );

    const result = await countComponents(root);
    expect(result.total).toBe(1);
    expect(result.visual).toBe(1);
  });

  it("handles multiple exported components in one file", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "Buttons.tsx"),
      `export function PrimaryButton() { return <button />; }
       export function SecondaryButton() { return <button />; }
       export const GhostButton = () => <button />;`,
      "utf8",
    );

    const result = await countComponents(root);
    // 3 exported components (PrimaryButton, SecondaryButton, GhostButton)
    expect(result.total).toBe(3);
    expect(result.visual).toBe(3);
  });
});

describe("calculateOverallHealth — exhaustive", () => {
  it("returns ready when both available and valid", () => {
    expect(
      calculateOverallHealth(
        { available: true },
        { configExists: true, configValid: true },
      ),
    ).toBe("ready");
  });

  it("returns needs-config when available but config invalid", () => {
    expect(
      calculateOverallHealth(
        { available: true },
        { configExists: true, configValid: false },
      ),
    ).toBe("needs-config");
  });

  it("returns blocked when not available regardless of config", () => {
    expect(
      calculateOverallHealth(
        { available: false },
        { configExists: true, configValid: true },
      ),
    ).toBe("blocked");
  });
});

// ===========================================================================
// RepoHealthReport extended fields
// ===========================================================================

import type { RepoHealthReport } from "../onboarding/diagnostics.js";

describe("RepoHealthReport extended fields", () => {
  it("extractability shape is correct", () => {
    const report: RepoHealthReport = {
      runtime: { detected: "vite", available: true },
      css: { entries: [], framework: "tailwind" },
      components: { total: 10, visual: 8, providers: 1, wrappers: 1, withSidecars: 3, blocked: 0 },
      storybook: { detected: true, storyCount: 5 },
      preview: { configExists: true, configValid: true, issues: [] },
      overallHealth: "ready",
      extractability: {
        canParse: true,
        extractedCount: 8,
        failedCount: 0,
        topIssues: [],
      },
      writebackReadiness: {
        hasSidecars: true,
        safeWritebackCount: 0,
        reviewRequiredCount: 0,
      },
    };

    expect(report.extractability.canParse).toBe(true);
    expect(report.extractability.extractedCount).toBe(8);
    expect(report.extractability.failedCount).toBe(0);
    expect(report.extractability.topIssues).toEqual([]);
  });

  it("writebackReadiness shape is correct", () => {
    const report: RepoHealthReport = {
      runtime: { detected: null, available: false },
      css: { entries: [], framework: null },
      components: { total: 0, visual: 0, providers: 0, wrappers: 0, withSidecars: 0, blocked: 0 },
      storybook: { detected: false, storyCount: 0 },
      preview: { configExists: false, configValid: false, issues: [] },
      overallHealth: "blocked",
      extractability: {
        canParse: false,
        extractedCount: 0,
        failedCount: 0,
        topIssues: [],
      },
      writebackReadiness: {
        hasSidecars: false,
        safeWritebackCount: 0,
        reviewRequiredCount: 0,
      },
    };

    expect(report.writebackReadiness.hasSidecars).toBe(false);
    expect(report.writebackReadiness.safeWritebackCount).toBe(0);
    expect(report.writebackReadiness.reviewRequiredCount).toBe(0);
  });
});

describe("diagnoseRepo — extended fields populated", () => {
  it("includes extractability in the report", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");

    const report = await diagnoseRepo(root);
    expect(report.extractability).toBeDefined();
    expect(typeof report.extractability.canParse).toBe("boolean");
    expect(typeof report.extractability.extractedCount).toBe("number");
    expect(typeof report.extractability.failedCount).toBe("number");
    expect(Array.isArray(report.extractability.topIssues)).toBe(true);
  });

  it("includes writebackReadiness in the report", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");

    const report = await diagnoseRepo(root);
    expect(report.writebackReadiness).toBeDefined();
    expect(typeof report.writebackReadiness.hasSidecars).toBe("boolean");
    expect(typeof report.writebackReadiness.safeWritebackCount).toBe("number");
    expect(typeof report.writebackReadiness.reviewRequiredCount).toBe("number");
  });

  it("extractability.canParse is false when no components found", async () => {
    const root = await makeTempDir();

    const report = await diagnoseRepo(root);
    expect(report.extractability.canParse).toBe(false);
  });

  it("writebackReadiness.hasSidecars is true when sidecars exist", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".scenario", "sidecars"), { recursive: true });
    await writeFile(
      path.join(root, ".scenario", "sidecars", "Button.scenario.json"),
      "{}",
      "utf8",
    );

    const report = await diagnoseRepo(root);
    expect(report.writebackReadiness.hasSidecars).toBe(true);
  });
});
