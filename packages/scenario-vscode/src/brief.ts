import path from "node:path";
import type { RenderSchemaEditsFile } from "./types.js";

export function generateImplementationBrief(editsFile: RenderSchemaEditsFile): string {
  const lines = editsFile.changes.map(
    (change) =>
      `- ${change.nodeId}: ${change.kind} from ${JSON.stringify(change.before)} to ${JSON.stringify(change.after)}`,
  );

  return [
    `Update ${editsFile.sourceFile} to match the design edits for scenario "${editsFile.scenarioName}".`,
    "",
    `Component id: ${editsFile.componentId}`,
    `Schema file: ${editsFile.schemaPath}`,
    `Edits file: ${path.basename(editsFile.schemaPath, ".json")}.edits.json`,
    "",
    "Apply these changes:",
    ...lines,
    "",
    "Constraints:",
    "- Preserve unrelated behavior and existing branches.",
    "- Prefer updating existing tokens/styles over hardcoded one-off values.",
    "- Keep public component APIs unchanged unless absolutely required by the edit.",
    "- Make conservative code changes and avoid broad refactors.",
    "",
    "After implementing, verify the affected scenario still compiles and that adjacent scenarios remain safe.",
    "",
  ].join("\n");
}
