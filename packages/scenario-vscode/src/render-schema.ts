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
  // Resolve the component path the same way rich-extract does internally, so
  // we can attempt a sourceCache lookup and avoid a redundant disk read.
  let cachedSource: { source: string; ast: import("typescript").SourceFile } | undefined;
  try {
    const sidecar = JSON.parse(await readFile(input.sidecarPath, "utf8")) as { filePath: string };
    const componentPath = path.resolve(input.workspaceRoot, sidecar.filePath);
    const entry = await sourceCache.get(componentPath);
    cachedSource = { source: entry.source, ast: entry.ast };
  } catch {
    // Fall back to letting rich-extract read the file itself
  }

  return richExtract({
    ...input,
    inferPropValue: inferPropValueFromSource,
    sourceText: cachedSource?.source,
    sourceAst: cachedSource?.ast,
  });
}
