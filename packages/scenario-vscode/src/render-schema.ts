/**
 * Thin wrapper around scenario-extractor's rich extraction, binding the
 * repo-specific inferPropValueFromSource callback.
 *
 * All extraction logic now lives in packages/scenario-extractor/src/rich-extract.ts.
 */

import path from "node:path";
import { readFile } from "node:fs/promises";
import {
  generateRenderSchemaFromSidecar as richExtract,
} from "scenario-extractor";
import type { UISchemaDocument } from "ui-schema";
import { inferPropValueFromSource } from "./mock-inference.js";
import { sourceCache } from "./source-cache.js";

export async function generateRenderSchemaFromSidecar(input: {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
}): Promise<UISchemaDocument> {
  const sidecar = JSON.parse(await readFile(input.sidecarPath, "utf8")) as { filePath: string };
  const componentPath = path.resolve(input.workspaceRoot, sidecar.filePath);
  const cacheEntry = await sourceCache.get(componentPath);

  return richExtract({
    ...input,
    inferPropValue: inferPropValueFromSource,
    sourceText: cacheEntry.source,
    sourceAst: cacheEntry.ast,
  });
}
