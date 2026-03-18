import type {
  UISchemaDocument,
  UISchemaNode,
  UIFrameNode,
  UITextNode,
  UIImageNode,
  UIFill,
  UIStroke,
  UIPadding,
  DesignSchemaDocument,
  DesignNode,
  DesignNodeRole,
  DesignConfidence,
} from "./types.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Generic HTML element names that carry no semantic signal on their own */
const GENERIC_HTML_ELEMENTS = new Set([
  "div", "span", "section", "article", "main", "aside", "header", "footer",
  "nav", "form", "fieldset", "figure", "figcaption", "ul", "ol", "li",
]);

/** Semantic HTML elements that should NOT be collapsed even when wrapping a single child */
const SEMANTIC_HTML_ELEMENTS = new Set([
  "nav", "header", "footer", "aside", "main", "form", "table",
]);

/** RenderKind values that indicate a meaningful component (not a bare frame) */
const MEANINGFUL_RENDER_KINDS = new Set([
  "card", "button", "input", "menu", "menu-item", "chart", "icon", "component", "image",
]);

const RENDER_KIND_SEMANTIC_LABELS: Record<string, string> = {
  card: "Card",
  button: "Button",
  input: "Input",
  menu: "Menu",
  "menu-item": "Menu Item",
  chart: "Chart",
  icon: "Icon",
  component: "Component",
  image: "Image",
};

/** Control element names */
const CONTROL_ELEMENTS = new Set(["input", "select", "textarea", "button"]);

/** Decoration element names */
const DECORATION_ELEMENTS = new Set(["hr", "svg"]);

/** Control renderKinds */
const CONTROL_RENDER_KINDS = new Set(["button", "input", "menu", "menu-item"]);

/** Heading tag regex */
const HEADING_RE = /^h([1-6])$/;

/** CSS properties considered trivial for collapsing purposes */
const TRIVIAL_CSS_PROPERTIES = new Set([
  "color", "cursor", "user-select", "pointer-events", "-webkit-user-select",
]);

// ---------------------------------------------------------------------------
// Stats tracker
// ---------------------------------------------------------------------------

interface NormStats {
  nodesCollapsed: number;
  nodesRenamed: number;
  nodesClassified: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hasFills(fills?: UIFill[]): boolean {
  return !!fills && fills.length > 0;
}

function hasStrokes(strokes?: UIStroke[]): boolean {
  return !!strokes && strokes.length > 0;
}

function hasPadding(padding?: UIPadding): boolean {
  if (!padding) return false;
  return [padding.top, padding.right, padding.bottom, padding.left].some(
    (v) => v !== 0 && v !== "0" && v !== "0px",
  );
}

function isPascalCase(name: string): boolean {
  return /^[A-Z][a-zA-Z0-9]+$/.test(name);
}

function splitPascalCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

function nodeNameLower(node: UISchemaNode): string {
  return (node.name ?? "").toLowerCase();
}

function toNum(v: number | string | undefined): number {
  if (v === undefined) return 0;
  if (typeof v === "number") return v;
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function isSmallDimension(w: number | string | undefined, h: number | string | undefined, max: number): boolean {
  const width = toNum(w);
  const height = toNum(h);
  return width > 0 && width <= max && height > 0 && height <= max;
}

/** Check if node has visual styling that matters for layout */
function hasVisualStyling(frame: UIFrameNode): boolean {
  return !!(
    hasFills(frame.fills) ||
    hasStrokes(frame.strokes) ||
    (frame.radius !== undefined && frame.radius !== 0) ||
    hasPadding(frame.padding)
  );
}

/** Check if node defines meaningful layout context */
function hasLayoutContext(frame: UIFrameNode): boolean {
  return !!(
    frame.layout ||
    frame.gap !== undefined ||
    hasPadding(frame.padding) ||
    frame.alignItems ||
    frame.justifyContent
  );
}

// ---------------------------------------------------------------------------
// Collapsing meaningless wrappers
// ---------------------------------------------------------------------------

function shouldCollapse(node: UISchemaNode): boolean {
  if (node.type !== "frame") return false;
  const frame = node as UIFrameNode;

  // Must have exactly 1 child
  if (frame.children.length !== 1) return false;

  // Must not have visual styling
  if (hasFills(frame.fills)) return false;
  if (hasStrokes(frame.strokes)) return false;
  if (frame.radius !== undefined && frame.radius !== 0) return false;
  if (hasPadding(frame.padding)) return false;

  // Must not have a meaningful renderKind
  if (frame.renderKind && MEANINGFUL_RENDER_KINDS.has(frame.renderKind)) return false;

  // Must not have meaningful styleHints (e.g. placeholderKind)
  if (frame.styleHints) {
    const hints = frame.styleHints;
    const cssKeys = Object.keys(hints.css ?? {});
    const nonCssKeys = Object.keys(hints).filter((k) => k !== "css" && k !== "componentName");
    const componentName = hints.componentName ?? "";
    const isTrivialComponentName = !componentName || GENERIC_HTML_ELEMENTS.has(componentName.toLowerCase());
    // Collapse if only trivial css + generic componentName
    const hasMeaningfulCss = cssKeys.some((k) => !TRIVIAL_CSS_PROPERTIES.has(k));
    if (nonCssKeys.length > 0 || !isTrivialComponentName || hasMeaningfulCss) return false;
  }

  // Must not be a PascalCase component name
  const name = frame.name ?? "";
  if (isPascalCase(name)) return false;

  // Must not be a semantic HTML element (nav, header, footer, etc.)
  if (name && SEMANTIC_HTML_ELEMENTS.has(name.toLowerCase())) return false;

  // Must be a generic HTML element (or unnamed)
  if (name && !GENERIC_HTML_ELEMENTS.has(name.toLowerCase())) return false;

  return true;
}

/**
 * Aggressively collapse chains of 3+ nested single-child wrappers with no
 * visual styling down to the deepest meaningful node.
 */
function collapseChain(node: UISchemaNode, stats: NormStats): UISchemaNode {
  let current = node;
  while (shouldCollapse(current)) {
    current = (current as UIFrameNode).children[0];
    stats.nodesCollapsed++;
  }

  // Also check for deeper chains: if we have a wrapper that defines layout
  // context but its only child is also a single-child wrapper chain, and the
  // wrapper adds no visual styling, consider collapsing if the chain is 3+ deep.
  if (
    current.type === "frame" &&
    (current as UIFrameNode).children.length === 1
  ) {
    const frame = current as UIFrameNode;
    const child = frame.children[0];

    // If this frame only adds layout context (no visual styling, generic name)
    // and the child is also a single-child frame, measure chain depth
    if (
      !hasVisualStyling(frame) &&
      !isPascalCase(frame.name ?? "") &&
      !(frame.name && SEMANTIC_HTML_ELEMENTS.has(frame.name.toLowerCase())) &&
      !(frame.renderKind && MEANINGFUL_RENDER_KINDS.has(frame.renderKind)) &&
      child.type === "frame" &&
      (child as UIFrameNode).children.length === 1
    ) {
      // Count chain depth
      let depth = 1;
      let probe: UISchemaNode = child;
      while (
        probe.type === "frame" &&
        (probe as UIFrameNode).children.length === 1 &&
        !hasVisualStyling(probe as UIFrameNode) &&
        !isPascalCase(probe.name ?? "") &&
        !(probe.name && SEMANTIC_HTML_ELEMENTS.has(probe.name.toLowerCase())) &&
        !(probe.renderKind && MEANINGFUL_RENDER_KINDS.has(probe.renderKind ?? ""))
      ) {
        depth++;
        probe = (probe as UIFrameNode).children[0];
      }

      // If chain is 3+ deep (including current), collapse to deepest meaningful
      if (depth >= 2) {
        // Collapse: skip to the deepest meaningful node
        // But preserve if current frame defines layout context change
        if (!hasLayoutContext(frame) || depth >= 3) {
          stats.nodesCollapsed++;
          current = child;
          // Continue collapsing
          return collapseChain(current, stats);
        }
      }
    }
  }

  return current;
}

// ---------------------------------------------------------------------------
// Semantic renaming
// ---------------------------------------------------------------------------

function hasH1Sibling(siblings: UISchemaNode[]): boolean {
  return siblings.some(
    (s) => s.type === "text" && nodeNameLower(s) === "h1",
  );
}

function semanticNameForNode(
  node: UISchemaNode,
  siblings: UISchemaNode[],
  children: DesignNode[],
): string {
  const name = node.name ?? "";
  const nameLower = name.toLowerCase();

  if (node.renderKind) {
    const override = node.renderKind in RENDER_KIND_SEMANTIC_LABELS
      ? RENDER_KIND_SEMANTIC_LABELS[node.renderKind]
      : undefined;
    if (override) return override;
  }

  // 1. HTML element -> semantic name mapping
  const headingMatch = HEADING_RE.exec(nameLower);
  if (headingMatch) {
    const level = parseInt(headingMatch[1], 10);
    if (level === 1) return "Title";
    // h2-h6: "Subtitle" when h1 exists among siblings, else "Title"
    return hasH1Sibling(siblings) ? "Subtitle" : "Title";
  }

  if (nameLower === "p") return "Body Text";
  if (nameLower === "nav") return "Navigation";
  if (nameLower === "header") return "Header";
  if (nameLower === "footer") return "Footer";
  if (nameLower === "aside") return "Sidebar";
  if (nameLower === "main") return "Main Content";
  if (nameLower === "form") return "Form";
  if (nameLower === "a") return "Link";
  if (nameLower === "table") return "Data Table";
  if (nameLower === "ul" || nameLower === "ol") return "List";
  if (nameLower === "li") return "List Item";
  if (nameLower === "hr") return "Divider";

  if (nameLower === "img") {
    if (node.type === "image" && (node as UIImageNode).alt) {
      return (node as UIImageNode).alt!;
    }
    return "Image";
  }

  if (nameLower === "input") {
    const hint = node.styleHints?.componentName;
    if (hint) return `${splitPascalCase(hint)} Input`;
    if (node.source?.elementHint) return `${node.source.elementHint} Input`;
    return "Text Input";
  }

  if (nameLower === "button") {
    if (node.type === "text") return (node as UITextNode).text || "Button";
    // Check if there's a text child
    if (node.type === "frame") {
      const textChild = (node as UIFrameNode).children.find((c) => c.type === "text");
      if (textChild) return (textChild as UITextNode).text || "Button";
    }
    return "Button";
  }

  if (nameLower === "select") {
    const hint = node.source?.elementHint;
    return hint ? `${hint} Selector` : "Dropdown";
  }

  // 2. Component name (PascalCase) -> spaced design label
  if (isPascalCase(name)) {
    return splitPascalCase(name);
  }

  // Also check styleHints.componentName
  if (node.styleHints?.componentName && isPascalCase(node.styleHints.componentName)) {
    return splitPascalCase(node.styleHints.componentName);
  }

  // 3. Structural pattern detection (before generic layout inference)
  if (node.type === "frame") {
    const frame = node as UIFrameNode;

    // Structural pattern detection (card, dialog, badge, etc.)
    const patternLabel = detectStructuralPattern(node, children, frame);
    if (patternLabel) return patternLabel;

    // Context-aware renaming based on children (before repeated structure,
    // because context-aware checks like "Tab Bar" are more specific)
    const contextLabel = contextAwareName(children, frame);
    if (contextLabel) return contextLabel;

    // Repeated structure detection for naming
    const repeatedLabel = detectRepeatedStructureLabel(children);
    if (repeatedLabel) return repeatedLabel;

    if (frame.layout === "horizontal" && frame.children.length > 1) {
      return "Row";
    }
    if (frame.layout === "vertical" && frame.children.length > 1) {
      return "Group";
    }
    if (frame.gap !== undefined) {
      return "Group";
    }
  }

  // Divider/Separator detection for rect nodes
  if (node.type === "rect") {
    const w = toNum(node.width);
    const h = toNum(node.height);
    // Thin horizontal or vertical line
    if ((h > 0 && h <= 2 && w > h * 5) || (w > 0 && w <= 2 && h > w * 5)) {
      return "Divider";
    }
  }

  // 4. Fallback: use rawName or generic
  if (name && !GENERIC_HTML_ELEMENTS.has(nameLower)) return name;

  // Type-based fallback
  switch (node.type) {
    case "text": {
      const text = (node as UITextNode).text ?? "";
      // Emoji-only or icon-like single characters
      if (/^[\p{Emoji}\u2600-\u27BF\uFE00-\uFE0F]{1,3}$/u.test(text.trim())) return "Icon";
      // Dropdown indicators
      if (/^[▼▾▸▹▿⌄˅⏷∨↓⋮⋯▽⬇]$/.test(text.trim())) return "Dropdown Indicator";
      // Separator characters
      if (/^\s*[-–—|\/·•]\s*$/.test(text)) return "Separator";
      return "Text";
    }
    case "image":
      return "Image";
    case "rect":
      return "Rectangle";
    case "frame":
      return "Container";
  }
}

// ---------------------------------------------------------------------------
// Structural pattern detection
// ---------------------------------------------------------------------------

function detectStructuralPattern(
  node: UISchemaNode,
  children: DesignNode[],
  frame: UIFrameNode,
): string | null {
  if (!children || children.length === 0) return null;

  const names = children.map((c) => c.semanticName.toLowerCase());
  const roles = children.map((c) => c.role);
  const hasTitle = children.some(
    (c) => c.semanticName === "Title" || c.semanticName === "Subtitle",
  );
  const hasBodyText = names.some((n) => n.includes("body text") || n === "text");
  const hasImage = roles.some((r) => r === "image");
  const hasActionBar = names.some((n) => n.includes("action") || n.includes("button"));
  const hasControl = roles.some((r) => r === "control");

  // ----- Modal/Dialog -----
  // Frame with title + content + action bar, often overlay-like
  // Check before Card since Dialogs are a superset of Card-like patterns
  if (
    hasTitle && hasActionBar &&
    children.length >= 2 && children.length <= 8 &&
    (hasFills(frame.fills) || hasStrokes(frame.strokes)) &&
    (frame.radius !== undefined && frame.radius !== 0)
  ) {
    // Dialogs tend to have more padding and be larger
    const w = toNum(frame.width);
    const h = toNum(frame.height);
    if ((w >= 300 || h >= 200) || hasPadding(frame.padding)) {
      return "Dialog";
    }
  }

  // ----- Card pattern -----
  // Frame with title + body text + optional image + optional action bar
  if (
    hasTitle && hasBodyText &&
    children.length >= 2 && children.length <= 6 &&
    (hasFills(frame.fills) || hasStrokes(frame.strokes) || (frame.radius !== undefined && frame.radius !== 0))
  ) {
    return "Card";
  }

  // ----- Breadcrumb -----
  // Horizontal frame with text items potentially separated by "/" or ">"
  if (frame.layout === "horizontal" && children.length >= 3) {
    const textChildren = children.filter((c) => c.type === "text");
    if (textChildren.length >= 2) {
      const separators = textChildren.filter((c) =>
        c.text !== undefined && /^\s*[\/>\»›]\s*$/.test(c.text),
      );
      if (separators.length >= 1 && separators.length >= textChildren.length / 3) {
        return "Breadcrumb";
      }
    }
  }

  // ----- Badge/Chip/Tag -----
  // Small frame with short text, background fill, border-radius
  if (
    children.length === 1 &&
    children[0].type === "text" &&
    children[0].text !== undefined &&
    children[0].text.length <= 20 &&
    hasFills(frame.fills) &&
    frame.radius !== undefined && toNum(frame.radius) > 0 &&
    isSmallDimension(frame.width, frame.height, 200)
  ) {
    return "Badge";
  }

  // ----- Avatar -----
  // Small image or frame with initials text, circular (border-radius >= 50% or large radius)
  const radius = toNum(frame.radius);
  const fw = toNum(frame.width);
  const fh = toNum(frame.height);
  if (
    isSmallDimension(frame.width, frame.height, 80) &&
    radius > 0 &&
    fw > 0 && fh > 0
  ) {
    // Circular: radius >= half the smaller dimension
    const minDim = Math.min(fw, fh);
    if (radius >= minDim / 2) {
      // Has image child or single short text (initials)
      if (hasImage) return "Avatar";
      if (
        children.length === 1 &&
        children[0].type === "text" &&
        children[0].text !== undefined &&
        children[0].text.length <= 3
      ) {
        return "Avatar";
      }
    }
  }

  // ----- Tooltip -----
  // Small positioned frame with text, often has background
  if (
    children.length >= 1 && children.length <= 3 &&
    children.some((c) => c.type === "text") &&
    hasFills(frame.fills) &&
    isSmallDimension(frame.width, frame.height, 300) &&
    (frame.x !== undefined || frame.y !== undefined) &&
    frame.layout !== "vertical" && frame.layout !== "horizontal"
  ) {
    // Positioned absolutely with background = likely tooltip
    if (frame.radius !== undefined && toNum(frame.radius) > 0) {
      return "Tooltip";
    }
  }

  // ----- Progress Bar -----
  // Frame with inner frame showing percentage width
  if (
    children.length === 1 &&
    children[0].type === "frame" &&
    hasFills(frame.fills) &&
    frame.width !== undefined
  ) {
    const innerChild = children[0];
    if (innerChild.fills && innerChild.fills.length > 0 && innerChild.width !== undefined) {
      const outerW = toNum(frame.width);
      const innerW = toNum(innerChild.width);
      if (outerW > 0 && innerW > 0 && innerW < outerW) {
        const outerH = toNum(frame.height);
        // Typically progress bars are thin
        if (outerH > 0 && outerH <= 24) {
          return "Progress Bar";
        }
      }
    }
  }

  // ----- Skeleton/Loading -----
  // Frame with placeholderKind or animated children
  if (node.styleHints?.placeholderKind === "skeleton") {
    return "Skeleton";
  }
  if (
    children.length >= 2 &&
    children.every((c) => c.confidence === "placeholder" || c.role === "placeholder")
  ) {
    return "Skeleton";
  }

  // ----- Stat/Metric -----
  // Frame with large number text + small label text
  if (children.length === 2 || children.length === 3) {
    const textKids = children.filter((c) => c.type === "text" && c.text !== undefined);
    if (textKids.length >= 2) {
      const numericChild = textKids.find((c) => /^\s*[\d,$%.]+\s*$/.test(c.text!));
      const labelChild = textKids.find((c) => c !== numericChild && !/^\s*[\d,$%.]+\s*$/.test(c.text!));
      if (numericChild && labelChild) {
        const numSize = toNum(numericChild.fontSize);
        const labelSize = toNum(labelChild.fontSize);
        // Large number + small label, or just number + label pattern
        if ((numSize > 0 && labelSize > 0 && numSize > labelSize) ||
            (numSize === 0 && labelSize === 0)) {
          // Check for stat-like content: number is numeric
          if (/^\s*[\d,$%.]+\s*$/.test(numericChild.text!)) {
            return "Stat";
          }
        }
      }
    }
  }

  // ----- Accordion/Expandable -----
  // Frame with header row (title + chevron) + collapsible content
  if (children.length === 2 && hasTitle) {
    const headerChild = children.find(
      (c) => c.semanticName === "Title" || c.semanticName === "Subtitle" ||
             c.semanticName === "Row" || c.semanticName === "Header Row",
    );
    if (headerChild) {
      // Check if header row contains a chevron/arrow indicator
      const otherChild = children.find((c) => c !== headerChild);
      if (otherChild) {
        // Look for chevron text in header children
        const hasChevron = headerChild.children?.some(
          (c) => c.type === "text" && c.text !== undefined &&
                 /^[▼▾▸▹▿⌄˅⏷∨↓⋮⋯▽⬇›»<>^v]$/.test(c.text.trim()),
        );
        if (hasChevron) return "Accordion";
      }
    }
  }

  // ----- Toggle/Switch -----
  // Small frame with sliding indicator
  if (
    children.length >= 1 && children.length <= 2 &&
    isSmallDimension(frame.width, frame.height, 80) &&
    frame.radius !== undefined && toNum(frame.radius) > 0 &&
    hasFills(frame.fills)
  ) {
    const circleChild = children.find(
      (c) => c.type === "frame" && c.radius !== undefined && toNum(c.radius) > 0,
    );
    if (circleChild) return "Toggle";
  }

  // ----- Search Bar -----
  // Input with search icon
  if (hasControl) {
    const hasSearchIcon = children.some(
      (c) => c.role === "decoration" &&
             (c.semanticName.toLowerCase().includes("search") ||
              c.semanticName === "Icon"),
    );
    const hasInput = children.some(
      (c) => c.role === "control" &&
             (c.semanticName.toLowerCase().includes("input") ||
              c.semanticName.toLowerCase().includes("search")),
    );
    if (hasSearchIcon && hasInput) return "Search Bar";
  }

  // ----- Nav Item -----
  // Link or button within a nav element
  // (detected at child level via parent context — handled in contextAwareName)

  return null;
}

// ---------------------------------------------------------------------------
// Context-aware naming
// ---------------------------------------------------------------------------

function contextAwareName(children: DesignNode[], _frame: UIFrameNode): string | null {
  if (!children || children.length === 0) return null;

  const names = children.map((child) => child.semanticName.toLowerCase());
  const roles = children.map((child) => child.role);
  const hasControl = roles.some((role) => role === "control");
  const hasTitle = children.some(
    (c) => c.semanticName === "Title" || c.semanticName === "Subtitle",
  );
  const hasBodyText = names.some((name) => name.includes("body text") || name === "text");
  const hasIllustration = roles.some((role) => role === "image" || role === "decoration");
  const hasActionBar = names.some((name) => name.includes("action") || name.includes("button"));
  const hasTabs = names.some((name) => name.includes("tab"));
  const hasDate = names.some((name) => name.includes("date") || name.includes("calendar") || name.includes("range"));
  const hasAlert = names.some((name) => name.includes("alert") || name.includes("error") || name.includes("warning"));
  const hasDrawer = names.some((name) => name.includes("drawer") || name.includes("close"));
  const hasFilter = names.some((name) => name.includes("filter") || name.includes("selector") || name.includes("search"));

  if (hasTitle && children.length <= 3) return "Title Group";
  if (hasTitle && hasActionBar) return "Header Row";
  if (hasTabs && hasControl) return "Tab Bar";
  if (hasDate && hasControl) return "Date Range Picker";
  if (hasFilter && hasControl) return "Filter Row";
  if (hasAlert && (hasTitle || hasBodyText)) return "Alert Banner";
  if (hasDrawer && (hasTitle || hasBodyText)) return "Drawer Section";
  if (hasIllustration && hasTitle && hasBodyText) return "Empty State";

  // All children are controls -> "Tab Bar", "Action Bar", or "Filter Controls"
  const allControls = children.every((c) => c.role === "control");
  if (allControls && children.length >= 2) {
    const hasInput = children.some(
      (c) => c.semanticName.toLowerCase().includes("input") ||
             c.semanticName.toLowerCase().includes("search") ||
             c.semanticName.toLowerCase().includes("filter") ||
             c.semanticName.toLowerCase().includes("selector"),
    );
    if (hasInput) return "Filter Controls";
    // 3+ buttons in a horizontal layout → Tab Bar
    if (children.length >= 3 && _frame.layout === "horizontal") return "Tab Bar";
    return "Action Bar";
  }

  return null;
}

// ---------------------------------------------------------------------------
// Repeated structure detection
// ---------------------------------------------------------------------------

function detectRepeatedStructureLabel(children: DesignNode[]): string | null {
  if (!children || children.length < 3) return null;

  // Check if all children have the same role
  const roles = children.map((c) => c.role);
  const allSameRole = roles.every((r) => r === roles[0]);

  // ----- Tab-like structures with mixed types (text + icon pairs) -----
  if (!allSameRole) {
    // Check for repeated structure patterns even with mixed roles

    // Chip/Tag list: small items with backgrounds (content-block or layout-container with fills)
    const allChipLike = children.every((c) =>
      (c.fills && c.fills.length > 0) &&
      c.radius !== undefined && toNum(c.radius) > 0 &&
      (c.children === undefined || (c.children && c.children.length <= 2)),
    );
    if (allChipLike) return "Tag List";

    // Navigation item list: mix of links and text in horizontal layout
    const allNavLike = children.every((c) =>
      c.role === "control" || c.role === "text" ||
      c.semanticName.toLowerCase().includes("link") ||
      c.semanticName.toLowerCase().includes("nav"),
    );
    if (allNavLike && children.length >= 3) return "Nav List";

    // Stat/Metric grid: repeated number+label pairs
    const allStatLike = children.every((c) => c.semanticName === "Stat");
    if (allStatLike) return "Stat Grid";

    // Form field groups: repeated label+input pairs
    const allFieldLike = children.every((c) =>
      c.semanticName.toLowerCase().includes("field") ||
      (c.children && c.children.length === 2 &&
       c.children.some((gc) => gc.role === "text") &&
       c.children.some((gc) => gc.role === "control")),
    );
    if (allFieldLike && children.length >= 2) return "Form Fields";

    // Tab-like: all children are layout-container or control with similar child structure
    const allTabLike = children.every((c) => {
      if (c.role !== "control" && c.role !== "layout-container") return false;
      // Has text child (possibly with icon)
      if (!c.children) return c.type === "text" || c.role === "control";
      return c.children.some((gc) => gc.type === "text");
    });
    if (allTabLike && children.length >= 2) return "Tab List";

    return null;
  }

  switch (roles[0]) {
    case "text":
      return "Text List";
    case "content-block":
      return "Card Grid";
    case "layout-container":
    case "control":
      if (children.every((child) => child.semanticName.toLowerCase().includes("tab"))) {
        return "Tab List";
      }
      if (children.every((child) => child.semanticName.toLowerCase().includes("filter"))) {
        return "Filter List";
      }
      if (children.every((child) => child.semanticName === "Stat")) {
        return "Stat Grid";
      }
      if (children.every((child) => child.semanticName.toLowerCase().includes("field"))) {
        return "Form Fields";
      }
      // Structural form field detection: children with text + control pairs
      if (children.every((child) =>
        child.children && child.children.length === 2 &&
        child.children.some((gc) => gc.role === "text") &&
        child.children.some((gc) => gc.role === "control"),
      )) {
        return "Form Fields";
      }
      if (children.every((child) =>
        child.semanticName.toLowerCase().includes("nav") ||
        child.semanticName === "Nav Item" ||
        child.semanticName === "Link",
      )) {
        return "Nav List";
      }
      if (children.every((child) => child.semanticName === "Badge")) {
        return "Tag List";
      }
      // Chip/Tag list: small items with backgrounds and radius (check before Tab List)
      if (children.every((child) =>
        child.fills && child.fills.length > 0 &&
        child.radius !== undefined && toNum(child.radius) > 0 &&
        (child.children === undefined || (child.children && child.children.length <= 2)),
      )) {
        return "Tag List";
      }
      // Tab-like: all children are containers with text children (e.g. text + icon pairs)
      // but not chip/tag-like (no fills)
      if (children.every((child) =>
        child.children && child.children.length >= 1 && child.children.length <= 3 &&
        child.children.some((gc) => gc.type === "text") &&
        !(child.fills && child.fills.length > 0),
      )) {
        return "Tab List";
      }
      return "Item List";
    default:
      return "Item List";
  }
}

// ---------------------------------------------------------------------------
// Role classification
// ---------------------------------------------------------------------------

function classifyRole(node: UISchemaNode, designChildren?: DesignNode[]): DesignNodeRole {
  const nameLower = nodeNameLower(node);

  // Text type -> "text"
  if (node.type === "text") return "text";

  // Image type -> "image"
  if (node.type === "image") return "image";
  if (node.renderKind === "image") return "image";

  // Control
  if (node.renderKind && CONTROL_RENDER_KINDS.has(node.renderKind)) return "control";
  if (CONTROL_ELEMENTS.has(nameLower)) return "control";

  // Decoration
  if (node.renderKind === "icon") return "decoration";
  if (DECORATION_ELEMENTS.has(nameLower)) return "decoration";

  // Placeholder
  if (node.renderKind === "component" && node.type === "frame" && (node as UIFrameNode).children.length === 0) {
    return "placeholder";
  }
  if (node.styleHints?.placeholderKind) return "placeholder";

  // Content-block: card renderKind, or styled container with >1 child
  if (node.renderKind === "card") return "content-block";
  if (node.type === "frame") {
    const frame = node as UIFrameNode;
    const hasVisual = hasFills(frame.fills) || hasStrokes(frame.strokes) || (frame.radius !== undefined && frame.radius !== 0);
    if (hasVisual && frame.children.length > 1) return "content-block";
  }
  if (node.type === "rect") {
    const hasVisual = hasFills(node.fills) || hasStrokes(node.strokes);
    if (hasVisual) return "decoration";
  }

  // Layout-container: frame with layout, has children, no visual treatment
  if (node.type === "frame") {
    const frame = node as UIFrameNode;
    if (frame.children.length > 0) return "layout-container";
  }

  // Rect fallback
  if (node.type === "rect") return "decoration";

  return "layout-container";
}

// ---------------------------------------------------------------------------
// Confidence assignment
// ---------------------------------------------------------------------------

function assignConfidence(node: UISchemaNode): DesignConfidence {
  // Placeholder patterns
  if (node.styleHints?.placeholderKind) return "placeholder";
  if (node.renderKind === "component" && node.type === "frame" && (node as UIFrameNode).children.length === 0) {
    return "placeholder";
  }

  // Text confidence: placeholder, inferred, or exact
  if (node.type === "text") {
    const text = (node as UITextNode).text ?? "";
    const trimmed = text.trim();

    // Expression-derived text → inferred (check before placeholder patterns)
    if (
      /^\{.*\}$/.test(trimmed) ||
      /^\$\{/.test(trimmed) ||
      text.includes("${")
    ) {
      return "inferred";
    }

    // Placeholder text patterns
    if (
      trimmed === "" ||
      trimmed === "..." ||
      trimmed === "\u2026" ||
      /^lorem ipsum/i.test(trimmed) ||
      /^placeholder/i.test(trimmed)
    ) {
      return "placeholder";
    }

    // Has explicit style values → exact
    const textNode = node as UITextNode;
    if (textNode.fontSize || textNode.fontWeight || textNode.color) return "exact";
  }

  if (node.type === "frame") {
    const frame = node as UIFrameNode;
    if (
      hasFills(frame.fills) ||
      hasStrokes(frame.strokes) ||
      hasPadding(frame.padding) ||
      frame.layout ||
      frame.gap !== undefined
    ) return "exact";
  }
  if (node.type === "rect") {
    if (hasFills(node.fills) || hasStrokes(node.strokes)) return "exact";
  }
  if (node.type === "image") return "exact";

  return "inferred";
}

// ---------------------------------------------------------------------------
// Label+Value pair detection (wrapping, not merging)
// ---------------------------------------------------------------------------

function wrapLabelValuePairs(children: DesignNode[], stats: NormStats): DesignNode[] {
  if (children.length < 2) return children;

  const result: DesignNode[] = [];
  let i = 0;

  while (i < children.length) {
    if (
      i + 1 < children.length &&
      children[i].type === "text" &&
      children[i + 1].type === "text" &&
      children[i].text?.endsWith(":")
    ) {
      const label = children[i];
      const value = children[i + 1];
      const fieldName = label.text!.replace(/:$/, "").trim();

      const wrapper: DesignNode = {
        id: `${label.id}__field`,
        semanticName: `${fieldName} Field`,
        rawName: undefined,
        role: "layout-container",
        confidence: "inferred",
        type: "frame",
        layout: "horizontal",
        children: [label, value],
      };

      result.push(wrapper);
      stats.nodesRenamed++; // The wrapper gets a semantic name
      i += 2;
    } else {
      result.push(children[i]);
      i++;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Main recursive transformation
// ---------------------------------------------------------------------------

function transformNode(
  node: UISchemaNode,
  siblings: UISchemaNode[],
  stats: NormStats,
): DesignNode {
  // Collapse meaningless wrappers first (including aggressive chain collapsing)
  const current = collapseChain(node, stats);

  // Transform children recursively (before naming, so we can use child info)
  let designChildren: DesignNode[] | undefined;
  if (current.type === "frame") {
    const frame = current as UIFrameNode;
    const rawChildren = frame.children.map((child) =>
      transformNode(child, frame.children, stats),
    );
    // Wrap label+value pairs
    designChildren = wrapLabelValuePairs(rawChildren, stats);
  }

  // Classify role
  const role = classifyRole(current, designChildren);
  stats.nodesClassified++;

  // Semantic name
  const rawName = current.name;
  const newName = semanticNameForNode(current, siblings, designChildren ?? []);
  const renamed = rawName !== undefined && rawName !== newName;
  if (renamed) stats.nodesRenamed++;

  // Confidence
  const confidence = assignConfidence(current);

  // Build the DesignNode
  const result: DesignNode = {
    id: current.id,
    semanticName: newName,
    rawName: rawName ?? undefined,
    role,
    confidence,
    type: current.type,
  };

  // Frame properties
  if (current.type === "frame") {
    const frame = current as UIFrameNode;
    if (frame.layout) result.layout = frame.layout;
    if (frame.gap !== undefined) result.gap = frame.gap;
    if (frame.padding && hasPadding(frame.padding)) result.padding = frame.padding;
    if (designChildren && designChildren.length > 0) result.children = designChildren;
    if (frame.width !== undefined) result.width = frame.width;
    if (frame.height !== undefined) result.height = frame.height;
    if (hasFills(frame.fills)) result.fills = frame.fills;
    if (hasStrokes(frame.strokes)) result.strokes = frame.strokes;
    if (frame.radius !== undefined && frame.radius !== 0) result.radius = frame.radius;
  }

  // Text properties
  if (current.type === "text") {
    const text = current as UITextNode;
    result.text = text.text;
    if (text.fontSize !== undefined) result.fontSize = text.fontSize;
    if (text.fontWeight !== undefined) result.fontWeight = text.fontWeight;
    if (text.color) result.color = text.color;
    if (text.textAlign) result.textAlign = text.textAlign;
    if (text.width !== undefined) result.width = text.width;
  }

  // Rect properties
  if (current.type === "rect") {
    if (current.width !== undefined) result.width = current.width;
    if (current.height !== undefined) result.height = current.height;
    if (hasFills(current.fills)) result.fills = current.fills;
    if (hasStrokes(current.strokes)) result.strokes = current.strokes;
    if (current.radius !== undefined && current.radius !== 0) result.radius = current.radius;
  }

  // Image properties
  if (current.type === "image") {
    const img = current as UIImageNode;
    if (img.width !== undefined) result.width = img.width;
    if (img.height !== undefined) result.height = img.height;
    if (img.radius !== undefined && img.radius !== 0) result.radius = img.radius;
  }

  // Shared properties
  if (current.opacity !== undefined && current.opacity !== 1) result.opacity = current.opacity;
  if (current.visible === false) result.visible = false;
  if (current.source) result.source = current.source;

  // Apply repeated structure label to parent after children are set
  if (result.children && result.children.length >= 3) {
    const repeatedLabel = detectRepeatedStructureLabel(result.children);
    if (repeatedLabel && result.semanticName !== repeatedLabel) {
      // Only override generic names
      const generic = new Set(["Container", "Row", "Group"]);
      if (generic.has(result.semanticName)) {
        result.semanticName = repeatedLabel;
        stats.nodesRenamed++;
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Transforms a raw UISchemaDocument into a designer-facing DesignSchemaDocument.
 * The transformation is pure and idempotent.
 */
export function normalizeSchema(raw: UISchemaDocument): DesignSchemaDocument {
  const stats: NormStats = {
    nodesCollapsed: 0,
    nodesRenamed: 0,
    nodesClassified: 0,
  };

  const root = transformNode(raw.root, [], stats);

  return {
    version: "0.1",
    componentId: raw.componentId,
    sourceFile: raw.sourceFile,
    scenarioName: raw.scenarioName,
    width: raw.width,
    height: raw.height,
    root,
    meta: {
      extractedAt: raw.meta?.extractedAt,
      warnings: raw.meta?.warnings,
      normalizationStats: { ...stats },
    },
  };
}
