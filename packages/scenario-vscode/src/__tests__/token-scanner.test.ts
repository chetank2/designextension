import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFilesMock: vi.fn(),
  readFileMock: vi.fn(),
  statMock: vi.fn(),
}));

vi.mock("vscode", () => ({
  workspace: {
    findFiles: mocks.findFilesMock,
    fs: {
      readFile: mocks.readFileMock,
    },
  },
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
  },
}));

vi.mock("node:fs/promises", () => ({
  stat: mocks.statMock,
}));

import {
  clearTokenCache,
  inferTokenCategory,
  invalidateTokenFile,
  parseCssCustomProperties,
  parseCssInJsTheme,
  parseDesignTokenJson,
  parseScssVariables,
  parseTailwindConfig,
  scanWorkspaceTokens,
} from "../token-scanner.js";

describe("token-scanner", () => {
  beforeEach(() => {
    clearTokenCache();
    mocks.findFilesMock.mockReset();
    mocks.readFileMock.mockReset();
    mocks.statMock.mockReset();
  });

  it("extracts CSS custom properties", () => {
    const tokens = parseCssCustomProperties(
      ":root { --color-primary: #3b82f6; --spacing-4: 16px; }",
      "src/styles/tokens.css",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "--color-primary", value: "#3b82f6", category: "color" }),
        expect.objectContaining({ name: "--spacing-4", value: "16px", category: "spacing" }),
      ]),
    );
  });

  it("extracts SCSS variables", () => {
    const tokens = parseScssVariables(
      "$primary: #111827; $card-radius: 12px;",
      "src/styles/theme.scss",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "$primary", category: "color" }),
        expect.objectContaining({ name: "$card-radius", category: "radius" }),
      ]),
    );
  });

  it("extracts tailwind theme tokens from static config", () => {
    const tokens = parseTailwindConfig(
      `export default {
        theme: {
          colors: { brand: "#2563eb" },
          extend: { spacing: { 18: "4.5rem" } }
        }
      };`,
      "tailwind.config.ts",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "colors.brand", value: "#2563eb", source: "tailwind-config" }),
        expect.objectContaining({ name: "extend.spacing.18", value: "4.5rem", source: "tailwind-config" }),
      ]),
    );
  });

  it("extracts Style Dictionary and Tokens Studio JSON leaves", () => {
    const tokens = parseDesignTokenJson(
      JSON.stringify({
        color: { primary: { value: "#ffffff", type: "color" } },
        spacing: { md: { $value: "16px", $type: "spacing" } },
      }),
      "tokens/design-tokens.json",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "color.primary", value: "#ffffff", category: "color" }),
        expect.objectContaining({ name: "spacing.md", value: "16px", category: "spacing" }),
      ]),
    );
  });

  it("extracts CSS-in-JS theme object literals", () => {
    const tokens = parseCssInJsTheme(
      `export const theme = { colors: { text: "#0f172a" }, radius: { lg: "16px" } };`,
      "src/theme.ts",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "colors.text", value: "#0f172a" }),
        expect.objectContaining({ name: "radius.lg", value: "16px" }),
      ]),
    );
  });

  it("infers categories from name and value when type is absent", () => {
    expect(inferTokenCategory("surface-border", "#cbd5e1")).toBe("color");
    expect(inferTokenCategory("stack-gap", "12px")).toBe("spacing");
    expect(inferTokenCategory("rounded-card", "20px")).toBe("radius");
    expect(inferTokenCategory("hero-shadow", "0 8px 16px rgba(0,0,0,0.12)")).toBe("shadow");
  });

  it("caches scan results until invalidated", async () => {
    mocks.findFilesMock.mockImplementation(async (pattern: string) => (
      pattern === "**/*.{css,scss,sass}" ? [{ fsPath: "/repo/src/styles.css" }] : []
    ));
    mocks.readFileMock.mockResolvedValue(Buffer.from(":root { --brand: #2563eb; }"));
    mocks.statMock.mockResolvedValue({ mtimeMs: 100 });

    const first = await scanWorkspaceTokens("/repo");
    const second = await scanWorkspaceTokens("/repo");

    expect(first.tokens).toHaveLength(1);
    expect(second.tokens).toHaveLength(1);
    expect(mocks.readFileMock).toHaveBeenCalledTimes(1);

    invalidateTokenFile("/repo/src/styles.css");

    mocks.findFilesMock.mockImplementation(async (pattern: string) => (
      pattern === "**/*.{css,scss,sass}" ? [{ fsPath: "/repo/src/styles.css" }] : []
    ));
    mocks.readFileMock.mockResolvedValue(Buffer.from(":root { --brand: #1d4ed8; }"));
    mocks.statMock.mockResolvedValue({ mtimeMs: 200 });

    const third = await scanWorkspaceTokens("/repo");
    expect(third.tokens[0].value).toBe("#1d4ed8");
    expect(mocks.readFileMock).toHaveBeenCalledTimes(2);
  });
});
