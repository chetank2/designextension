import { afterAll, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  extractScenarioToSchema,
  generateRenderSchemaFromSidecar,
  writeExtractedSchema,
} from "../rich-extract.js";

const tempDirs: string[] = [];

async function makeWorkspace() {
  const workDir = await mkdtemp(path.join(tmpdir(), "scenario-extractor-cli-"));
  tempDirs.push(workDir);
  const sidecarDir = path.join(workDir, ".scenario", "sidecars");
  await mkdir(sidecarDir, { recursive: true });
  return { workDir, sidecarDir };
}

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("CLI extractor wrappers", () => {
  it("extractScenarioToSchema matches the canonical rich extractor output", async () => {
    const { workDir, sidecarDir } = await makeWorkspace();
    const componentPath = path.join(workDir, "StatusCard.tsx");
    const sidecarPath = path.join(sidecarDir, "StatusCard.scenario.json");

    await writeFile(
      componentPath,
      `
      interface StatusCardProps {
        title: string;
        status: "ready" | "blocked";
      }

      export function StatusCard({ title, status }: StatusCardProps) {
        return (
          <section className="flex flex-col gap-2 px-4 py-3">
            <h2>{title}</h2>
            <p>{status === "ready" ? "Ready" : "Blocked"}</p>
          </section>
        );
      }
      `,
      "utf8",
    );

    await writeFile(
      sidecarPath,
      JSON.stringify({
        componentId: "StatusCard",
        filePath: "StatusCard.tsx",
        propSchema: {
          title: { type: "string", required: true },
          status: { type: "enum", values: ["ready", "blocked"], required: true },
        },
        scenarios: [
          {
            scenarioName: "Default",
            description: "Ready state",
            props: { title: "System status", status: "ready" },
            conditions: {},
            mockData: {},
          },
        ],
      }),
      "utf8",
    );

    const canonical = await generateRenderSchemaFromSidecar({
      workspaceRoot: workDir,
      sidecarPath,
      scenarioName: "Default",
    });
    const wrapped = await extractScenarioToSchema({
      componentPath,
      sidecarPath,
      scenarioName: "Default",
    });

    expect({
      ...wrapped.document,
      meta: { ...wrapped.document.meta, extractedAt: undefined },
    }).toEqual({
      ...canonical,
      meta: { ...canonical.meta, extractedAt: undefined },
    });
    expect(wrapped.warnings).toEqual(canonical.meta?.warnings ?? []);
  });

  it("writeExtractedSchema writes to the default .scenario/render-schema path", async () => {
    const { workDir, sidecarDir } = await makeWorkspace();
    const componentPath = path.join(workDir, "MetricCard.tsx");
    const sidecarPath = path.join(sidecarDir, "MetricCard.scenario.json");

    await writeFile(
      componentPath,
      `
      export function MetricCard() {
        return <div><span>42</span></div>;
      }
      `,
      "utf8",
    );

    await writeFile(
      sidecarPath,
      JSON.stringify({
        componentId: "MetricCard",
        filePath: "MetricCard.tsx",
        propSchema: {},
        scenarios: [
          {
            scenarioName: "Default",
            description: "Default",
            props: {},
            conditions: {},
            mockData: {},
          },
        ],
      }),
      "utf8",
    );

    const extraction = await extractScenarioToSchema({
      componentPath,
      sidecarPath,
      scenarioName: "Default",
    });

    const previousCwd = process.cwd();
    process.chdir(workDir);
    try {
      const outputPath = await writeExtractedSchema(extraction.document);
      expect(await realpath(outputPath)).toBe(
        await realpath(
          path.join(
            workDir,
            ".scenario",
            "render-schema",
            "MetricCard.Default.render-schema.json",
          ),
        ),
      );

      const written = JSON.parse(await readFile(outputPath, "utf8")) as {
        componentId: string;
        scenarioName: string;
      };
      expect(written.componentId).toBe("MetricCard");
      expect(written.scenarioName).toBe("Default");
    } finally {
      process.chdir(previousCwd);
    }
  });
});
