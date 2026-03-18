import { readFile } from "node:fs/promises";
import {
  createScenarioFile,
  type ComponentScenarioFile,
} from "scenario-core";
import { getScenarioFilePath, readJsonFile, writeJsonFile } from "../utils/file-io.js";
import { parseComponentProps } from "scenario-extractor";

export async function runScan(componentFilePath: string): Promise<void> {
  const sourceText = await readFile(componentFilePath, "utf8");
  const parsed = parseComponentProps(componentFilePath, sourceText);
  const sidecarPath = getScenarioFilePath(componentFilePath);

  let nextFile: ComponentScenarioFile;

  try {
    const existing = await readJsonFile<ComponentScenarioFile>(sidecarPath);
    nextFile = {
      ...existing,
      componentId: parsed.componentId,
      filePath: componentFilePath,
      propSchema: parsed.propSchema,
      editableProps: parsed.editableProps,
    };
  } catch {
    nextFile = createScenarioFile({
      componentId: parsed.componentId,
      filePath: componentFilePath,
      propSchema: parsed.propSchema,
      editableProps: parsed.editableProps,
    });
  }

  await writeJsonFile(sidecarPath, nextFile);

  console.log(`Scanned ${componentFilePath}`);
  console.log(`Wrote ${sidecarPath}`);

  for (const warning of parsed.warnings) {
    console.warn(`Warning: ${warning}`);
  }
}
