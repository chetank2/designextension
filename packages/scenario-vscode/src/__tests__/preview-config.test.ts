import { describe, it, expect, afterEach } from "vitest";
import { mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadPreviewConfig, writeDefaultPreviewConfig } from "../preview/config.js";
import { validatePreviewConfig } from "scenario-core";
import type { PreviewConfig } from "scenario-core";

// Helper: create a unique temp directory for each test
let tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = path.join(tmpdir(), `scenario-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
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

// ---------------------------------------------------------------------------
// Default config shape (duplicated here so tests don't depend on internals)
// ---------------------------------------------------------------------------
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

// ===========================================================================
// loadPreviewConfig
// ===========================================================================
describe("loadPreviewConfig", () => {
  it("returns default config when no config file exists", async () => {
    const root = await makeTempDir();
    const config = await loadPreviewConfig(root);

    expect(config.framework).toBe("react");
    expect(config.runtime).toBe("vite");
    expect(config.cssEntries).toEqual([]);
    expect(config.excludeComponents).toEqual([]);
    expect(config.preview.wrappers).toEqual([]);
    expect(config.preview.routeWrapper).toBe("MemoryRouter");
    expect(config.capture.enabled).toBe(false);
    expect(config.capture.include).toEqual([]);
  });

  it("loads config from .scenario/preview.config.json when it exists", async () => {
    const root = await makeTempDir();
    const configDir = path.join(root, ".scenario");
    await mkdir(configDir, { recursive: true });

    const customConfig: PreviewConfig = {
      framework: "vue",
      runtime: "webpack",
      cssEntries: ["src/styles.css"],
      excludeComponents: ["InternalHelper"],
      preview: {
        wrappers: ["ThemeProvider"],
        routeWrapper: "BrowserRouter",
        baseUrl: "",
      },
      capture: {
        enabled: true,
        include: ["Button", "Card"],
      },
    };

    await writeFile(
      path.join(configDir, "preview.config.json"),
      JSON.stringify(customConfig, null, 2),
      "utf8",
    );

    const loaded = await loadPreviewConfig(root);
    expect(loaded).toEqual(customConfig);
  });

  it("merges loaded config with defaults (missing fields get defaults)", async () => {
    const root = await makeTempDir();
    const configDir = path.join(root, ".scenario");
    await mkdir(configDir, { recursive: true });

    // Only specify framework — everything else should come from defaults
    const partial = { framework: "svelte", runtime: "vite" };
    await writeFile(
      path.join(configDir, "preview.config.json"),
      JSON.stringify(partial, null, 2),
      "utf8",
    );

    const loaded = await loadPreviewConfig(root);
    expect(loaded.framework).toBe("svelte");
    expect(loaded.runtime).toBe("vite");
    // Defaults for missing fields
    expect(loaded.cssEntries).toEqual([]);
    expect(loaded.excludeComponents).toEqual([]);
    expect(loaded.preview.wrappers).toEqual([]);
    expect(loaded.preview.routeWrapper).toBe("MemoryRouter");
    expect(loaded.capture.enabled).toBe(false);
    expect(loaded.capture.include).toEqual([]);
  });

  it("auto-detects vite runtime from vite.config.ts", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "vite.config.ts"), "export default {}", "utf8");

    const config = await loadPreviewConfig(root);
    expect(config.runtime).toBe("vite");
  });

  it("auto-detects next runtime from next.config.js", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "next.config.js"), "module.exports = {}", "utf8");

    const config = await loadPreviewConfig(root);
    expect(config.runtime).toBe("next");
  });
});

// ===========================================================================
// writeDefaultPreviewConfig
// ===========================================================================
describe("writeDefaultPreviewConfig", () => {
  it("writes a config file to .scenario/preview.config.json", async () => {
    const root = await makeTempDir();
    const outputPath = await writeDefaultPreviewConfig(root, DEFAULT_CONFIG);

    expect(outputPath).toBe(path.join(root, ".scenario", "preview.config.json"));

    const raw = await readFile(outputPath, "utf8");
    expect(raw.length).toBeGreaterThan(0);
  });

  it("written file is valid JSON matching PreviewConfig shape", async () => {
    const root = await makeTempDir();
    const config: PreviewConfig = {
      framework: "react",
      runtime: "vite",
      cssEntries: ["app.css"],
      excludeComponents: [],
      preview: { wrappers: ["AuthProvider"], routeWrapper: "MemoryRouter", baseUrl: "" },
      capture: { enabled: true, include: ["Dialog"] },
    };

    const outputPath = await writeDefaultPreviewConfig(root, config);
    const raw = await readFile(outputPath, "utf8");
    const parsed = JSON.parse(raw);

    expect(parsed.framework).toBe("react");
    expect(parsed.runtime).toBe("vite");
    expect(parsed.cssEntries).toEqual(["app.css"]);
    expect(parsed.preview.wrappers).toEqual(["AuthProvider"]);
    expect(parsed.capture.enabled).toBe(true);
    expect(parsed.capture.include).toEqual(["Dialog"]);
  });
});

// ===========================================================================
// validatePreviewConfig (from scenario-core)
// ===========================================================================
describe("validatePreviewConfig", () => {
  it("valid config returns no errors", () => {
    const issues = validatePreviewConfig(DEFAULT_CONFIG);
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });

  it("missing framework returns error", () => {
    const config = { ...DEFAULT_CONFIG, framework: "" };
    const issues = validatePreviewConfig(config);
    const frameworkErrors = issues.filter(
      (i) => i.path === "framework" && i.severity === "error",
    );
    expect(frameworkErrors.length).toBeGreaterThan(0);
  });

  it("invalid framework value returns warning", () => {
    const config = { ...DEFAULT_CONFIG, framework: "solidjs" };
    const issues = validatePreviewConfig(config);
    const frameworkWarnings = issues.filter(
      (i) => i.path === "framework" && i.severity === "warning",
    );
    expect(frameworkWarnings.length).toBeGreaterThan(0);
    expect(frameworkWarnings[0]!.message).toContain("solidjs");
  });

  it("non-object input returns error", () => {
    const issues = validatePreviewConfig(null);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]!.severity).toBe("error");
    expect(issues[0]!.message).toContain("non-null object");
  });
});
