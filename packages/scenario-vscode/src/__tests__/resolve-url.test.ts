import { describe, it, expect } from "vitest";
import {
  getPreviewUrlPlaceholder,
  getPreviewUrlSuggestion,
  getStackBaseUrl,
} from "../preview/resolve-url.js";

/* ── getPreviewUrlPlaceholder ── */

describe("getPreviewUrlPlaceholder", () => {
  it("includes port 5173 for vite", () => {
    expect(getPreviewUrlPlaceholder("vite")).toContain("5173");
  });

  it("includes port 6006 for storybook", () => {
    expect(getPreviewUrlPlaceholder("storybook")).toContain("6006");
  });

  it("includes port 8080 for generic", () => {
    expect(getPreviewUrlPlaceholder("generic")).toContain("8080");
  });

  it("defaults to generic when no stack is provided", () => {
    expect(getPreviewUrlPlaceholder()).toContain("8080");
  });
});

/* ── getPreviewUrlSuggestion ── */

describe("getPreviewUrlSuggestion", () => {
  it("returns localhost:5173 for vite", () => {
    expect(getPreviewUrlSuggestion("vite")).toBe("http://localhost:5173");
  });

  it("returns localhost:6006 for storybook", () => {
    expect(getPreviewUrlSuggestion("storybook")).toBe("http://localhost:6006");
  });

  it("returns localhost:8080 for generic", () => {
    expect(getPreviewUrlSuggestion("generic")).toBe("http://localhost:8080");
  });

  it("defaults to generic", () => {
    expect(getPreviewUrlSuggestion()).toBe("http://localhost:8080");
  });
});

/* ── getStackBaseUrl ── */

describe("getStackBaseUrl", () => {
  it("returns the provided baseUrl when given", () => {
    expect(getStackBaseUrl("http://my-app:3000", "vite")).toBe("http://my-app:3000");
  });

  it("returns undefined when baseUrl is not provided", () => {
    expect(getStackBaseUrl(undefined, "vite")).toBeUndefined();
  });

  it("returns undefined when baseUrl is empty", () => {
    expect(getStackBaseUrl("", "storybook")).toBeUndefined();
  });
});
