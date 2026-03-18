import { describe, it, expect, afterAll } from "vitest";
import { writeFile, mkdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseComponentFile } from "../parser.js";
import { generateRenderSchemaFromSidecar } from "../rich-extract.js";
import type { UISchemaNode, UITextNode, UIFrameNode } from "ui-schema";

/* ── Helpers ── */

async function extractWithFixture(opts: {
  componentSource: string;
  componentId: string;
  scenarioName: string;
  props?: Record<string, unknown>;
  conditions?: Record<string, unknown>;
  mockData?: Record<string, unknown>;
  componentFileName?: string;
}) {
  const workDir = path.join(
    tmpdir(),
    `scenario-improve-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  await mkdir(workDir, { recursive: true });

  const componentFileName = opts.componentFileName ?? "Component.tsx";
  const componentPath = path.join(workDir, componentFileName);
  await writeFile(componentPath, opts.componentSource, "utf8");

  const sidecar = {
    componentId: opts.componentId,
    filePath: componentFileName,
    propSchema: {},
    scenarios: [
      {
        scenarioName: opts.scenarioName,
        description: `Test scenario: ${opts.scenarioName}`,
        conditions: opts.conditions ?? {},
        props: opts.props ?? {},
        mockData: opts.mockData ?? {},
      },
    ],
  };
  const sidecarPath = path.join(workDir, `${opts.componentId}.scenario.json`);
  await writeFile(sidecarPath, JSON.stringify(sidecar), "utf8");

  const doc = await generateRenderSchemaFromSidecar({
    workspaceRoot: workDir,
    sidecarPath,
    scenarioName: opts.scenarioName,
  });

  return { doc, workDir };
}

function findNode(
  node: UISchemaNode,
  predicate: (n: any) => boolean,
): any | undefined {
  if (predicate(node)) return node;
  if (node.type === "frame" && Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findNode(child, predicate);
      if (found) return found;
    }
  }
  return undefined;
}

function findAllNodes(
  node: UISchemaNode,
  predicate: (n: any) => boolean,
): any[] {
  const results: any[] = [];
  if (predicate(node)) results.push(node);
  if (node.type === "frame" && Array.isArray(node.children)) {
    for (const child of node.children) {
      results.push(...findAllNodes(child, predicate));
    }
  }
  return results;
}

function findTextNodes(node: UISchemaNode): UITextNode[] {
  if (node.type === "text") return [node];
  if (node.type === "frame") return node.children.flatMap(findTextNodes);
  return [];
}

const tempDirs: string[] = [];

afterAll(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 1: ConditionalBanner (ternary + && conditional rendering)
 * ══════════════════════════════════════════════════════════════════════════════ */

const CONDITIONAL_BANNER_SOURCE = `
interface ConditionalBannerProps {
  isVisible: boolean;
  variant: "info" | "warning" | "error";
  message: string;
  showDismiss?: boolean;
}

export function ConditionalBanner({
  isVisible,
  variant,
  message,
  showDismiss,
}: ConditionalBannerProps) {
  const bgColor =
    variant === "error"
      ? "#fef2f2"
      : variant === "warning"
        ? "#fffbeb"
        : "#eff6ff";

  const iconLabel =
    variant === "error"
      ? "error-circle"
      : variant === "warning"
        ? "warning-triangle"
        : "info-circle";

  return (
    <div>
      {isVisible ? (
        <div
          style={{ backgroundColor: bgColor, padding: 12, borderRadius: 8 }}
          className="flex items-center gap-3"
        >
          <span>{iconLabel}</span>
          <span style={{ flex: 1 }}>{message}</span>
          {showDismiss && <button>Dismiss</button>}
        </div>
      ) : null}
    </div>
  );
}
`;

describe("Fixture: ConditionalBanner (conditional rendering)", () => {
  describe("parser", () => {
    it("extracts props with correct types including enum", () => {
      const results = parseComponentFile("ConditionalBanner.tsx", CONDITIONAL_BANNER_SOURCE);
      expect(results).toHaveLength(1);
      const component = results[0];

      expect(component.componentId).toBe("ConditionalBanner");
      expect(component.propSchema.isVisible).toEqual({ type: "boolean", required: true });
      expect(component.propSchema.variant).toEqual({
        type: "enum",
        values: ["info", "warning", "error"],
        required: true,
      });
      expect(component.propSchema.message).toEqual({ type: "string", required: true });
      expect(component.propSchema.showDismiss).toEqual({ type: "boolean", required: false });
    });

    it("has extractionWarnings array", () => {
      const results = parseComponentFile("ConditionalBanner.tsx", CONDITIONAL_BANNER_SOURCE);
      expect(results[0].extractionWarnings).toBeDefined();
      expect(Array.isArray(results[0].extractionWarnings)).toBe(true);
    });
  });

  describe("rich-extract", () => {
    it("visible + error variant shows banner with error styling", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CONDITIONAL_BANNER_SOURCE,
        componentId: "ConditionalBanner",
        componentFileName: "ConditionalBanner.tsx",
        scenarioName: "error-visible",
        props: {
          isVisible: true,
          variant: "error",
          message: "Something went wrong",
          showDismiss: true,
        },
      });
      tempDirs.push(workDir);

      // Banner should be visible (isVisible=true, ternary takes true branch)
      const msgNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Something went wrong");
      expect(msgNode).toBeDefined();

      // Icon label should be error-circle
      const iconNode = findNode(doc.root, (n) => n.type === "text" && n.text === "error-circle");
      expect(iconNode).toBeDefined();

      // Dismiss button should show (showDismiss=true, && renders)
      const dismissNode = findNode(doc.root, (n) => n.name === "button");
      expect(dismissNode).toBeDefined();
    });

    it("not visible hides the banner content", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CONDITIONAL_BANNER_SOURCE,
        componentId: "ConditionalBanner",
        componentFileName: "ConditionalBanner.tsx",
        scenarioName: "hidden",
        props: {
          isVisible: false,
          variant: "info",
          message: "Info message",
        },
      });
      tempDirs.push(workDir);

      // Banner should not be visible (isVisible=false, ternary takes null branch)
      const msgNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Info message");
      expect(msgNode).toBeUndefined();
    });

    it("showDismiss=false hides the dismiss button via &&", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CONDITIONAL_BANNER_SOURCE,
        componentId: "ConditionalBanner",
        componentFileName: "ConditionalBanner.tsx",
        scenarioName: "no-dismiss",
        props: {
          isVisible: true,
          variant: "warning",
          message: "Warning message",
          showDismiss: false,
        },
      });
      tempDirs.push(workDir);

      // Message should be visible
      const msgNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Warning message");
      expect(msgNode).toBeDefined();

      // Dismiss button should NOT show
      const dismissNode = findNode(doc.root, (n) => n.name === "button");
      expect(dismissNode).toBeUndefined();

      // Warning icon should be warning-triangle
      const iconNode = findNode(doc.root, (n) => n.type === "text" && n.text === "warning-triangle");
      expect(iconNode).toBeDefined();
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 2: UserList (.map() over a list)
 * ══════════════════════════════════════════════════════════════════════════════ */

const USER_LIST_SOURCE = `
interface User {
  id: string;
  name: string;
  role: string;
}

interface UserListProps {
  users: User[];
  showRoles: boolean;
}

export function UserList({ users, showRoles }: UserListProps) {
  return (
    <div className="flex flex-col gap-2">
      {users.map((user) => (
        <div key={user.id} className="flex items-center gap-2 px-3 py-2">
          <span style={{ fontWeight: 600 }}>{user.name}</span>
          {showRoles && (
            <span style={{ fontSize: 12, color: "#64748b" }}>{user.role}</span>
          )}
        </div>
      ))}
    </div>
  );
}
`;

describe("Fixture: UserList (.map() rendering)", () => {
  describe("parser", () => {
    it("extracts array prop type", () => {
      const results = parseComponentFile("UserList.tsx", USER_LIST_SOURCE);
      expect(results).toHaveLength(1);
      expect(results[0].propSchema.users).toEqual({ type: "array", required: true });
      expect(results[0].propSchema.showRoles).toEqual({ type: "boolean", required: true });
    });
  });

  describe("rich-extract", () => {
    it("materializes user list items from .map()", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: USER_LIST_SOURCE,
        componentId: "UserList",
        componentFileName: "UserList.tsx",
        scenarioName: "with-users",
        props: {
          users: [
            { id: "1", name: "Alice", role: "Admin" },
            { id: "2", name: "Bob", role: "Editor" },
            { id: "3", name: "Charlie", role: "Viewer" },
            { id: "4", name: "Diana", role: "Admin" },
          ],
          showRoles: true,
        },
      });
      tempDirs.push(workDir);

      // First 3 users should be materialized
      const alice = findNode(doc.root, (n) => n.type === "text" && n.text === "Alice");
      const bob = findNode(doc.root, (n) => n.type === "text" && n.text === "Bob");
      const charlie = findNode(doc.root, (n) => n.type === "text" && n.text === "Charlie");
      expect(alice).toBeDefined();
      expect(bob).toBeDefined();
      expect(charlie).toBeDefined();

      // 4th user should NOT be materialized (max 3 items)
      const diana = findNode(doc.root, (n) => n.type === "text" && n.text === "Diana");
      expect(diana).toBeUndefined();

      // Roles should be shown (showRoles=true)
      const adminRole = findNode(doc.root, (n) => n.type === "text" && n.text === "Admin");
      expect(adminRole).toBeDefined();
    });

    it("hides roles when showRoles=false", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: USER_LIST_SOURCE,
        componentId: "UserList",
        componentFileName: "UserList.tsx",
        scenarioName: "no-roles",
        props: {
          users: [
            { id: "1", name: "Alice", role: "Admin" },
          ],
          showRoles: false,
        },
      });
      tempDirs.push(workDir);

      const alice = findNode(doc.root, (n) => n.type === "text" && n.text === "Alice");
      expect(alice).toBeDefined();

      // Role should not appear
      const admin = findNode(doc.root, (n) => n.type === "text" && n.text === "Admin");
      expect(admin).toBeUndefined();
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 3: FormattedMetric (format helpers)
 * ══════════════════════════════════════════════════════════════════════════════ */

const FORMATTED_METRIC_SOURCE = `
interface FormattedMetricProps {
  label: string;
  value: number;
  unit: string;
  precision?: number;
}

export function FormattedMetric({
  label,
  value,
  unit,
  precision = 1,
}: FormattedMetricProps) {
  const displayValue = value.toFixed(precision);
  const displayLabel = label.toUpperCase();
  const summary = \`\${displayLabel}: \${displayValue}\${unit}\`;

  return (
    <div className="flex flex-col gap-1">
      <span style={{ fontSize: 12, color: "#64748b" }}>{displayLabel}</span>
      <span style={{ fontSize: 24, fontWeight: 700 }}>{displayValue}</span>
      <span style={{ fontSize: 12, color: "#94a3b8" }}>{summary}</span>
    </div>
  );
}
`;

describe("Fixture: FormattedMetric (format helpers)", () => {
  describe("parser", () => {
    it("extracts props including optional precision", () => {
      const results = parseComponentFile("FormattedMetric.tsx", FORMATTED_METRIC_SOURCE);
      expect(results).toHaveLength(1);
      expect(results[0].propSchema.label).toEqual({ type: "string", required: true });
      expect(results[0].propSchema.value).toEqual({ type: "number", required: true });
      expect(results[0].propSchema.unit).toEqual({ type: "string", required: true });
      expect(results[0].propSchema.precision).toEqual({ type: "number", required: false });
    });
  });

  describe("rich-extract", () => {
    it("evaluates .toFixed(), .toUpperCase(), and template literals", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: FORMATTED_METRIC_SOURCE,
        componentId: "FormattedMetric",
        componentFileName: "FormattedMetric.tsx",
        scenarioName: "default",
        props: {
          label: "cpu usage",
          value: 73.456,
          unit: "%",
          precision: 1,
        },
      });
      tempDirs.push(workDir);

      // displayLabel = "CPU USAGE"
      const labelNode = findNode(doc.root, (n) => n.type === "text" && n.text === "CPU USAGE");
      expect(labelNode).toBeDefined();

      // displayValue = "73.5"
      const valueNode = findNode(doc.root, (n) => n.type === "text" && n.text === "73.5");
      expect(valueNode).toBeDefined();

      // summary = "CPU USAGE: 73.5%"
      const summaryNode = findNode(doc.root, (n) => n.type === "text" && n.text === "CPU USAGE: 73.5%");
      expect(summaryNode).toBeDefined();
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 4: MemoizedCard (memo/forwardRef exports)
 * ══════════════════════════════════════════════════════════════════════════════ */

const MEMOIZED_CARD_SOURCE = `
import React, { memo, forwardRef } from "react";

interface MemoizedCardProps {
  title: string;
  description?: string;
  highlighted: boolean;
}

export const MemoizedCard = memo(function MemoizedCard({
  title,
  description,
  highlighted,
}: MemoizedCardProps) {
  const bgColor = highlighted ? "#fef3c7" : "#ffffff";

  return (
    <div style={{ backgroundColor: bgColor, padding: 16, borderRadius: 8 }}>
      <span style={{ fontSize: 18, fontWeight: 700 }}>{title}</span>
      {description && (
        <p style={{ fontSize: 14, color: "#64748b" }}>{description}</p>
      )}
    </div>
  );
});

interface ForwardedInputProps {
  placeholder: string;
  label: string;
}

export const ForwardedInput = forwardRef(
  function ForwardedInput({ placeholder, label }: ForwardedInputProps, ref) {
    return (
      <div className="flex flex-col gap-1">
        <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
        <input ref={ref} placeholder={placeholder} />
      </div>
    );
  },
);
`;

describe("Fixture: MemoizedCard (memo/forwardRef)", () => {
  describe("parser", () => {
    it("discovers memo-wrapped component", () => {
      const results = parseComponentFile("MemoizedCard.tsx", MEMOIZED_CARD_SOURCE);
      const memoized = results.find((r) => r.componentId === "MemoizedCard");
      expect(memoized).toBeDefined();
      expect(memoized!.propsTypeName).toBe("MemoizedCardProps");
      expect(memoized!.discoveredVia).toBe("memo");
      expect(memoized!.propSchema.title).toEqual({ type: "string", required: true });
      expect(memoized!.propSchema.highlighted).toEqual({ type: "boolean", required: true });
    });

    it("discovers forwardRef-wrapped component", () => {
      const results = parseComponentFile("MemoizedCard.tsx", MEMOIZED_CARD_SOURCE);
      const forwarded = results.find((r) => r.componentId === "ForwardedInput");
      expect(forwarded).toBeDefined();
      expect(forwarded!.propsTypeName).toBe("ForwardedInputProps");
      expect(forwarded!.discoveredVia).toBe("forwardRef");
      expect(forwarded!.propSchema.placeholder).toEqual({ type: "string", required: true });
      expect(forwarded!.propSchema.label).toEqual({ type: "string", required: true });
    });
  });

  describe("rich-extract", () => {
    it("renders memo-wrapped component with conditional description", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: MEMOIZED_CARD_SOURCE,
        componentId: "MemoizedCard",
        componentFileName: "MemoizedCard.tsx",
        scenarioName: "highlighted",
        props: {
          title: "Important Card",
          description: "This card is highlighted",
          highlighted: true,
        },
      });
      tempDirs.push(workDir);

      const titleNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Important Card");
      expect(titleNode).toBeDefined();

      const descNode = findNode(doc.root, (n) => n.type === "text" && n.text === "This card is highlighted");
      expect(descNode).toBeDefined();

      // Background should be highlighted color
      expect((doc.root as any).fills).toContainEqual({ type: "solid", color: "#fef3c7" });
    });

    it("hides description when not provided", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: MEMOIZED_CARD_SOURCE,
        componentId: "MemoizedCard",
        componentFileName: "MemoizedCard.tsx",
        scenarioName: "no-desc",
        props: {
          title: "Simple Card",
          highlighted: false,
        },
      });
      tempDirs.push(workDir);

      const titleNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Simple Card");
      expect(titleNode).toBeDefined();

      // Description should not appear (undefined, && short-circuits)
      const allTexts = findTextNodes(doc.root).map((t) => t.text);
      expect(allTexts).not.toContain("This card is highlighted");

      // Background should be white
      expect((doc.root as any).fills).toContainEqual({ type: "solid", color: "#ffffff" });
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 5: DerivedStrings (template literals, string concatenation)
 * ══════════════════════════════════════════════════════════════════════════════ */

const DERIVED_STRINGS_SOURCE = `
interface DerivedStringsProps {
  firstName: string;
  lastName: string;
  score: number;
  items: string[];
}

export function DerivedStrings({
  firstName,
  lastName,
  score,
  items,
}: DerivedStringsProps) {
  const fullName = \`\${firstName} \${lastName}\`;
  const greeting = "Welcome, " + fullName + "!";
  const scoreLabel = \`Score: \${Math.round(score)}%\`;
  const itemCount = \`\${items.length} item\${items.length === 1 ? "" : "s"}\`;

  return (
    <div className="flex flex-col gap-2">
      <span style={{ fontSize: 20, fontWeight: 700 }}>{greeting}</span>
      <span style={{ fontSize: 14 }}>{scoreLabel}</span>
      <span style={{ fontSize: 12, color: "#64748b" }}>{itemCount}</span>
    </div>
  );
}
`;

describe("Fixture: DerivedStrings (derived display strings)", () => {
  describe("parser", () => {
    it("extracts string, number, and array prop types", () => {
      const results = parseComponentFile("DerivedStrings.tsx", DERIVED_STRINGS_SOURCE);
      expect(results).toHaveLength(1);
      expect(results[0].propSchema.firstName).toEqual({ type: "string", required: true });
      expect(results[0].propSchema.lastName).toEqual({ type: "string", required: true });
      expect(results[0].propSchema.score).toEqual({ type: "number", required: true });
      expect(results[0].propSchema.items).toEqual({ type: "array", required: true });
    });
  });

  describe("rich-extract", () => {
    it("evaluates template literals, concatenation, Math.round, and ternary", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DERIVED_STRINGS_SOURCE,
        componentId: "DerivedStrings",
        componentFileName: "DerivedStrings.tsx",
        scenarioName: "default",
        props: {
          firstName: "Jane",
          lastName: "Doe",
          score: 87.6,
          items: ["a", "b", "c"],
        },
      });
      tempDirs.push(workDir);

      // greeting = "Welcome, Jane Doe!"
      const greetingNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Welcome, Jane Doe!");
      expect(greetingNode).toBeDefined();

      // scoreLabel = "Score: 88%"
      const scoreNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Score: 88%");
      expect(scoreNode).toBeDefined();

      // itemCount = "3 items" (plural)
      const countNode = findNode(doc.root, (n) => n.type === "text" && n.text === "3 items");
      expect(countNode).toBeDefined();
    });

    it("handles singular item count", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DERIVED_STRINGS_SOURCE,
        componentId: "DerivedStrings",
        componentFileName: "DerivedStrings.tsx",
        scenarioName: "single-item",
        props: {
          firstName: "John",
          lastName: "Smith",
          score: 100,
          items: ["only"],
        },
      });
      tempDirs.push(workDir);

      // itemCount = "1 item" (singular)
      const countNode = findNode(doc.root, (n) => n.type === "text" && n.text === "1 item");
      expect(countNode).toBeDefined();
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Extraction confidence and warning improvements
 * ══════════════════════════════════════════════════════════════════════════════ */

describe("Extraction warnings", () => {
  it("produces structured warnings with warningCategory for unknown imports", () => {
    const results = parseComponentFile("Widget.tsx", `
      import { ExternalProps } from "./types";
      export function Widget(props: ExternalProps) {
        return <div />;
      }
    `);
    expect(results).toHaveLength(1);
    expect(results[0].extractionWarnings).toBeDefined();
    expect(results[0].extractionWarnings.length).toBeGreaterThan(0);
    expect(results[0].extractionWarnings[0].warningCategory).toBe("unsupported-pattern");
  });

  it("discoveredVia is 'direct' for normal function exports", () => {
    const results = parseComponentFile("Button.tsx", `
      interface ButtonProps { label: string; }
      export function Button(props: ButtonProps) {
        return <button>{props.label}</button>;
      }
    `);
    expect(results[0].discoveredVia).toBe("direct");
  });

  it("discoveredVia is 'memo' for React.memo wrapped exports", () => {
    const results = parseComponentFile("Tile.tsx", `
      import React from "react";
      interface TileProps { title: string; }
      export const Tile = React.memo(function Tile(props: TileProps) {
        return <div>{props.title}</div>;
      });
    `);
    expect(results[0].discoveredVia).toBe("memo");
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Component discovery improvements
 * ══════════════════════════════════════════════════════════════════════════════ */

describe("Component discovery", () => {
  it("discovers export default memo(Component)", () => {
    const results = parseComponentFile("Tile.tsx", `
      import { memo } from "react";
      interface TileProps { title: string; }
      function Tile(props: TileProps) {
        return <div>{props.title}</div>;
      }
      export default memo(Tile);
    `);
    // Should find the component even though it is exported via default + memo
    expect(results.length).toBeGreaterThanOrEqual(1);
    const tile = results.find((r) => r.componentId === "Tile");
    expect(tile).toBeDefined();
    expect(tile!.propsTypeName).toBe("TileProps");
  });

  it("discovers React.memo(function Foo() {})", () => {
    const results = parseComponentFile("Foo.tsx", `
      import React from "react";
      interface FooProps { name: string; }
      export const Foo = React.memo(function Foo(props: FooProps) {
        return <div>{props.name}</div>;
      });
    `);
    expect(results).toHaveLength(1);
    expect(results[0].componentId).toBe("Foo");
    expect(results[0].discoveredVia).toBe("memo");
  });

  it("discovers React.forwardRef((props, ref) => ...)", () => {
    const results = parseComponentFile("Input.tsx", `
      import React from "react";
      interface InputProps { placeholder: string; }
      export const FancyInput = React.forwardRef(function FancyInput(props: InputProps, ref) {
        return <input ref={ref} placeholder={props.placeholder} />;
      });
    `);
    expect(results).toHaveLength(1);
    expect(results[0].componentId).toBe("FancyInput");
    expect(results[0].discoveredVia).toBe("forwardRef");
  });
});
