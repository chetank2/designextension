/**
 * Thin wrapper around scenario-extractor's rich extraction, binding the
 * repo-specific inferPropValueFromSource callback.
 *
 * All extraction logic now lives in packages/scenario-extractor/src/rich-extract.ts.
 */

import {
  generateRenderSchemaFromSidecar as richExtract,
} from "scenario-extractor";
import type { UISchemaDocument } from "ui-schema";
import { inferPropValueFromSource } from "./mock-inference.js";

export async function generateRenderSchemaFromSidecar(input: {
  workspaceRoot: string;
  sidecarPath: string;
  scenarioName: string;
}): Promise<UISchemaDocument> {
  return richExtract({
    ...input,
    inferPropValue: inferPropValueFromSource,
  });
}
