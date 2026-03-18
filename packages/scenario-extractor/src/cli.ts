#!/usr/bin/env node

import path from "node:path";
import { Command } from "commander";
import { extractScenarioToSchema, writeExtractedSchema } from "./rich-extract.js";

const program = new Command();

program
  .name("scenario-extract")
  .description("Extract a first-pass render schema from a component and scenario sidecar.");

program
  .command("extract")
  .requiredOption("-c, --component <path>", "Path to the component source file.")
  .requiredOption("-s, --sidecar <path>", "Path to the component scenario sidecar.")
  .requiredOption("-n, --scenario-name <name>", "Scenario name to extract.")
  .option("-o, --out <path>", "Optional output path for the render schema JSON.")
  .option("-w, --wrapper <path>", "Optional wrapper/provider file path to record in schema metadata.")
  .action(async (options: {
    component: string;
    sidecar: string;
    scenarioName: string;
    out?: string;
    wrapper?: string;
  }) => {
    try {
      const extraction = await extractScenarioToSchema({
        componentPath: path.resolve(options.component),
        sidecarPath: path.resolve(options.sidecar),
        scenarioName: options.scenarioName,
        wrapperPath: options.wrapper ? path.resolve(options.wrapper) : undefined,
      });

      const outputPath = await writeExtractedSchema(
        extraction.document,
        options.out ? path.resolve(options.out) : undefined,
      );

      console.log(`Render schema written to ${outputPath}`);

      if (extraction.warnings.length > 0) {
        console.warn("\nWarnings:");
        for (const warning of extraction.warnings) {
          console.warn(`- ${warning}`);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      process.exitCode = 1;
    }
  });

void program.parseAsync(process.argv);
