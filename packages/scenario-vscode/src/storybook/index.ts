import { readFile } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { parseStoriesFile } from "./parser.js";
import type { StorybookMeta, StoryDefinition } from "./parser.js";

export type { StorybookMeta, StoryDefinition } from "./parser.js";
export { parseStoriesFile } from "./parser.js";
export { mapStoriesToSidecar, storyNameToKebab } from "./mapper.js";

/**
 * Scan a workspace for Storybook story files and parse them.
 *
 * Returns a Map keyed by componentId → { meta, stories }.
 */
export async function scanStorybookStories(
  workspaceRoot: string,
): Promise<Map<string, { meta: StorybookMeta; stories: StoryDefinition[] }>> {
  const patterns = [
    "**/*.stories.tsx",
    "**/*.stories.ts",
    "**/*.stories.jsx",
    "**/*.stories.js",
  ];
  const excludes = "**/{node_modules,dist,build,.next,.turbo,.git,.scenario}/**";

  const uris = (
    await Promise.all(
      patterns.map((pattern) => vscode.workspace.findFiles(pattern, excludes)),
    )
  ).flat();

  const result = new Map<
    string,
    { meta: StorybookMeta; stories: StoryDefinition[] }
  >();

  for (const uri of uris) {
    const absolutePath = uri.fsPath;
    const relativePath = path.relative(workspaceRoot, absolutePath);

    try {
      const sourceText = await readFile(absolutePath, "utf8");
      const { meta, stories } = parseStoriesFile(relativePath, sourceText);

      if (meta.componentId && meta.componentId !== "Unknown" && stories.length > 0) {
        // If we already have stories for this component, merge them
        const existing = result.get(meta.componentId);
        if (existing) {
          // Merge: keep latest meta, combine stories
          existing.stories.push(...stories);
          // Update meta if the new one has more info
          if (meta.title && !existing.meta.title) {
            existing.meta.title = meta.title;
          }
          Object.assign(existing.meta.defaultArgs, meta.defaultArgs);
          Object.assign(existing.meta.argTypes, meta.argTypes);
        } else {
          result.set(meta.componentId, { meta, stories });
        }
      }
    } catch {
      // Failed to parse this stories file — skip silently
    }
  }

  return result;
}
