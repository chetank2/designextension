#!/usr/bin/env node
import { Command } from "commander";
import { runScan } from "./commands/scan.js";
import { runValidate } from "./commands/validate.js";

const program = new Command();

program.name("scenario").description("Scenario sidecar utilities");

program
  .command("scan")
  .argument("<component-file>", "Path to a component TSX file")
  .action(async (componentFile) => {
    await runScan(componentFile);
  });

program
  .command("validate")
  .argument("<scenario-file>", "Path to a scenario sidecar JSON file")
  .action(async (scenarioFile) => {
    await runValidate(scenarioFile);
  });

program.parseAsync(process.argv);
