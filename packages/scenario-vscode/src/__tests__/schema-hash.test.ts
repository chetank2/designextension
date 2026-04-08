import { describe, it, expect } from "vitest";
import { computeSchemaHash, isSchemaStale } from "../schema-hash.js";
import type { PropSchema } from "scenario-core";
import { generateStarterSidecar } from "../generator.js";
import type { ComponentRegistryEntry } from "../types.js";

describe("computeSchemaHash", () => {
  it("produces a deterministic hash for the same schema", () => {
    const schema: PropSchema = {
      label: { type: "string", required: true },
      disabled: { type: "boolean" },
    };
    const hash1 = computeSchemaHash(schema);
    const hash2 = computeSchemaHash(schema);
    expect(hash1).toBe(hash2);
  });

  it("produces different hashes for different schemas", () => {
    const schemaA: PropSchema = {
      label: { type: "string", required: true },
    };
    const schemaB: PropSchema = {
      label: { type: "string", required: true },
      size: { type: "enum", values: ["sm", "md", "lg"] },
    };
    expect(computeSchemaHash(schemaA)).not.toBe(computeSchemaHash(schemaB));
  });

  it("is independent of property insertion order", () => {
    const schemaA: PropSchema = {
      label: { type: "string" },
      disabled: { type: "boolean" },
    };
    const schemaB: PropSchema = {
      disabled: { type: "boolean" },
      label: { type: "string" },
    };
    expect(computeSchemaHash(schemaA)).toBe(computeSchemaHash(schemaB));
  });
});

describe("isSchemaStale", () => {
  it("returns false when hashes match", () => {
    const schema: PropSchema = { label: { type: "string" } };
    const hash = computeSchemaHash(schema);
    expect(isSchemaStale(schema, hash)).toBe(false);
  });

  it("returns true when hashes differ", () => {
    const schema: PropSchema = { label: { type: "string" } };
    expect(isSchemaStale(schema, "outdated-hash")).toBe(true);
  });

  it("returns true when hash is undefined", () => {
    const schema: PropSchema = { label: { type: "string" } };
    expect(isSchemaStale(schema, undefined)).toBe(true);
  });
});

describe("generateStarterSidecar stamps propSchemaHash", () => {
  it("includes propSchemaHash in generated sidecar", () => {
    const entry: ComponentRegistryEntry = {
      componentId: "TestButton",
      exportName: "TestButton",
      filePath: "src/TestButton.tsx",
      propsTypeName: "TestButtonProps",
      propSchema: {
        label: { type: "string", required: true },
        disabled: { type: "boolean" },
      },
      propSchemaStatus: "resolved",
      editableProps: ["label", "disabled"],
      variantDrivers: ["disabled"],
      requiredProps: ["label"],
      optionalProps: ["disabled"],
      warnings: [],
    };

    const sidecar = generateStarterSidecar(entry);
    expect(sidecar.propSchemaHash).toBeDefined();
    expect(typeof sidecar.propSchemaHash).toBe("string");
    expect(sidecar.propSchemaHash!.length).toBe(16);

    // Hash should match what computeSchemaHash returns
    expect(sidecar.propSchemaHash).toBe(computeSchemaHash(entry.propSchema));
  });
});
