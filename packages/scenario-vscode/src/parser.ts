/**
 * Thin wrapper around scenario-extractor's unified parser.
 * Maps ParsedComponent → ComponentRegistryEntry by adding the filePath.
 */

import { parseComponentFile as parseFile } from "scenario-extractor";
import type { ComponentRegistryEntry } from "./types.js";

export function parseComponentFile(
  filePath: string,
  sourceText: string,
): ComponentRegistryEntry[] {
  return parseFile(filePath, sourceText).map((parsed) => ({
    ...parsed,
    filePath,
  }));
}
