import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ComponentScenarioFile } from "scenario-core";

export async function readJsonFile<T>(filePath: string): Promise<T> {
  const content = await readFile(filePath, "utf8");
  return JSON.parse(content) as T;
}

export async function writeJsonFile(
  filePath: string,
  value: ComponentScenarioFile,
): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function getScenarioFilePath(componentFilePath: string): string {
  const parsed = path.parse(componentFilePath);
  return path.join(parsed.dir, `${parsed.name}.scenario.json`);
}
