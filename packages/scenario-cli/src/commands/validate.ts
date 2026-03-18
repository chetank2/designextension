import {
  type ComponentScenarioFile,
  validateScenarioFile,
} from "scenario-core";
import { readJsonFile } from "../utils/file-io.js";

export async function runValidate(sidecarPath: string): Promise<void> {
  const file = await readJsonFile<ComponentScenarioFile>(sidecarPath);
  const issues = validateScenarioFile(file);

  if (issues.length === 0) {
    console.log(`Valid: ${sidecarPath}`);
    return;
  }

  for (const issue of issues) {
    const prefix = issue.severity === "error" ? "ERROR" : "WARN";
    console.log(`${prefix} ${issue.path}: ${issue.message}`);
  }

  if (issues.some((issue) => issue.severity === "error")) {
    process.exitCode = 1;
  }
}
