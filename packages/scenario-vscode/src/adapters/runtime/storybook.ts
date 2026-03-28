import { access, readFile } from "node:fs/promises";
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

export const storybookRuntimeAdapter: RuntimeAdapter = {
  id: "storybook",

  async detect(workspaceRoot: string): Promise<boolean> {
    // Check for .storybook directory
    const storybookDir = path.join(workspaceRoot, ".storybook");
    if (await fileExists(storybookDir)) return true;

    // Check for storybook dependency in package.json
    try {
      const pkgJson = JSON.parse(
        await readFile(path.join(workspaceRoot, "package.json"), "utf8"),
      ) as Record<string, Record<string, string>>;
      const allDeps = {
        ...pkgJson.dependencies,
        ...pkgJson.devDependencies,
      };
      return Boolean(allDeps["@storybook/react"] || allDeps.storybook);
    } catch {
      return false;
    }
  },

  async ensurePreviewShell(_input: PreviewShellInput): Promise<void> {
    // Storybook adapter connects to an existing running Storybook
    // rather than generating its own preview shell.
    // Future: generate a Storybook story file for the scenario.
  },

  getPreviewUrl(input: PreviewUrlInput): string | undefined {
    const base = (input.baseUrl ?? "").replace(/\/+$/, "");
    if (!base) return undefined;
    return `${base}/?path=/story/scenario--preview&t=${Date.now()}`;
  },
};
