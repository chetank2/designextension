import { describe, it, expect, afterAll } from "vitest";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseComponentFile } from "../parser.js";
import { generateRenderSchemaFromSidecar } from "../rich-extract.js";
import type { UISchemaNode, UITextNode, UIFrameNode } from "ui-schema";

/* ── Helpers (same pattern as rich-extract.test.ts) ── */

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
    `scenario-e2e-fixture-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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

/** Recursively find all nodes matching a predicate. */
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

/** Find all text nodes in the tree. */
function findTextNodes(node: UISchemaNode): UITextNode[] {
  if (node.type === "text") return [node];
  if (node.type === "frame") return node.children.flatMap(findTextNodes);
  return [];
}

/** Find all frame nodes in the tree. */
function findFrameNodes(node: UISchemaNode): UIFrameNode[] {
  if (node.type === "frame") {
    return [node, ...node.children.flatMap(findFrameNodes)];
  }
  return [];
}

// Shared temp dir tracker for cleanup
const tempDirs: string[] = [];

afterAll(async () => {
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 1: DashboardHeader
 *
 * Props: title (string), subtitle? (string), showBreadcrumbs (boolean),
 *        actions? (ReactNode)
 * JSX: header with flex layout, conditional breadcrumbs, title/subtitle,
 *      optional actions slot
 * ══════════════════════════════════════════════════════════════════════════════ */

const DASHBOARD_HEADER_SOURCE = `
interface DashboardHeaderProps {
  title: string;
  subtitle?: string;
  showBreadcrumbs: boolean;
  actions?: ReactNode;
}

export function DashboardHeader({ title, subtitle, showBreadcrumbs, actions }: DashboardHeaderProps) {
  return (
    <header className="flex items-center justify-between px-6 py-4">
      <div className="flex flex-col gap-1">
        {showBreadcrumbs && (
          <nav className="flex gap-2">
            <span style={{ fontSize: 12, color: "#64748b" }}>Home</span>
            <span style={{ fontSize: 12, color: "#64748b" }}>/</span>
            <span style={{ fontSize: 12, color: "#64748b" }}>Dashboard</span>
          </nav>
        )}
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>{title}</h1>
        {subtitle && <p style={{ fontSize: 14, color: "#64748b" }}>{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </header>
  );
}
`;

describe("E2E Fixture: DashboardHeader", () => {
  describe("parser", () => {
    it("extracts the correct propSchema with required and optional props", () => {
      const results = parseComponentFile("DashboardHeader.tsx", DASHBOARD_HEADER_SOURCE);
      expect(results).toHaveLength(1);
      const component = results[0];

      expect(component.componentId).toBe("DashboardHeader");
      expect(component.exportName).toBe("DashboardHeader");
      expect(component.propsTypeName).toBe("DashboardHeaderProps");

      // Required props
      expect(component.propSchema.title).toEqual({ type: "string", required: true });
      expect(component.propSchema.showBreadcrumbs).toEqual({ type: "boolean", required: true });

      // Optional props
      expect(component.propSchema.subtitle).toEqual({ type: "string", required: false });
      // ReactNode is not a locally-defined type so it resolves to "unknown"
      expect(component.propSchema.actions).toEqual({ type: "unknown", required: false });

      expect(component.requiredProps).toEqual(expect.arrayContaining(["title", "showBreadcrumbs"]));
      expect(component.optionalProps).toEqual(expect.arrayContaining(["subtitle", "actions"]));
    });

    it("detects showBreadcrumbs as a variant driver", () => {
      const results = parseComponentFile("DashboardHeader.tsx", DASHBOARD_HEADER_SOURCE);
      const component = results[0];

      expect(component.variantDrivers).toContain("showBreadcrumbs");
      expect(component.variantDrivers).not.toContain("title");
      expect(component.variantDrivers).not.toContain("subtitle");
    });
  });

  describe("rich-extract", () => {
    it("scenario: default — renders title, subtitle, breadcrumbs, and actions slot", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DASHBOARD_HEADER_SOURCE,
        componentId: "DashboardHeader",
        componentFileName: "DashboardHeader.tsx",
        scenarioName: "default",
        props: {
          title: "Fleet Overview",
          subtitle: "Real-time monitoring dashboard",
          showBreadcrumbs: true,
          actions: true,
        },
      });
      tempDirs.push(workDir);

      expect(doc.componentId).toBe("DashboardHeader");
      expect(doc.scenarioName).toBe("default");
      expect(doc.root.type).toBe("frame");
      expect(doc.root.name).toBe("header");

      // The root header element defaults to horizontal layout
      expect((doc.root as any).layout).toBe("horizontal");

      // Title text is present
      const titleNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Fleet Overview");
      expect(titleNode).toBeDefined();

      // Subtitle text is present (subtitle is truthy)
      const subtitleNode = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "Real-time monitoring dashboard",
      );
      expect(subtitleNode).toBeDefined();

      // Breadcrumbs nav is present (showBreadcrumbs=true)
      const navNode = findNode(doc.root, (n) => n.name === "nav");
      expect(navNode).toBeDefined();
      expect(navNode.layout).toBe("horizontal");

      const homeText = findNode(doc.root, (n) => n.type === "text" && n.text === "Home");
      expect(homeText).toBeDefined();
      const dashText = findNode(doc.root, (n) => n.type === "text" && n.text === "Dashboard");
      expect(dashText).toBeDefined();

      // Actions slot is rendered (actions is truthy)
      // The actions div should exist as a child of the header
      const actionsDivs = findFrameNodes(doc.root).filter(
        (f) => f.name === "div" && f.layout === "horizontal",
      );
      expect(actionsDivs.length).toBeGreaterThanOrEqual(1);
    });

    it("scenario: minimal — renders only the title, no breadcrumbs or subtitle", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DASHBOARD_HEADER_SOURCE,
        componentId: "DashboardHeader",
        componentFileName: "DashboardHeader.tsx",
        scenarioName: "minimal",
        props: {
          title: "Dashboard",
          showBreadcrumbs: false,
        },
      });
      tempDirs.push(workDir);

      expect(doc.scenarioName).toBe("minimal");

      // Title is present
      const titleNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Dashboard");
      expect(titleNode).toBeDefined();

      // Breadcrumbs should NOT be present (showBreadcrumbs=false, && short-circuits)
      const homeText = findNode(doc.root, (n) => n.type === "text" && n.text === "Home");
      expect(homeText).toBeUndefined();

      const navNode = findNode(doc.root, (n) => n.name === "nav");
      expect(navNode).toBeUndefined();

      // Subtitle should NOT be present (undefined is falsy, && short-circuits)
      const allTexts = findTextNodes(doc.root).map((t) => t.text);
      expect(allTexts).not.toContain("Real-time monitoring dashboard");
    });

    it("scenario: with-breadcrumbs — breadcrumbs visible, no subtitle or actions", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DASHBOARD_HEADER_SOURCE,
        componentId: "DashboardHeader",
        componentFileName: "DashboardHeader.tsx",
        scenarioName: "with-breadcrumbs",
        props: {
          title: "Analytics",
          showBreadcrumbs: true,
        },
      });
      tempDirs.push(workDir);

      // Breadcrumbs are present
      const navNode = findNode(doc.root, (n) => n.name === "nav");
      expect(navNode).toBeDefined();
      const homeText = findNode(doc.root, (n) => n.type === "text" && n.text === "Home");
      expect(homeText).toBeDefined();
      const slashText = findNode(doc.root, (n) => n.type === "text" && n.text === "/");
      expect(slashText).toBeDefined();

      // Title is present
      const titleNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Analytics");
      expect(titleNode).toBeDefined();

      // Subtitle and actions are not provided (undefined), so their && blocks yield nothing
      const allTexts = findTextNodes(doc.root).map((t) => t.text);
      expect(allTexts).not.toContain("Real-time monitoring dashboard");
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 2: CriticalJourneyCard
 *
 * Props: journeyName (string), status ('healthy'|'degraded'|'failing'),
 *        metric (number), trend ('up'|'down'|'flat')
 * JSX: Card wrapper with status badge (color varies by status),
 *      metric display, trend indicator
 * ══════════════════════════════════════════════════════════════════════════════ */

const CRITICAL_JOURNEY_CARD_SOURCE = `
interface CriticalJourneyCardProps {
  journeyName: string;
  status: 'healthy' | 'degraded' | 'failing';
  metric: number;
  trend: 'up' | 'down' | 'flat';
}

export function CriticalJourneyCard({ journeyName, status, metric, trend }: CriticalJourneyCardProps) {
  const statusColor = status === 'healthy' ? '#22c55e' : status === 'degraded' ? '#f59e0b' : '#ef4444';
  const trendIcon = trend === 'up' ? 'arrow-up' : trend === 'down' ? 'arrow-down' : 'minus';

  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{journeyName}</span>
        <span style={{ fontSize: 12, color: statusColor, fontWeight: 600 }}>{status}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
        <span style={{ fontSize: 32, fontWeight: 700 }}>{metric}</span>
        <span style={{ fontSize: 12, color: "#64748b" }}>{trendIcon}</span>
      </div>
    </div>
  );
}
`;

describe("E2E Fixture: CriticalJourneyCard", () => {
  describe("parser", () => {
    it("extracts all four props with correct types including enum values", () => {
      const results = parseComponentFile("CriticalJourneyCard.tsx", CRITICAL_JOURNEY_CARD_SOURCE);
      expect(results).toHaveLength(1);
      const component = results[0];

      expect(component.componentId).toBe("CriticalJourneyCard");

      expect(component.propSchema.journeyName).toEqual({ type: "string", required: true });
      expect(component.propSchema.status).toEqual({
        type: "enum",
        values: ["healthy", "degraded", "failing"],
        required: true,
      });
      expect(component.propSchema.metric).toEqual({ type: "number", required: true });
      expect(component.propSchema.trend).toEqual({
        type: "enum",
        values: ["up", "down", "flat"],
        required: true,
      });
    });

    it("detects status and trend as variant drivers but not journeyName or metric", () => {
      const results = parseComponentFile("CriticalJourneyCard.tsx", CRITICAL_JOURNEY_CARD_SOURCE);
      const component = results[0];

      expect(component.variantDrivers).toEqual(expect.arrayContaining(["status", "trend"]));
      expect(component.variantDrivers).not.toContain("journeyName");
      expect(component.variantDrivers).not.toContain("metric");
    });

    it("marks all props as required with no optional props", () => {
      const results = parseComponentFile("CriticalJourneyCard.tsx", CRITICAL_JOURNEY_CARD_SOURCE);
      const component = results[0];

      expect(component.requiredProps).toEqual(
        expect.arrayContaining(["journeyName", "status", "metric", "trend"]),
      );
      expect(component.optionalProps).toEqual([]);
    });
  });

  describe("rich-extract", () => {
    it("scenario: healthy — evaluates ternary chain to green status and arrow-up trend", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CRITICAL_JOURNEY_CARD_SOURCE,
        componentId: "CriticalJourneyCard",
        componentFileName: "CriticalJourneyCard.tsx",
        scenarioName: "healthy",
        props: {
          journeyName: "Checkout Flow",
          status: "healthy",
          metric: 99.5,
          trend: "up",
        },
      });
      tempDirs.push(workDir);

      expect(doc.componentId).toBe("CriticalJourneyCard");
      expect(doc.scenarioName).toBe("healthy");
      expect(doc.root.type).toBe("frame");

      // Root div should have border and border-radius from inline styles
      const root = doc.root as UIFrameNode;
      expect(root.strokes).toBeDefined();
      expect(root.radius).toBe(12);
      expect(root.padding).toEqual({ top: 16, right: 16, bottom: 16, left: 16 });

      // Journey name text
      const nameNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Checkout Flow");
      expect(nameNode).toBeDefined();

      // Status text (shows the literal "healthy")
      const statusNode = findNode(doc.root, (n) => n.type === "text" && n.text === "healthy");
      expect(statusNode).toBeDefined();

      // statusColor should evaluate to #22c55e for "healthy"
      // The color is on the parent span via inline style
      const statusSpan = findFrameNodes(doc.root).find(
        (f) => f.name === "span" && f.styleHints?.css?.color === "#22c55e",
      );
      expect(statusSpan).toBeDefined();

      // Metric value
      const metricNode = findNode(doc.root, (n) => n.type === "text" && n.text === "99.5");
      expect(metricNode).toBeDefined();

      // Trend icon resolves to "arrow-up" via ternary
      const trendNode = findNode(doc.root, (n) => n.type === "text" && n.text === "arrow-up");
      expect(trendNode).toBeDefined();
    });

    it("scenario: degraded — evaluates ternary chain to amber status and arrow-down trend", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CRITICAL_JOURNEY_CARD_SOURCE,
        componentId: "CriticalJourneyCard",
        componentFileName: "CriticalJourneyCard.tsx",
        scenarioName: "degraded",
        props: {
          journeyName: "Search Results",
          status: "degraded",
          metric: 85.2,
          trend: "down",
        },
      });
      tempDirs.push(workDir);

      // Status text
      const statusNode = findNode(doc.root, (n) => n.type === "text" && n.text === "degraded");
      expect(statusNode).toBeDefined();

      // statusColor evaluates to #f59e0b for "degraded"
      const statusSpan = findFrameNodes(doc.root).find(
        (f) => f.name === "span" && f.styleHints?.css?.color === "#f59e0b",
      );
      expect(statusSpan).toBeDefined();

      // Metric
      const metricNode = findNode(doc.root, (n) => n.type === "text" && n.text === "85.2");
      expect(metricNode).toBeDefined();

      // Trend resolves to "arrow-down"
      const trendNode = findNode(doc.root, (n) => n.type === "text" && n.text === "arrow-down");
      expect(trendNode).toBeDefined();
    });

    it("scenario: failing — evaluates ternary chain to red status color", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: CRITICAL_JOURNEY_CARD_SOURCE,
        componentId: "CriticalJourneyCard",
        componentFileName: "CriticalJourneyCard.tsx",
        scenarioName: "failing",
        props: {
          journeyName: "Payment Processing",
          status: "failing",
          metric: 42.0,
          trend: "down",
        },
      });
      tempDirs.push(workDir);

      // Status text
      const statusNode = findNode(doc.root, (n) => n.type === "text" && n.text === "failing");
      expect(statusNode).toBeDefined();

      // statusColor falls through to #ef4444 for "failing"
      const statusSpan = findFrameNodes(doc.root).find(
        (f) => f.name === "span" && f.styleHints?.css?.color === "#ef4444",
      );
      expect(statusSpan).toBeDefined();

      // Metric (42.0 becomes "42" since JS drops trailing zero)
      const metricNode = findNode(doc.root, (n) => n.type === "text" && n.text === "42");
      expect(metricNode).toBeDefined();

      // Journey name
      const nameNode = findNode(doc.root, (n) => n.type === "text" && n.text === "Payment Processing");
      expect(nameNode).toBeDefined();

      // Trend resolves to "arrow-down"
      const trendNode = findNode(doc.root, (n) => n.type === "text" && n.text === "arrow-down");
      expect(trendNode).toBeDefined();
    });
  });
});

/* ══════════════════════════════════════════════════════════════════════════════
 * Fixture 3: DelayedInsightsDrawer
 *
 * Props: isOpen (boolean),
 *        insights (Array<{id: string, title: string, severity: 'low'|'medium'|'high'}>),
 *        onClose (() => void)
 * JSX: conditional render based on isOpen (ternary), maps over insights,
 *      severity-based styling, empty state handling
 * ══════════════════════════════════════════════════════════════════════════════ */

const DELAYED_INSIGHTS_DRAWER_SOURCE = `
interface Insight {
  id: string;
  title: string;
  severity: 'low' | 'medium' | 'high';
}

interface DelayedInsightsDrawerProps {
  isOpen: boolean;
  insights: Insight[];
  onClose: () => void;
}

export function DelayedInsightsDrawer({ isOpen, insights, onClose }: DelayedInsightsDrawerProps) {
  return (
    <div>
      {isOpen ? (
        <aside style={{ width: 360, backgroundColor: "#ffffff", padding: 24 }} className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>Delayed Insights</h2>
            <Button>Close</Button>
          </div>
          {insights.length === 0 ? (
            <div className="flex flex-col items-center" style={{ padding: 32 }}>
              <span style={{ fontSize: 14, color: "#94a3b8" }}>No insights available</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <span style={{ fontSize: 14, color: "#64748b" }}>Showing insights</span>
            </div>
          )}
        </aside>
      ) : (
        <div style={{ width: 0, height: 0 }} />
      )}
    </div>
  );
}
`;

describe("E2E Fixture: DelayedInsightsDrawer", () => {
  describe("parser", () => {
    it("extracts the correct propSchema with boolean, array, and function types", () => {
      const results = parseComponentFile("DelayedInsightsDrawer.tsx", DELAYED_INSIGHTS_DRAWER_SOURCE);
      expect(results).toHaveLength(1);
      const component = results[0];

      expect(component.componentId).toBe("DelayedInsightsDrawer");
      expect(component.propsTypeName).toBe("DelayedInsightsDrawerProps");

      expect(component.propSchema.isOpen).toEqual({ type: "boolean", required: true });
      // Insight[] uses ArrayType syntax, so it should be parsed as "array"
      expect(component.propSchema.insights).toEqual({ type: "array", required: true });
      // Function types are not one of the recognized kinds, so this resolves to "unknown"
      expect(component.propSchema.onClose).toBeDefined();
      expect(component.propSchema.onClose.required).toBe(true);
    });

    it("detects isOpen as a variant driver", () => {
      const results = parseComponentFile("DelayedInsightsDrawer.tsx", DELAYED_INSIGHTS_DRAWER_SOURCE);
      const component = results[0];

      expect(component.variantDrivers).toContain("isOpen");
      expect(component.variantDrivers).not.toContain("insights");
      expect(component.variantDrivers).not.toContain("onClose");
    });

    it("marks all props as required", () => {
      const results = parseComponentFile("DelayedInsightsDrawer.tsx", DELAYED_INSIGHTS_DRAWER_SOURCE);
      const component = results[0];

      expect(component.requiredProps).toEqual(
        expect.arrayContaining(["isOpen", "insights", "onClose"]),
      );
      expect(component.optionalProps).toEqual([]);
    });
  });

  describe("rich-extract", () => {
    it("scenario: open-with-insights — renders drawer with insight content, no empty state", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DELAYED_INSIGHTS_DRAWER_SOURCE,
        componentId: "DelayedInsightsDrawer",
        componentFileName: "DelayedInsightsDrawer.tsx",
        scenarioName: "open-with-insights",
        props: {
          isOpen: true,
          insights: [
            { id: "1", title: "Latency spike detected", severity: "high" },
            { id: "2", title: "Cache hit rate declining", severity: "medium" },
          ],
        },
      });
      tempDirs.push(workDir);

      expect(doc.componentId).toBe("DelayedInsightsDrawer");
      expect(doc.scenarioName).toBe("open-with-insights");
      expect(doc.root.type).toBe("frame");

      // isOpen=true so the aside branch is rendered
      const asideNode = findNode(doc.root, (n) => n.name === "aside");
      expect(asideNode).toBeDefined();
      expect(asideNode.type).toBe("frame");
      // aside should have vertical layout from flex flex-col
      expect(asideNode.layout).toBe("vertical");
      // aside should have width 360 from inline style
      expect(asideNode.width).toBe(360);
      // aside should have white background
      expect(asideNode.fills).toContainEqual({ type: "solid", color: "#ffffff" });

      // Drawer header text
      const headerText = findNode(doc.root, (n) => n.type === "text" && n.text === "Delayed Insights");
      expect(headerText).toBeDefined();

      // Close button exists and is classified as "button" renderKind
      const closeButton = findNode(doc.root, (n) => n.name === "Button");
      expect(closeButton).toBeDefined();
      expect(closeButton.renderKind).toBe("button");

      // insights.length is 2 (not 0), so the "Showing insights" branch renders
      const showingNode = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "Showing insights",
      );
      expect(showingNode).toBeDefined();

      // The empty state should NOT render
      const emptyNode = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "No insights available",
      );
      expect(emptyNode).toBeUndefined();

      // The collapsed placeholder (width:0, height:0) should NOT be present
      const collapsedDiv = findFrameNodes(doc.root).find(
        (f) => f.width === 0 && f.height === 0,
      );
      expect(collapsedDiv).toBeUndefined();
    });

    it("scenario: closed — renders collapsed placeholder, no drawer content", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DELAYED_INSIGHTS_DRAWER_SOURCE,
        componentId: "DelayedInsightsDrawer",
        componentFileName: "DelayedInsightsDrawer.tsx",
        scenarioName: "closed",
        props: {
          isOpen: false,
          insights: [],
        },
      });
      tempDirs.push(workDir);

      expect(doc.scenarioName).toBe("closed");
      expect(doc.root.type).toBe("frame");

      // isOpen=false so the aside should NOT be rendered
      const asideNode = findNode(doc.root, (n) => n.name === "aside");
      expect(asideNode).toBeUndefined();

      // Drawer header text should NOT appear
      const headerText = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "Delayed Insights",
      );
      expect(headerText).toBeUndefined();

      // The false branch renders <div style={{ width: 0, height: 0 }} />
      // which becomes a child of the root div
      expect((doc.root as any).children.length).toBeGreaterThanOrEqual(1);
    });

    it("scenario: empty — renders drawer with empty state message", async () => {
      const { doc, workDir } = await extractWithFixture({
        componentSource: DELAYED_INSIGHTS_DRAWER_SOURCE,
        componentId: "DelayedInsightsDrawer",
        componentFileName: "DelayedInsightsDrawer.tsx",
        scenarioName: "empty",
        props: {
          isOpen: true,
          insights: [],
        },
      });
      tempDirs.push(workDir);

      expect(doc.scenarioName).toBe("empty");

      // isOpen=true, so aside should be rendered
      const asideNode = findNode(doc.root, (n) => n.name === "aside");
      expect(asideNode).toBeDefined();

      // Drawer header should be present
      const headerText = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "Delayed Insights",
      );
      expect(headerText).toBeDefined();

      // insights.length === 0 is true, so the empty state should render
      const emptyNode = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "No insights available",
      );
      expect(emptyNode).toBeDefined();

      // The "Showing insights" branch should NOT render
      const showingNode = findNode(doc.root, (n) =>
        n.type === "text" && n.text === "Showing insights",
      );
      expect(showingNode).toBeUndefined();
    });
  });
});
