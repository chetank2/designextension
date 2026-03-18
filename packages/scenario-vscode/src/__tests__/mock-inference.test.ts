import { describe, it, expect } from "vitest";
import {
  defaultScalarForKey,
  assignNestedValue,
  inferCollectionFields,
  inferIndexedFields,
  inferObjectMockFromSource,
  inferPreviewPropFallback,
  inferPropValueFromSource,
  classifyProp,
  inferSwitchCaseValues,
  inferEnumValuesFromSource,
  inferDestructuredShape,
  inferTypeAnnotationShape,
  inferCollectionItemShape,
  inferPropWithMetadata,
} from "../mock-inference.js";

/* ── defaultScalarForKey ── */

describe("defaultScalarForKey", () => {
  it("returns an id-style string for keys containing 'id'", () => {
    expect(defaultScalarForKey("userId")).toBe("userid-001");
  });

  it("returns a location id for keys containing 'locationId'", () => {
    expect(defaultScalarForKey("locationId")).toBe("loc-001");
  });

  it("returns a journey id for keys containing 'journeyId'", () => {
    expect(defaultScalarForKey("journeyId")).toBe("JRNY-1024");
  });

  it("returns 'Sample Name' for generic name keys", () => {
    expect(defaultScalarForKey("userName")).toBe("Sample Name");
  });

  it("returns 'Mumbai Hub' for locationName", () => {
    expect(defaultScalarForKey("locationName")).toBe("Mumbai Hub");
  });

  it("returns a vehicle number for vehicle keys", () => {
    expect(defaultScalarForKey("vehicleNumber")).toBe("MH-12-AB-1024");
  });

  it("returns 180 for delay-related keys", () => {
    expect(defaultScalarForKey("delayMinutes")).toBe(180);
  });

  it("returns a date string for date keys", () => {
    expect(defaultScalarForKey("createdDate")).toBe("2026-03-12");
  });

  it("returns a time string for time keys", () => {
    expect(defaultScalarForKey("arrivalTime")).toBe("09:30");
  });

  it("returns 'delayed' for status keys", () => {
    expect(defaultScalarForKey("status")).toBe("delayed");
  });

  it("returns sensible defaults for common design discriminants", () => {
    expect(defaultScalarForKey("variant")).toBe("default");
    expect(defaultScalarForKey("activeTab")).toBe("summary");
    expect(defaultScalarForKey("size")).toBe("md");
  });

  it("returns false for boolean-style keys (is/has/show)", () => {
    expect(defaultScalarForKey("isActive")).toBe(false);
    expect(defaultScalarForKey("hasPermission")).toBe(false);
    expect(defaultScalarForKey("showDetails")).toBe(false);
  });

  it("falls back to the key itself as a string", () => {
    expect(defaultScalarForKey("randomProp")).toBe("randomProp");
  });
});

/* ── assignNestedValue ── */

describe("assignNestedValue", () => {
  it("sets a single-level property", () => {
    const target: Record<string, unknown> = {};
    assignNestedValue(target, ["foo"], 42);
    expect(target).toEqual({ foo: 42 });
  });

  it("creates nested objects for multi-level paths", () => {
    const target: Record<string, unknown> = {};
    assignNestedValue(target, ["a", "b", "c"], "deep");
    expect(target).toEqual({ a: { b: { c: "deep" } } });
  });

  it("overwrites non-object intermediaries", () => {
    const target: Record<string, unknown> = { a: "string" };
    assignNestedValue(target, ["a", "b"], 99);
    expect(target).toEqual({ a: { b: 99 } });
  });
});

/* ── inferCollectionFields ── */

describe("inferCollectionFields", () => {
  it("detects .map() usage on a property sub-field", () => {
    const source = `data.items.map(item => <div>{item.name}</div>)`;
    const fields = inferCollectionFields(source, "data");
    expect(fields.has("items")).toBe(true);
  });

  it("detects .filter() usage", () => {
    const source = `data.alerts.filter(a => a.severity === "high")`;
    const fields = inferCollectionFields(source, "data");
    expect(fields.has("alerts")).toBe(true);
  });

  it("detects .forEach() usage", () => {
    const source = `data.rows.forEach(row => process(row))`;
    const fields = inferCollectionFields(source, "data");
    expect(fields.has("rows")).toBe(true);
  });

  it("returns empty set when no collection methods found", () => {
    const source = `data.name + data.title`;
    const fields = inferCollectionFields(source, "data");
    expect(fields.size).toBe(0);
  });
});

/* ── inferIndexedFields ── */

describe("inferIndexedFields", () => {
  it("detects bracket-access on a sub-field", () => {
    const source = `data.breakdown[transporterKey]`;
    const fields = inferIndexedFields(source, "data");
    expect(fields.has("breakdown")).toBe(true);
  });

  it("returns empty set when no bracket access found", () => {
    const source = `data.name`;
    const fields = inferIndexedFields(source, "data");
    expect(fields.size).toBe(0);
  });
});

/* ── inferObjectMockFromSource ── */

describe("inferObjectMockFromSource", () => {
  it("detects simple property access and returns an object mock", () => {
    const source = `
      function render(data) {
        return <span>{data.name}</span>;
      }
    `;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("name");
  });

  it("returns nested values for two-level property access", () => {
    const source = `
      function render(data) {
        return <span>{data.user.email}</span>;
      }
    `;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeDefined();
    expect(result!.user).toBeDefined();
    expect((result!.user as Record<string, unknown>).email).toBeDefined();
  });

  it("detects collection methods and returns arrays", () => {
    const source = `
      function render(data) {
        return data.items.map(item => <div>{item.label}</div>);
      }
    `;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeDefined();
    expect(Array.isArray(result!.items)).toBe(true);
  });

  it("returns undefined when no property access patterns found", () => {
    const source = `
      function render(x) {
        return <span>hello</span>;
      }
    `;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeUndefined();
  });

  it("skips collection method names as top-level properties", () => {
    // e.g. data.map(...) should not create a 'map' key
    const source = `data.map(item => item)`;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeUndefined();
  });

  it("detects indexed fields and returns a structured mock", () => {
    const source = `data.breakdown[key].forEach(item => item)`;
    const result = inferObjectMockFromSource(source, "data");
    expect(result).toBeDefined();
    expect(result!.breakdown).toBeDefined();
    expect(typeof result!.breakdown).toBe("object");
  });

  it("returns a safe fallback for globalFilters-shaped props", () => {
    const result = inferObjectMockFromSource("export function Panel() { return null; }", "globalFilters");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("dateRange");
  });

  it("merges destructuring-based shape into result", () => {
    const source = `
      const { region, startDate } = config;
      function render() { return config.name; }
    `;
    const result = inferObjectMockFromSource(source, "config");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("name");
    expect(result).toHaveProperty("region");
    expect(result).toHaveProperty("startDate");
  });

  it("merges type-annotation-based shape", () => {
    const source = `
      config: { region: string; count: number }
      function render() { return config.name; }
    `;
    const result = inferObjectMockFromSource(source, "config");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("name");
    expect(result).toHaveProperty("region");
    expect(result).toHaveProperty("count");
  });
});

describe("inferPreviewPropFallback", () => {
  it("seeds safe defaults for common unknown discriminants", () => {
    expect(inferPreviewPropFallback("variant", { type: "unknown" })).toBe("default");
    expect(inferPreviewPropFallback("activeTab", { type: "unknown" })).toBe("summary");
  });
});

/* ── inferPropValueFromSource ── */

describe("inferPropValueFromSource", () => {
  it("delegates to inferObjectMockFromSource for field type 'object'", () => {
    const source = `function f(data) { return data.name; }`;
    const result = inferPropValueFromSource(source, "data", { type: "object" });
    expect(result).toBeDefined();
    expect(typeof result).toBe("object");
    expect((result as Record<string, unknown>).name).toBeDefined();
  });

  it("returns undefined for field type 'object' when no access found", () => {
    const source = `function f(x) { return x; }`;
    const result = inferPropValueFromSource(source, "data", { type: "object" });
    expect(result).toBeUndefined();
  });

  it("tries object first then scalar for field type 'unknown'", () => {
    // source has property access → should return object
    const source = `function f(data) { return data.title; }`;
    const result = inferPropValueFromSource(source, "data", { type: "unknown" });
    expect(result).toBeDefined();
    expect(typeof result).toBe("object");
  });

  it("falls back to scalar for field type 'unknown' when no object patterns", () => {
    // source has equality comparison but no property access
    const source = `if (status === "active") { doSomething(); }`;
    const result = inferPropValueFromSource(source, "status", { type: "unknown" });
    expect(result).toBe("active");
  });

  it("returns undefined for other field types", () => {
    const source = `function f(data) { return data.name; }`;
    const result = inferPropValueFromSource(source, "data", { type: "string" });
    expect(result).toBeUndefined();
  });

  it("returns undefined when field is undefined", () => {
    const source = `function f(data) { return data.name; }`;
    const result = inferPropValueFromSource(source, "data", undefined);
    expect(result).toBeUndefined();
  });

  it("returns scalar from equality comparison for 'unknown' type with no object access", () => {
    const source = `
      if (mode === "overview") { renderOverview(); }
      if (mode === "detail") { renderDetail(); }
    `;
    const result = inferPropValueFromSource(source, "mode", { type: "unknown" });
    expect(result).toBe("overview");
  });

  it("infers literal unions from type declarations", () => {
    const source = `
      type DrawerVariant = 'details' | 'timeline' | 'comments'
      interface Props { variant: DrawerVariant }
    `;
    const result = inferPropValueFromSource(source, "variant", { type: "unknown" });
    expect(result).toBe("details");
  });
});

/* ── classifyProp ── */

describe("classifyProp", () => {
  it("classifies callback props correctly", () => {
    expect(classifyProp("onClick")).toBe("callback");
    expect(classifyProp("onSubmit")).toBe("callback");
    expect(classifyProp("onChange")).toBe("callback");
  });

  it("classifies discriminant props correctly", () => {
    expect(classifyProp("variant")).toBe("discriminant");
    expect(classifyProp("size")).toBe("discriminant");
    expect(classifyProp("status")).toBe("discriminant");
    expect(classifyProp("mode")).toBe("discriminant");
    expect(classifyProp("type")).toBe("discriminant");
    expect(classifyProp("view")).toBe("discriminant");
    expect(classifyProp("kind")).toBe("discriminant");
    expect(classifyProp("theme")).toBe("discriminant");
    expect(classifyProp("color")).toBe("discriminant");
  });

  it("classifies discriminant props with suffixes", () => {
    expect(classifyProp("cardVariant")).toBe("discriminant");
    expect(classifyProp("buttonSize")).toBe("discriminant");
    expect(classifyProp("alertStatus")).toBe("discriminant");
  });

  it("classifies enum-like props via field type", () => {
    expect(classifyProp("priority", { type: "enum", values: ["low", "high"] })).toBe("enum-like");
  });

  it("classifies collection props by name", () => {
    expect(classifyProp("items")).toBe("collection");
    expect(classifyProp("rows")).toBe("collection");
    expect(classifyProp("columns")).toBe("collection");
    expect(classifyProp("options")).toBe("collection");
  });

  it("classifies collection props by field type", () => {
    expect(classifyProp("someList", { type: "array" })).toBe("collection");
  });

  it("classifies object props", () => {
    expect(classifyProp("config", { type: "object" })).toBe("object");
  });

  it("classifies scalar props", () => {
    expect(classifyProp("title", { type: "string" })).toBe("scalar");
    expect(classifyProp("count", { type: "number" })).toBe("scalar");
    expect(classifyProp("enabled", { type: "boolean" })).toBe("scalar");
  });

  it("classifies unknown when no pattern matches", () => {
    expect(classifyProp("something", { type: "unknown" })).toBe("unknown");
  });
});

/* ── inferSwitchCaseValues ── */

describe("inferSwitchCaseValues", () => {
  it("extracts values from switch/case on propName", () => {
    const source = `
      switch (variant) {
        case "primary": return renderPrimary();
        case "secondary": return renderSecondary();
        case "ghost": return renderGhost();
      }
    `;
    const values = inferSwitchCaseValues(source, "variant");
    expect(values).toEqual(["primary", "secondary", "ghost"]);
  });

  it("returns empty array when no switch on propName", () => {
    const source = `switch (other) { case "x": break; }`;
    const values = inferSwitchCaseValues(source, "variant");
    expect(values).toEqual([]);
  });

  it("handles switch with no string cases", () => {
    const source = `switch (variant) { default: break; }`;
    const values = inferSwitchCaseValues(source, "variant");
    expect(values).toEqual([]);
  });
});

/* ── inferEnumValuesFromSource ── */

describe("inferEnumValuesFromSource", () => {
  it("extracts values from equality comparisons", () => {
    const source = `
      if (size === "sm") return small;
      if (size === "md") return medium;
      if (size === "lg") return large;
    `;
    const values = inferEnumValuesFromSource(source, "size");
    expect(values).toContain("sm");
    expect(values).toContain("md");
    expect(values).toContain("lg");
  });

  it("extracts values from switch and equality combined", () => {
    const source = `
      if (mode === "edit") handleEdit();
      switch (mode) {
        case "view": return renderView();
        case "create": return renderCreate();
      }
    `;
    const values = inferEnumValuesFromSource(source, "mode");
    expect(values).toContain("edit");
    expect(values).toContain("view");
    expect(values).toContain("create");
  });

  it("extracts values from type annotations", () => {
    const source = `
      variant: 'primary' | 'secondary' | 'ghost'
    `;
    const values = inferEnumValuesFromSource(source, "variant");
    expect(values).toContain("primary");
    expect(values).toContain("secondary");
    expect(values).toContain("ghost");
  });
});

/* ── inferDestructuredShape ── */

describe("inferDestructuredShape", () => {
  it("infers shape from const destructuring", () => {
    const source = `const { region, startDate, count } = config;`;
    const result = inferDestructuredShape(source, "config");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("region");
    expect(result).toHaveProperty("startDate");
    expect(result).toHaveProperty("count");
  });

  it("infers shape from props.propName destructuring", () => {
    const source = `const { x, y } = props.settings;`;
    const result = inferDestructuredShape(source, "settings");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("x");
    expect(result).toHaveProperty("y");
  });

  it("handles renaming and defaults in destructuring", () => {
    const source = `const { name: displayName, count = 0 } = config;`;
    const result = inferDestructuredShape(source, "config");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("name");
    expect(result).toHaveProperty("count");
  });

  it("returns undefined when no destructuring found", () => {
    const source = `const x = 5;`;
    const result = inferDestructuredShape(source, "config");
    expect(result).toBeUndefined();
  });
});

/* ── inferTypeAnnotationShape ── */

describe("inferTypeAnnotationShape", () => {
  it("infers shape from inline type annotation", () => {
    const source = `config: { region: string; count: number; active: boolean }`;
    const result = inferTypeAnnotationShape(source, "config");
    expect(result).toBeDefined();
    expect(typeof result!.region).toBe("string");
    expect(typeof result!.count).toBe("number");
    expect(result!.active).toBe(false);
  });

  it("infers Date type as string", () => {
    const source = `settings: { startDate: Date; endDate: Date }`;
    const result = inferTypeAnnotationShape(source, "settings");
    expect(result).toBeDefined();
    expect(result!.startDate).toBe("2026-03-12");
    expect(result!.endDate).toBe("2026-03-12");
  });

  it("infers array types as empty arrays", () => {
    const source = `config: { tags: string[]; items: number[] }`;
    const result = inferTypeAnnotationShape(source, "config");
    expect(result).toBeDefined();
    expect(result!.tags).toEqual([]);
    expect(result!.items).toEqual([]);
  });

  it("returns undefined when no type annotation found", () => {
    const source = `const x = 5;`;
    const result = inferTypeAnnotationShape(source, "config");
    expect(result).toBeUndefined();
  });
});

/* ── inferCollectionItemShape ── */

describe("inferCollectionItemShape", () => {
  it("infers item shape from map callback property access", () => {
    const source = `
      data.items.map(item => <div>{item.name} - {item.status}</div>)
    `;
    const result = inferCollectionItemShape(source, "data", "items");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("name");
    expect(result).toHaveProperty("status");
  });

  it("infers item shape from filter callback", () => {
    const source = `
      data.rows.filter(row => row.active && row.count > 0)
    `;
    const result = inferCollectionItemShape(source, "data", "rows");
    expect(result).toBeDefined();
    expect(result).toHaveProperty("active");
    expect(result).toHaveProperty("count");
  });

  it("returns undefined when no iteration patterns found", () => {
    const result = inferCollectionItemShape("const x = 5;", "data", "items");
    expect(result).toBeUndefined();
  });
});

/* ── inferPropWithMetadata ── */

describe("inferPropWithMetadata", () => {
  it("returns exact confidence for callbacks", () => {
    const result = inferPropWithMetadata("", "onClick");
    expect(result).toBeDefined();
    expect(result!.confidence).toBe("exact");
    expect(result!.source).toBe("name-pattern");
  });

  it("returns exact confidence for enum-like props", () => {
    const result = inferPropWithMetadata("", "priority", { type: "enum", values: ["low", "medium", "high"] });
    expect(result).toBeDefined();
    expect(result!.value).toBe("low");
    expect(result!.confidence).toBe("exact");
    expect(result!.source).toBe("type-hint");
  });

  it("returns inferred confidence for discriminants found in source", () => {
    const source = `if (variant === "primary") doSomething();`;
    const result = inferPropWithMetadata(source, "variant", { type: "unknown" });
    expect(result).toBeDefined();
    expect(result!.value).toBe("primary");
    expect(result!.confidence).toBe("inferred");
    expect(result!.source).toBe("source-analysis");
  });

  it("returns fallback confidence for discriminants with no source match", () => {
    const result = inferPropWithMetadata("", "variant", { type: "unknown" });
    expect(result).toBeDefined();
    expect(result!.value).toBe("default");
    expect(result!.confidence).toBe("fallback");
    expect(result!.source).toBe("name-pattern");
  });

  it("returns inferred object shape from source analysis", () => {
    const source = `function f() { return config.region + config.name; }`;
    const result = inferPropWithMetadata(source, "config", { type: "object" });
    expect(result).toBeDefined();
    expect(result!.confidence).toBe("inferred");
    expect(typeof result!.value).toBe("object");
    const obj = result!.value as Record<string, unknown>;
    expect(obj).toHaveProperty("region");
    expect(obj).toHaveProperty("name");
  });

  it("returns fallback empty array for collection with no source shape", () => {
    const result = inferPropWithMetadata("", "items", { type: "array" });
    expect(result).toBeDefined();
    expect(result!.value).toEqual([]);
    expect(result!.confidence).toBe("fallback");
  });

  it("returns inferred collection with item shape when source has iteration", () => {
    const source = `items.map(item => <div>{item.label}</div>)`;
    const result = inferPropWithMetadata(source, "items", { type: "array" });
    expect(result).toBeDefined();
    expect(Array.isArray(result!.value)).toBe(true);
    const arr = result!.value as Record<string, unknown>[];
    expect(arr.length).toBe(1);
    expect(arr[0]).toHaveProperty("label");
  });

  it("returns undefined for unknown props with no source patterns", () => {
    const result = inferPropWithMetadata("", "unknownThing", { type: "unknown" });
    expect(result).toBeUndefined();
  });
});
