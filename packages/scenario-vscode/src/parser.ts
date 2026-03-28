/**
 * Thin wrapper around scenario-extractor's unified parser.
 * Maps ParsedComponent → ComponentRegistryEntry by adding the filePath.
 * When a ProjectTypeChecker is provided, uses the type-checker-based parser
 * for full cross-file type resolution.
 */

import {
  parseComponentFile as parseFile,
  parseComponentFileWithProgram as parseFileWithProgram,
  createProjectTypeChecker,
} from "scenario-extractor";
import type { ProjectTypeChecker } from "scenario-extractor";
import type { ComponentRegistryEntry } from "./types.js";

export { createProjectTypeChecker };
export type { ProjectTypeChecker };

export function parseComponentFile(
  filePath: string,
  sourceText: string,
  typeChecker?: ProjectTypeChecker,
): ComponentRegistryEntry[] {
  const results = typeChecker
    ? parseFileWithProgram(filePath, sourceText, typeChecker)
    : parseFile(filePath, sourceText);
  return results.map((parsed) => ({
    ...parsed,
    filePath,
  }));
}
