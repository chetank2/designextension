import { describe, it, expect } from "vitest";
import { parseComponentFile, parseComponentProps } from "../parser.js";

describe("parseComponentFile", () => {
  it("parses an exported function declaration with typed props", () => {
    const source = `
      interface ButtonProps {
        label: string;
        count: number;
      }
      export function Button(props: ButtonProps) {
        return <button>{props.label}</button>;
      }
    `;
    const results = parseComponentFile("Button.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].componentId).toBe("Button");
    expect(results[0].exportName).toBe("Button");
    expect(results[0].propsTypeName).toBe("ButtonProps");
    expect(results[0].propSchema).toEqual({
      label: { type: "string", required: true },
      count: { type: "number", required: true },
    });
  });

  it("parses an exported arrow function variable with typed props", () => {
    const source = `
      interface CardProps {
        title: string;
        visible?: boolean;
      }
      export const Card = (props: CardProps) => {
        return <div>{props.title}</div>;
      };
    `;
    const results = parseComponentFile("Card.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].componentId).toBe("Card");
    expect(results[0].exportName).toBe("Card");
    expect(results[0].propsTypeName).toBe("CardProps");
    expect(results[0].propSchema.title).toEqual({ type: "string", required: true });
    expect(results[0].propSchema.visible).toEqual({ type: "boolean", required: false });
  });

  it("handles union types (enum values) in props", () => {
    const source = `
      interface ChipProps {
        variant: "primary" | "secondary" | "danger";
      }
      export function Chip(props: ChipProps) {
        return <span>{props.variant}</span>;
      }
    `;
    const results = parseComponentFile("Chip.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].propSchema.variant).toEqual({
      type: "enum",
      values: ["primary", "secondary", "danger"],
      required: true,
    });
  });

  it("handles boolean, string, number, object, and array prop types", () => {
    const source = `
      interface MixedProps {
        flag: boolean;
        name: string;
        count: number;
        config: { key: string };
        items: string[];
      }
      export function Mixed(props: MixedProps) {
        return <div />;
      }
    `;
    const results = parseComponentFile("Mixed.tsx", source);
    expect(results).toHaveLength(1);
    const schema = results[0].propSchema;
    expect(schema.flag).toEqual({ type: "boolean", required: true });
    expect(schema.name).toEqual({ type: "string", required: true });
    expect(schema.count).toEqual({ type: "number", required: true });
    expect(schema.config).toEqual({ type: "object", required: true });
    expect(schema.items).toEqual({ type: "array", required: true });
  });

  it("detects variant drivers (enum and boolean props)", () => {
    const source = `
      interface ToggleProps {
        checked: boolean;
        size: "sm" | "md" | "lg";
        label: string;
      }
      export function Toggle(props: ToggleProps) {
        return <div />;
      }
    `;
    const results = parseComponentFile("Toggle.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].variantDrivers).toEqual(
      expect.arrayContaining(["checked", "size"]),
    );
    expect(results[0].variantDrivers).not.toContain("label");
  });

  it("distinguishes required vs optional props", () => {
    const source = `
      interface FormProps {
        value: string;
        placeholder?: string;
        disabled?: boolean;
      }
      export function FormField(props: FormProps) {
        return <input />;
      }
    `;
    const results = parseComponentFile("FormField.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].requiredProps).toEqual(["value"]);
    expect(results[0].optionalProps).toEqual(
      expect.arrayContaining(["placeholder", "disabled"]),
    );
  });

  it("returns all exported components from a file with multiple exports", () => {
    const source = `
      interface HeaderProps {
        title: string;
      }
      interface FooterProps {
        copyright: string;
      }
      export function Header(props: HeaderProps) {
        return <header>{props.title}</header>;
      }
      export const Footer = (props: FooterProps) => {
        return <footer>{props.copyright}</footer>;
      };
    `;
    const results = parseComponentFile("Layout.tsx", source);
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.componentId)).toEqual(["Header", "Footer"]);
  });

  it("parses HOC-wrapped exports (memo/forwardRef)", () => {
    const source = `
      import { memo } from "react";
      interface TileProps {
        title: string;
      }
      export const Tile = memo(function Tile(props: TileProps) {
        return <div>{props.title}</div>;
      });
    `;
    const results = parseComponentFile("Tile.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].componentId).toBe("Tile");
    expect(results[0].propsTypeName).toBe("TileProps");
    expect(results[0].propSchema.title).toEqual({ type: "string", required: true });
  });

  it("returns a warning when the props type is not found locally", () => {
    const source = `
      import { ExternalProps } from "./types";
      export function Widget(props: ExternalProps) {
        return <div />;
      }
    `;
    const results = parseComponentFile("Widget.tsx", source);
    expect(results).toHaveLength(1);
    expect(results[0].warnings).toHaveLength(1);
    expect(results[0].warnings[0]).toContain("Unsupported props type");
    expect(results[0].warnings[0]).toContain("ExternalProps");
    expect(results[0].propSchema).toEqual({});
    expect(results[0].propSchemaStatus).toBe("unresolved");
  });
});

describe("parseComponentProps", () => {
  it("returns the first exported component", () => {
    const source = `
      interface Props {
        name: string;
      }
      export function Greeting(props: Props) {
        return <span>{props.name}</span>;
      }
    `;
    const result = parseComponentProps("Greeting.tsx", source);
    expect(result.componentId).toBe("Greeting");
  });

  it("throws when file has no exported components", () => {
    const source = `
      function internalHelper() {
        return 42;
      }
      const x = 10;
    `;
    expect(() => parseComponentProps("helper.ts", source)).toThrow(
      "No exported function components found",
    );
  });
});
