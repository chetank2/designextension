import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateRenderSchemaFromSidecar } from "../rich-extract.js";

/**
 * Helper: create a temp workspace with a component file and sidecar,
 * then run the rich extractor.
 */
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
    `scenario-rich-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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

/** Recursively find a node by a predicate in the schema tree. */
function findNode(
  node: { type: string; children?: unknown[] },
  predicate: (n: any) => boolean,
): any | undefined {
  if (predicate(node)) return node;
  if ("children" in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findNode(child as any, predicate);
      if (found) return found;
    }
  }
  return undefined;
}

// Shared temp dir tracker for cleanup
const tempDirs: string[] = [];

afterAll(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe("generateRenderSchemaFromSidecar", () => {
  it("extracts a simple component with a div wrapper and text children", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Greeting({ name }: { name: string }) {
          return <div><span>Hello {name}</span></div>;
        }
      `,
      componentId: "Greeting",
      scenarioName: "default",
      props: { name: "World" },
    });
    tempDirs.push(workDir);

    expect(doc.componentId).toBe("Greeting");
    expect(doc.scenarioName).toBe("default");
    expect(doc.root.type).toBe("frame");
    // The root should be a div frame
    expect(doc.root.name).toBe("div");

    // Should contain "Hello" text and "World" text somewhere in tree
    const textNode = findNode(doc.root, (n) => n.type === "text" && n.text === "World");
    expect(textNode).toBeDefined();
  });

  it("handles conditional rendering (ternary) with props context", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Status({ isOnline }: { isOnline: boolean }) {
          return (
            <div>
              {isOnline ? <span>Online</span> : <span>Offline</span>}
            </div>
          );
        }
      `,
      componentId: "Status",
      scenarioName: "online",
      props: { isOnline: true },
    });
    tempDirs.push(workDir);

    const online = findNode(doc.root, (n) => n.type === "text" && n.text === "Online");
    const offline = findNode(doc.root, (n) => n.type === "text" && n.text === "Offline");
    expect(online).toBeDefined();
    expect(offline).toBeUndefined();
  });

  it("handles conditional rendering with falsy condition", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Status({ isOnline }: { isOnline: boolean }) {
          return (
            <div>
              {isOnline ? <span>Online</span> : <span>Offline</span>}
            </div>
          );
        }
      `,
      componentId: "Status",
      scenarioName: "offline",
      props: { isOnline: false },
    });
    tempDirs.push(workDir);

    const online = findNode(doc.root, (n) => n.type === "text" && n.text === "Online");
    const offline = findNode(doc.root, (n) => n.type === "text" && n.text === "Offline");
    expect(online).toBeUndefined();
    expect(offline).toBeDefined();
  });

  it("classifies Button as 'button' renderKind", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Page() {
          return <div><Button>Click me</Button></div>;
        }
      `,
      componentId: "Page",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const button = findNode(doc.root, (n) => n.name === "Button");
    expect(button).toBeDefined();
    expect(button.renderKind).toBe("button");
  });

  it("classifies Card as 'card' renderKind", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Page() {
          return <div><Card>Content</Card></div>;
        }
      `,
      componentId: "Page",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const card = findNode(doc.root, (n) => n.name === "Card");
    expect(card).toBeDefined();
    expect(card.renderKind).toBe("card");
  });

  it("classifies img as 'image' renderKind", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Page() {
          return <div><img src="test.png" alt="test" /></div>;
        }
      `,
      componentId: "Page",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const img = findNode(doc.root, (n) => n.name === "img");
    expect(img).toBeDefined();
    expect(img.renderKind).toBe("image");
  });

  it("parses utility classes (flex, gap-*, px-*, bg-*)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Layout() {
          return <div className="flex gap-4 px-6 bg-surface-primary"><span>Content</span></div>;
        }
      `,
      componentId: "Layout",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect(doc.root.type).toBe("frame");
    const root = doc.root as any;
    // flex sets layout to horizontal by default
    expect(root.layout).toBe("horizontal");
    // gap-4 should set a gap value
    expect(root.gap).toBe("4");
    // px-6 should set left/right padding
    expect(root.padding?.left).toBe("6");
    expect(root.padding?.right).toBe("6");
    // bg-surface-primary should create a fill
    expect(root.fills).toBeDefined();
    expect(root.fills[0].color).toBe("var(--surface-primary)");
  });

  it("extracts inline styles (backgroundColor, padding)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Box() {
          return <div style={{ backgroundColor: "#ff0000", padding: 16 }}><span>Red box</span></div>;
        }
      `,
      componentId: "Box",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const root = doc.root as any;
    expect(root.fills).toBeDefined();
    expect(root.fills[0].color).toBe("#ff0000");
    expect(root.padding).toEqual({ top: 16, right: 16, bottom: 16, left: 16 });
  });

  it("handles self-closing img element", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Avatar() {
          return <div><img src="avatar.png" alt="User" /></div>;
        }
      `,
      componentId: "Avatar",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const img = findNode(doc.root, (n) => n.name === "img");
    expect(img).toBeDefined();
    expect(img.renderKind).toBe("image");
    expect(img.type).toBe("frame");
  });

  it("handles self-closing hr element as a frame", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Divider() {
          return <div><hr /></div>;
        }
      `,
      componentId: "Divider",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const hr = findNode(doc.root, (n) => n.name === "hr");
    expect(hr).toBeDefined();
    expect(hr.type).toBe("frame");
  });

  it("throws when component is not found in source file", async () => {
    const workDir = path.join(
      tmpdir(),
      `scenario-rich-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(workDir, { recursive: true });
    tempDirs.push(workDir);

    const componentPath = path.join(workDir, "Other.tsx");
    await writeFile(componentPath, `export function Other() { return <div />; }`, "utf8");

    const sidecar = {
      componentId: "Missing",
      filePath: "Other.tsx",
      propSchema: {},
      scenarios: [
        {
          scenarioName: "default",
          description: "test",
          conditions: {},
          props: {},
          mockData: {},
        },
      ],
    };
    const sidecarPath = path.join(workDir, "Missing.scenario.json");
    await writeFile(sidecarPath, JSON.stringify(sidecar), "utf8");

    await expect(
      generateRenderSchemaFromSidecar({
        workspaceRoot: workDir,
        sidecarPath,
        scenarioName: "default",
      }),
    ).rejects.toThrow('Component "Missing" was not found');
  });

  it("throws when scenario is not found in sidecar", async () => {
    const workDir = path.join(
      tmpdir(),
      `scenario-rich-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(workDir, { recursive: true });
    tempDirs.push(workDir);

    const componentPath = path.join(workDir, "Comp.tsx");
    await writeFile(componentPath, `export function Comp() { return <div />; }`, "utf8");

    const sidecar = {
      componentId: "Comp",
      filePath: "Comp.tsx",
      propSchema: {},
      scenarios: [
        {
          scenarioName: "default",
          description: "test",
          conditions: {},
          props: {},
          mockData: {},
        },
      ],
    };
    const sidecarPath = path.join(workDir, "Comp.scenario.json");
    await writeFile(sidecarPath, JSON.stringify(sidecar), "utf8");

    await expect(
      generateRenderSchemaFromSidecar({
        workspaceRoot: workDir,
        sidecarPath,
        scenarioName: "nonexistent",
      }),
    ).rejects.toThrow('Scenario "nonexistent" was not found');
  });

  it("produces correct meta fields in the document", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Simple() {
          return <div>Hello</div>;
        }
      `,
      componentId: "Simple",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect(doc.version).toBe("0.1");
    expect(doc.componentId).toBe("Simple");
    expect(doc.scenarioName).toBe("default");
    expect(doc.sourceFile).toContain("Component.tsx");
    expect(doc.meta?.extractedAt).toBeDefined();
  });

  it("handles flex-col utility class as vertical layout", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Stack() {
          return <div className="flex flex-col gap-2"><span>A</span><span>B</span></div>;
        }
      `,
      componentId: "Stack",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).layout).toBe("vertical");
  });

  /* ── Phase 14: Expression materialization improvements ── */

  it("evaluates template literals with prop values", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Greeting({ name, age }: { name: string; age: number }) {
          return <div><span>{\`Hello \${name}, you are \${age} years old\`}</span></div>;
        }
      `,
      componentId: "Greeting",
      scenarioName: "default",
      props: { name: "Alice", age: 30 },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Hello Alice, you are 30 years old");
    expect(textNode).toBeDefined();
  });

  it("evaluates Math.round expression", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Stat({ value }: { value: number }) {
          return <div><span>{Math.round(value)}</span></div>;
        }
      `,
      componentId: "Stat",
      scenarioName: "default",
      props: { value: 3.7 },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "4");
    expect(textNode).toBeDefined();
  });

  it("evaluates Math.floor expression", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Stat({ value }: { value: number }) {
          return <div><span>{Math.floor(value)}</span></div>;
        }
      `,
      componentId: "Stat",
      scenarioName: "default",
      props: { value: 3.7 },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "3");
    expect(textNode).toBeDefined();
  });

  it("evaluates string methods (toUpperCase, toLowerCase, trim)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Label({ text }: { text: string }) {
          return <div><span>{text.toUpperCase()}</span></div>;
        }
      `,
      componentId: "Label",
      scenarioName: "default",
      props: { text: "hello world" },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "HELLO WORLD");
    expect(textNode).toBeDefined();
  });

  it("evaluates number.toFixed()", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Price({ amount }: { amount: number }) {
          return <div><span>{amount.toFixed(2)}</span></div>;
        }
      `,
      componentId: "Price",
      scenarioName: "default",
      props: { amount: 9.5 },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "9.50");
    expect(textNode).toBeDefined();
  });

  it("evaluates nullish coalescing (value ?? fallback)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Display({ label }: { label?: string }) {
          return <div><span>{label ?? "Default"}</span></div>;
        }
      `,
      componentId: "Display",
      scenarioName: "default",
      props: {},
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Default");
    expect(textNode).toBeDefined();
  });

  it("evaluates nullish coalescing with non-null value", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Display({ label }: { label?: string }) {
          return <div><span>{label ?? "Default"}</span></div>;
        }
      `,
      componentId: "Display",
      scenarioName: "default",
      props: { label: "Custom" },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Custom");
    expect(textNode).toBeDefined();
  });

  it("evaluates optional chaining that resolves (obj?.prop)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function UserCard({ user }: { user?: { name: string } }) {
          return <div><span>{user?.name ?? "Unknown"}</span></div>;
        }
      `,
      componentId: "UserCard",
      scenarioName: "default",
      props: { user: { name: "Alice" } },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Alice");
    expect(textNode).toBeDefined();
  });

  it("evaluates optional chaining with null object", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function UserCard({ user }: { user?: { name: string } }) {
          return <div><span>{user?.name ?? "Unknown"}</span></div>;
        }
      `,
      componentId: "UserCard",
      scenarioName: "default",
      props: {},
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Unknown");
    expect(textNode).toBeDefined();
  });

  it("evaluates local helper function calls inside derived display text", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        const formatLabel = (value: string) => value.toUpperCase();

        export function Display({ label }: { label: string }) {
          const displayValue = \`\${formatLabel(label)} ready\`;
          return <div><span>{displayValue}</span></div>;
        }
      `,
      componentId: "Display",
      scenarioName: "default",
      props: { label: "picker" },
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "PICKER ready");
    expect(textNode).toBeDefined();
  });

  it("evaluates useState tuple destructuring for static default branches", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        import { useState } from "react";

        export function Disclosure() {
          const [isOpen] = useState(false);
          return <div><span>{isOpen ? "Open" : "Closed"}</span></div>;
        }
      `,
      componentId: "Disclosure",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Closed");
    expect(textNode).toBeDefined();
  });

  it("evaluates imported helper functions with array reduce", async () => {
    const workDir = path.join(
      tmpdir(),
      `scenario-rich-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await mkdir(path.join(workDir, "utils"), { recursive: true });
    await writeFile(
      path.join(workDir, "utils", "score.ts"),
      `
        const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
        export const buildScore = (items: Array<{ count: number }>) => {
          const maxCount = items.reduce((max, current) => current.count > max ? current.count : max, 0);
          return clamp(maxCount, 0, 100);
        };
      `,
      "utf8",
    );
    await writeFile(
      path.join(workDir, "Component.tsx"),
      `
        import { buildScore } from "./utils/score";
        export function Health({ items }: { items: Array<{ count: number }> }) {
          const score = buildScore(items);
          return <div><span>{score}</span></div>;
        }
      `,
      "utf8",
    );
    const sidecarPath = path.join(workDir, "Health.scenario.json");
    await writeFile(sidecarPath, JSON.stringify({
      componentId: "Health",
      filePath: "Component.tsx",
      propSchema: {},
      scenarios: [{
        scenarioName: "default",
        description: "Default",
        conditions: {},
        props: { items: [{ count: 12 }, { count: 34 }] },
        mockData: {},
      }],
    }), "utf8");
    tempDirs.push(workDir);

    const doc = await generateRenderSchemaFromSidecar({
      workspaceRoot: workDir,
      sidecarPath,
      scenarioName: "default",
    });

    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "34");
    expect(textNode).toBeDefined();
  });

  /* ── Phase 14: Collection map materialization ── */

  it("materializes array.map() with repeated children (up to 3)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function List({ items }: { items: string[] }) {
          return (
            <div>
              {items.map(item => <span>{item}</span>)}
            </div>
          );
        }
      `,
      componentId: "List",
      scenarioName: "default",
      props: { items: ["Apple", "Banana", "Cherry", "Date"] },
    });
    tempDirs.push(workDir);

    // Should materialize first 3 items
    const apple = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Apple");
    const banana = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Banana");
    const cherry = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Cherry");
    const date = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Date");
    expect(apple).toBeDefined();
    expect(banana).toBeDefined();
    expect(cherry).toBeDefined();
    // 4th item should NOT be materialized
    expect(date).toBeUndefined();
  });

  it("materializes array.map() with object items", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function UserList({ users }: { users: { name: string }[] }) {
          return (
            <div>
              {users.map(user => <div><span>{user.name}</span></div>)}
            </div>
          );
        }
      `,
      componentId: "UserList",
      scenarioName: "default",
      props: { users: [{ name: "Alice" }, { name: "Bob" }] },
    });
    tempDirs.push(workDir);

    const alice = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Alice");
    const bob = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Bob");
    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
  });

  it("materializes array.map() with (item, index) => pattern", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function NumberedList({ items }: { items: string[] }) {
          return (
            <div>
              {items.map((item, index) => <span>{\`\${index}: \${item}\`}</span>)}
            </div>
          );
        }
      `,
      componentId: "NumberedList",
      scenarioName: "default",
      props: { items: ["First", "Second"] },
    });
    tempDirs.push(workDir);

    const first = findNode(doc.root, (n: any) => n.type === "text" && n.text === "0: First");
    const second = findNode(doc.root, (n: any) => n.type === "text" && n.text === "1: Second");
    expect(first).toBeDefined();
    expect(second).toBeDefined();
  });

  /* ── Phase 14: JSX attribute extraction (icon prop) ── */

  it("extracts JSX elements passed as icon prop", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function SearchField() {
          return <Input icon={<IconSearch />} placeholder="Search..." />;
        }
      `,
      componentId: "SearchField",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    // The Input should have a child frame for the IconSearch
    const iconNode = findNode(doc.root, (n: any) => n.name === "IconSearch");
    expect(iconNode).toBeDefined();
  });

  it("extracts arrow function JSX props (e.g. prefix={() => <Icon />})", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function PriceInput() {
          return <Input prefix={() => <span>$</span>} placeholder="0.00" />;
        }
      `,
      componentId: "PriceInput",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    // Should extract the span from the arrow function
    const dollarNode = findNode(doc.root, (n: any) => n.name === "span");
    expect(dollarNode).toBeDefined();
  });

  /* ── Phase 14: Expanded utility class support ── */

  it("parses rounded-* utility classes", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Box() {
          return <div className="rounded-lg"><span>Content</span></div>;
        }
      `,
      componentId: "Box",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).radius).toBe("var(--radius-lg)");
  });

  it("parses rounded-full utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Avatar() {
          return <div className="rounded-full"><span>AV</span></div>;
        }
      `,
      componentId: "Avatar",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).radius).toBe("999px");
  });

  it("parses border utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Card() {
          return <div className="border"><span>Content</span></div>;
        }
      `,
      componentId: "Card",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).strokes).toEqual([{ color: "var(--border-primary)", width: 1 }]);
  });

  it("parses text-sm, text-lg size utility classes", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Label() {
          return <div className="text-sm"><span>Small text</span></div>;
        }
      `,
      componentId: "Label",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.fontSize).toBe("14px");
  });

  it("parses font-bold utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Title() {
          return <div className="font-bold"><span>Bold text</span></div>;
        }
      `,
      componentId: "Title",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.fontWeight).toBe(700);
  });

  it("parses w-* and h-* utility classes (Tailwind spacing scale)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Box() {
          return <div className="w-10 h-8"><span>Sized</span></div>;
        }
      `,
      componentId: "Box",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    // w-10 = 40px, h-8 = 32px
    expect((doc.root as any).width).toBe("40px");
    expect((doc.root as any).height).toBe("32px");
  });

  it("parses hidden utility class as display: none", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Hidden() {
          return <div className="hidden"><span>Invisible</span></div>;
        }
      `,
      componentId: "Hidden",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.display).toBe("none");
  });

  it("parses shadow-md utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Card() {
          return <div className="shadow-md"><span>Shadowed</span></div>;
        }
      `,
      componentId: "Card",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.boxShadow).toBe("0 4px 6px rgba(0,0,0,0.1)");
  });

  it("parses overflow-hidden utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Container() {
          return <div className="overflow-hidden"><span>Clipped</span></div>;
        }
      `,
      componentId: "Container",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.overflow).toBe("hidden");
  });

  it("parses grid and grid-cols-* utility classes", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Grid() {
          return <div className="grid grid-cols-3"><span>A</span><span>B</span><span>C</span></div>;
        }
      `,
      componentId: "Grid",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.display).toBe("grid");
    expect((doc.root as any).styleHints.css.gridTemplateColumns).toBe("repeat(3, 1fr)");
  });

  it("parses opacity-* utility class", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Faded() {
          return <div className="opacity-50"><span>Half visible</span></div>;
        }
      `,
      componentId: "Faded",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.opacity).toBe(0.5);
  });

  /* ── Phase 14: CSS Module class detection ── */

  it("detects CSS Module className and records it in styleHints", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        import styles from './Component.module.css';

        export function Header() {
          return <div className={styles.header}><span>Title</span></div>;
        }
      `,
      componentId: "Header",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.className).toBe("header");
  });

  it("detects CSS Module with namespace import", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        import * as css from './Widget.module.scss';

        export function Widget() {
          return <div className={css.container}><span>Content</span></div>;
        }
      `,
      componentId: "Widget",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect((doc.root as any).styleHints.css.className).toBe("container");
  });

  /* ── Phase 17: Additional edge cases ── */

  it("handles component with spread props on JSX element", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Wrapper({ className, ...rest }: { className?: string; id?: string; title?: string }) {
          return <div className={className} {...rest}><span>Content</span></div>;
        }
      `,
      componentId: "Wrapper",
      scenarioName: "default",
      props: { className: "my-class", id: "wrapper-1", title: "My Wrapper" },
    });
    tempDirs.push(workDir);

    // The component should still parse and produce a valid doc
    expect(doc.componentId).toBe("Wrapper");
    expect(doc.root.type).toBe("frame");
    const content = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Content");
    expect(content).toBeDefined();
  });

  it("handles component with multiple conditional ternaries", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function StatusBadge({ status }: { status: 'active' | 'inactive' | 'pending' }) {
          return (
            <div>
              {status === 'active' ? (
                <span>Active</span>
              ) : status === 'pending' ? (
                <span>Pending</span>
              ) : (
                <span>Inactive</span>
              )}
            </div>
          );
        }
      `,
      componentId: "StatusBadge",
      scenarioName: "pending",
      props: { status: "pending" },
    });
    tempDirs.push(workDir);

    const pending = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Pending");
    expect(pending).toBeDefined();
    const active = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Active");
    expect(active).toBeUndefined();
  });

  it("handles component with logical AND conditional rendering", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Alert({ message, showIcon }: { message: string; showIcon: boolean }) {
          return (
            <div>
              {showIcon && <span>!</span>}
              <span>{message}</span>
            </div>
          );
        }
      `,
      componentId: "Alert",
      scenarioName: "with-icon",
      props: { message: "Warning", showIcon: true },
    });
    tempDirs.push(workDir);

    const icon = findNode(doc.root, (n: any) => n.type === "text" && n.text === "!");
    expect(icon).toBeDefined();
    const msg = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Warning");
    expect(msg).toBeDefined();
  });

  it("handles component with logical AND conditional (falsy)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Alert({ message, showIcon }: { message: string; showIcon: boolean }) {
          return (
            <div>
              {showIcon && <span>!</span>}
              <span>{message}</span>
            </div>
          );
        }
      `,
      componentId: "Alert",
      scenarioName: "no-icon",
      props: { message: "Info", showIcon: false },
    });
    tempDirs.push(workDir);

    const icon = findNode(doc.root, (n: any) => n.type === "text" && n.text === "!");
    expect(icon).toBeUndefined();
    const msg = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Info");
    expect(msg).toBeDefined();
  });

  it("handles early return guard by selecting JSX return", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Guarded({ isOpen }: { isOpen: boolean }) {
          if (!isOpen) return null;
          return <div><span>Open</span></div>;
        }
      `,
      componentId: "Guarded",
      scenarioName: "open",
      props: { isOpen: true },
    });
    tempDirs.push(workDir);

    const openText = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Open");
    expect(openText).toBeDefined();
  });

  it("handles HOC-wrapped component (memo)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        import { memo } from "react";
        export const Wrapped = memo(function Wrapped({ label }: { label: string }) {
          return <div><span>{label}</span></div>;
        });
      `,
      componentId: "Wrapped",
      scenarioName: "default",
      props: { label: "Wrapped Label" },
    });
    tempDirs.push(workDir);

    const label = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Wrapped Label");
    expect(label).toBeDefined();
  });

  it("resolves className from clsx-style calls", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Box({ active }: { active: boolean }) {
          return (
            <div className={clsx("flex", active && "items-center")}>
              <span>Hi</span>
            </div>
          );
        }
      `,
      componentId: "Box",
      scenarioName: "default",
      props: { active: true },
    });
    tempDirs.push(workDir);

    expect((doc.root as any).layout).toBe("horizontal");
    expect((doc.root as any).styleHints.css.alignItems).toBe("center");
  });

  it("evaluates object spread in style props", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function SpreadStyle({ active }: { active: boolean }) {
          const base = { padding: 12 };
          const style = { ...base, backgroundColor: active ? "#ff0000" : "#00ff00" };
          return <div style={style}><span>Test</span></div>;
        }
      `,
      componentId: "SpreadStyle",
      scenarioName: "default",
      props: { active: true },
    });
    tempDirs.push(workDir);

    expect((doc.root as any).padding).toEqual({ top: 12, right: 12, bottom: 12, left: 12 });
    expect((doc.root as any).fills[0].color).toBe("#ff0000");
  });

  it("evaluates relational conditions (>) in rendering", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function Meter({ count }: { count: number }) {
          return (
            <div>
              {count > 3 ? <span>High</span> : <span>Low</span>}
            </div>
          );
        }
      `,
      componentId: "Meter",
      scenarioName: "default",
      props: { count: 5 },
    });
    tempDirs.push(workDir);

    const high = findNode(doc.root, (n: any) => n.type === "text" && n.text === "High");
    expect(high).toBeDefined();
  });

  it("handles fragment root with multiple children", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function FragmentRoot() {
          return (
            <>
              <span>Alpha</span>
              <span>Beta</span>
            </>
          );
        }
      `,
      componentId: "FragmentRoot",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    const alpha = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Alpha");
    const beta = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Beta");
    expect(alpha).toBeDefined();
    expect(beta).toBeDefined();
  });

  it("handles component with destructured nested prop access", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function UserAvatar({ user }: { user: { name: string; avatar: string } }) {
          return (
            <div>
              <img src={user.avatar} alt={user.name} />
              <span>{user.name}</span>
            </div>
          );
        }
      `,
      componentId: "UserAvatar",
      scenarioName: "default",
      props: { user: { name: "Alice", avatar: "/alice.png" } },
    });
    tempDirs.push(workDir);

    const nameNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Alice");
    expect(nameNode).toBeDefined();
  });

  it("handles component with empty children (self-closing)", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export function EmptyState() {
          return (
            <div>
              <img src="empty.svg" alt="No data" />
              <br />
              <hr />
            </div>
          );
        }
      `,
      componentId: "EmptyState",
      scenarioName: "default",
    });
    tempDirs.push(workDir);

    expect(doc.componentId).toBe("EmptyState");
    expect(doc.root.type).toBe("frame");
    const imgNode = findNode(doc.root, (n: any) => n.name === "img");
    expect(imgNode).toBeDefined();
  });

  it("handles arrow function component", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export const ArrowComp = ({ label }: { label: string }) => {
          return <div><span>{label}</span></div>;
        };
      `,
      componentId: "ArrowComp",
      scenarioName: "default",
      props: { label: "Arrow Label" },
    });
    tempDirs.push(workDir);

    expect(doc.componentId).toBe("ArrowComp");
    const labelNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Arrow Label");
    expect(labelNode).toBeDefined();
  });

  it("handles default export component", async () => {
    const { doc, workDir } = await extractWithFixture({
      componentSource: `
        export default function DefaultComp({ text }: { text: string }) {
          return <div><span>{text}</span></div>;
        }
      `,
      componentId: "DefaultComp",
      scenarioName: "default",
      props: { text: "Default Export" },
      componentFileName: "DefaultComp.tsx",
    });
    tempDirs.push(workDir);

    expect(doc.componentId).toBe("DefaultComp");
    const textNode = findNode(doc.root, (n: any) => n.type === "text" && n.text === "Default Export");
    expect(textNode).toBeDefined();
  });
});
