import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("vscode", async () => import("./__mocks__/vscode.js"));

import type { RuntimeCaptureArtifact } from "../types.js";
import { mapRuntimeCaptureToUISchema, assessRuntimeCaptureFidelity } from "../runtime-capture.js";

describe("runtime capture mapping", () => {
  it("maps runtime tabs, alert, and input-like nodes into concrete schema nodes", () => {
    const artifact: RuntimeCaptureArtifact = {
      generatedAt: "2026-03-21T00:00:00.000Z",
      componentId: "ShipmentDrawer",
      scenarioName: "default",
      viewport: { width: 1200, height: 900 },
      root: {
        id: "1",
        tagName: "section",
        rect: { x: 0, y: 0, width: 1200, height: 900 },
        styles: { display: "flex", flexDirection: "column", backgroundColor: "rgb(255, 255, 255)" },
        children: [
          {
            id: "2",
            tagName: "div",
            text: "Stamp missing",
            className: "badge critical",
            rect: { x: 20, y: 20, width: 140, height: 32 },
            styles: { display: "inline-flex", backgroundColor: "rgb(254, 226, 226)", color: "rgb(239, 68, 68)", borderRadius: "999px" },
            semantic: { kind: "badge" },
            children: [],
          },
          {
            id: "3",
            tagName: "div",
            role: "alert",
            text: "No uploaded image mapped to this selected AWB",
            rect: { x: 20, y: 70, width: 800, height: 64 },
            styles: { display: "block", backgroundColor: "rgb(254, 242, 242)", border: "1px solid rgb(239, 68, 68)", borderRadius: "16px" },
            semantic: { kind: "alert" },
            children: [],
          },
          {
            id: "4",
            tagName: "div",
            role: "tablist",
            rect: { x: 20, y: 150, width: 800, height: 42 },
            styles: { display: "flex", flexDirection: "row", columnGap: "16px" },
            semantic: { kind: "tablist" },
            children: [
              {
                id: "5",
                tagName: "button",
                role: "tab",
                text: "Overview",
                selected: true,
                rect: { x: 20, y: 150, width: 120, height: 42 },
                styles: { display: "inline-flex", borderBottom: "4px solid rgb(71, 85, 105)", fontWeight: "700" },
                semantic: { kind: "tab" },
                children: [],
              },
            ],
          },
          {
            id: "6",
            tagName: "input",
            placeholder: "Enter AWB number",
            value: "4927574",
            rect: { x: 20, y: 220, width: 300, height: 48 },
            styles: { display: "block", border: "1px solid rgb(203, 213, 225)", borderRadius: "12px", color: "rgb(51, 65, 85)" },
            semantic: { kind: "input" },
            children: [],
          },
        ],
      },
    };

    const schema = mapRuntimeCaptureToUISchema({
      componentId: "ShipmentDrawer",
      sourceFile: "src/ShipmentDrawer.tsx",
      scenarioName: "default",
      artifact,
    });
    const rootChildren = schema.root.type === "frame" ? schema.root.children : [];
    const tabList = rootChildren[2];

    expect(schema.meta?.schemaSource).toBe("runtime");
    expect(schema.meta?.fidelityScore).toBeGreaterThan(0);
    expect(rootChildren).toHaveLength(4);
    expect(rootChildren[0]?.renderKind).toBe("button");
    expect(rootChildren[1]?.renderKind).toBe("card");
    expect(tabList?.type).toBe("frame");
    expect(tabList?.renderKind).toBe("frame");
    expect(tabList && tabList.type === "frame" ? tabList.children[0]?.renderKind : undefined).toBe("button");
    expect(rootChildren[3]?.renderKind).toBe("input");
  });

  it("downgrades sparse captures to hybrid fidelity", () => {
    const artifact: RuntimeCaptureArtifact = {
      generatedAt: "2026-03-21T00:00:00.000Z",
      componentId: "Sparse",
      scenarioName: "default",
      root: {
        id: "1",
        tagName: "div",
        rect: { x: 0, y: 0, width: 100, height: 20 },
        styles: {},
        children: [],
      },
    };

    const fidelity = assessRuntimeCaptureFidelity(artifact);
    expect(fidelity.schemaSource).toBe("hybrid");
    expect(fidelity.warnings.length).toBeGreaterThan(0);
  });

  it("treats grid-heavy captures as runtime instead of forcing absolute fallback", () => {
    const artifact: RuntimeCaptureArtifact = {
      generatedAt: "2026-03-21T00:00:00.000Z",
      componentId: "EpodProcessDetailDrawer",
      scenarioName: "OpenEnabled",
      viewport: { width: 1440, height: 1024 },
      root: {
        id: "root",
        tagName: "section",
        rect: { x: 0, y: 0, width: 1280, height: 920 },
        styles: { display: "grid", gridTemplateColumns: "1fr 320px", backgroundColor: "rgb(255,255,255)" },
        children: Array.from({ length: 10 }, (_, index) => ({
          id: String(index + 1),
          tagName: index % 2 === 0 ? "div" : "button",
          text: `Row ${index + 1}`,
          rect: { x: 20, y: 20 + index * 60, width: 600, height: 48 },
          styles: {
            display: index % 2 === 0 ? "grid" : "flex",
            gridTemplateColumns: index % 2 === 0 ? "repeat(3, 1fr)" : undefined,
            flexDirection: index % 2 === 0 ? undefined : "row",
            backgroundColor: "rgb(248, 250, 252)",
            border: "1px solid rgb(226, 232, 240)",
            fontSize: "14px",
          },
          children: [],
        })),
      },
    };

    const schema = mapRuntimeCaptureToUISchema({
      componentId: "EpodProcessDetailDrawer",
      sourceFile: "src/EpodProcessDetailDrawer.tsx",
      scenarioName: "OpenEnabled",
      artifact,
    });

    expect(schema.meta?.schemaSource).toBe("runtime");
    expect(schema.root.type).toBe("frame");
    if (schema.root.type !== "frame") {
      throw new Error("expected runtime root to map to a frame");
    }
    expect(schema.root.layout).not.toBe("absolute");
  });
});
