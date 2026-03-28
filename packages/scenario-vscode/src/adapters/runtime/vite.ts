import { access } from "node:fs/promises";
import path from "node:path";
import type { RuntimeAdapter, PreviewShellInput, PreviewUrlInput } from "./types.js";

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export const viteRuntimeAdapter: RuntimeAdapter = {
  id: "vite",

  async detect(workspaceRoot: string): Promise<boolean> {
    // Check for vite.config.ts or vite.config.js
    const configs = [
      path.join(workspaceRoot, "vite.config.ts"),
      path.join(workspaceRoot, "vite.config.js"),
      path.join(workspaceRoot, "vite.config.mts"),
    ];
    for (const config of configs) {
      if (await fileExists(config)) return true;
    }
    return false;
  },

  async ensurePreviewShell(_input: PreviewShellInput): Promise<void> {
    // Delegate to existing isolated-preview.ts ensurePreviewShell
    // This adapter is a thin wrapper — the actual shell generation
    // is handled by the existing code in isolated-preview.ts
    // Future: move shell generation here entirely
  },

  getPreviewUrl(input: PreviewUrlInput): string | undefined {
    const base = (input.baseUrl ?? "").replace(/\/+$/, "");
    if (!base) return undefined;
    return `${base}/scenario-preview.html?scenarioToolsVersion=${encodeURIComponent(input.generatorVersion)}&t=${Date.now()}`;
  },
};
