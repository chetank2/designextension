import { describe, it, expect } from "vitest";
import {
  getArtifactOwner,
  getArtifactFlowRules,
  type ArtifactKind,
} from "../artifact-ownership.js";

describe("artifact ownership", () => {
  it("source code is owned by the developer", () => {
    expect(getArtifactOwner("source-code")).toBe("developer");
  });
  it("registry entries are owned by the system (extracted)", () => {
    expect(getArtifactOwner("registry-entry")).toBe("system");
  });
  it("sidecars are owned by the system with developer override", () => {
    expect(getArtifactOwner("sidecar")).toBe("system+developer");
  });
  it("render schemas are owned by the system", () => {
    expect(getArtifactOwner("render-schema")).toBe("system");
  });
  it("runtime captures are owned by the system", () => {
    expect(getArtifactOwner("runtime-capture")).toBe("system");
  });
  it("render edits are owned by the designer", () => {
    expect(getArtifactOwner("render-edit")).toBe("designer");
  });
  it("implementation briefs are owned by the system", () => {
    expect(getArtifactOwner("implementation-brief")).toBe("system");
  });
  it("flow rules define what can derive from what", () => {
    const rules = getArtifactFlowRules("sidecar");
    expect(rules.derivesFrom).toContain("registry-entry");
    expect(rules.canPropagateTo).toContain("render-schema");
  });
  it("source code cannot be auto-modified without review", () => {
    const rules = getArtifactFlowRules("source-code");
    expect(rules.writeRequiresReview).toBe(true);
  });
});
