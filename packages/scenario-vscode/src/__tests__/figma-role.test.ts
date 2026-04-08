import { describe, it, expect } from "vitest";
import { FIGMA_ROLE, getFigmaCapabilities } from "../figma-role.js";

describe("Figma role", () => {
  it("Figma is positioned as secondary consumer", () => {
    expect(FIGMA_ROLE.position).toBe("secondary-consumer");
  });
  it("VS Code is the primary bridge", () => {
    expect(FIGMA_ROLE.primaryBridge).toBe("vscode");
  });
  it("Figma can read scenarios but not own them", () => {
    const caps = getFigmaCapabilities();
    expect(caps.canRead).toBe(true);
    expect(caps.canCreate).toBe(false);
    expect(caps.canModifySource).toBe(false);
  });
  it("Figma can annotate with scenario metadata", () => {
    const caps = getFigmaCapabilities();
    expect(caps.canAnnotate).toBe(true);
  });
});
