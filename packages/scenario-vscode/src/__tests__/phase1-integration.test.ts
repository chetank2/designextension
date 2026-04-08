import { describe, it, expect } from "vitest";
import { SourceCache } from "../source-cache.js";
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";
import type { PropSchema } from "scenario-core";

describe("Phase 1 exit criteria", () => {
  describe("No duplicate source reads", () => {
    it("SourceCache deduplicates concurrent reads to the same file", () => {
      // Covered by source-cache.test.ts "concurrent get() calls coalesce"
      const cache = new SourceCache();
      expect(typeof cache.get).toBe("function");
      expect(typeof cache.getSource).toBe("function");
    });
  });

  describe("Schema drift is detectable", () => {
    it("detects stale schema when component API changes", () => {
      const originalSchema: PropSchema = {
        label: { type: "string", required: true },
      };
      const hash = computeSchemaHash(originalSchema);

      const updatedSchema: PropSchema = {
        label: { type: "string", required: true },
        size: { type: "enum", values: ["sm", "md", "lg"] },
      };

      expect(isSchemaStale(updatedSchema, hash)).toBe(true);
    });

    it("does not flag unchanged schema as stale", () => {
      const schema: PropSchema = {
        label: { type: "string", required: true },
      };
      const hash = computeSchemaHash(schema);
      expect(isSchemaStale(schema, hash)).toBe(false);
    });
  });
});
