/**
 * Icon SVG resolver — resolves icon component imports to inline SVG content.
 *
 * Supports:
 * 1. Direct .svg file imports: import SearchIcon from "./icons/search.svg"
 * 2. lucide-react icons: import { Search } from "lucide-react"
 * 3. react-icons: import { FiSearch } from "react-icons/fi"
 * 4. heroicons: import { MagnifyingGlassIcon } from "@heroicons/react/24/outline"
 * 5. Inline <svg> JSX elements
 * 6. Icon map components: import { Icon } from "./Icon" with name prop
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

export interface IconResolution {
  svgContent: string;
  source: "svg-file" | "lucide" | "react-icons" | "heroicons" | "inline-svg" | "icon-map" | "phosphor" | "tabler";
}

interface ImportInfo {
  localName: string;
  importedName: string;
  moduleSpecifier: string;
}

/**
 * Collect all import declarations from a source file into a lookup map.
 */
export function collectImportMap(sourceFile: ts.SourceFile): Map<string, ImportInfo> {
  const imports = new Map<string, ImportInfo>();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const moduleSpecifier = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause) continue;

    // Default import
    if (clause.name) {
      imports.set(clause.name.text, {
        localName: clause.name.text,
        importedName: "default",
        moduleSpecifier,
      });
    }

    // Named imports
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        imports.set(element.name.text, {
          localName: element.name.text,
          importedName: element.propertyName?.text ?? element.name.text,
          moduleSpecifier,
        });
      }
    }

    // Namespace import
    if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      imports.set(clause.namedBindings.name.text, {
        localName: clause.namedBindings.name.text,
        importedName: "*",
        moduleSpecifier,
      });
    }
  }

  return imports;
}

/**
 * Resolve an icon component tag name to inline SVG content.
 */
export async function resolveIconSvg(
  tagName: string,
  props: Record<string, unknown>,
  importMap: Map<string, ImportInfo>,
  componentDir: string,
): Promise<IconResolution | null> {
  const importInfo = importMap.get(tagName);

  if (!importInfo) {
    return null;
  }

  const spec = importInfo.moduleSpecifier;

  // 1. Direct .svg file import
  if (spec.endsWith(".svg")) {
    return resolveSvgFile(spec, componentDir);
  }

  // 2. lucide-react
  if (spec === "lucide-react" || spec.startsWith("lucide-react/")) {
    return resolveLucide(importInfo.importedName, componentDir);
  }

  // 3. react-icons
  if (spec.startsWith("react-icons/")) {
    return resolveReactIcons(importInfo.importedName, spec, componentDir);
  }

  // 4. heroicons
  if (spec.startsWith("@heroicons/react/")) {
    return resolveHeroicons(importInfo.importedName, spec, componentDir);
  }

  // 5. phosphor-react / @phosphor-icons/react
  if (spec === "phosphor-react" || spec.startsWith("@phosphor-icons/react")) {
    return resolvePhosphor(importInfo.importedName, spec, componentDir);
  }

  // 6. tabler-icons-react / @tabler/icons-react
  if (spec === "tabler-icons-react" || spec === "@tabler/icons-react") {
    return resolveTabler(importInfo.importedName, componentDir);
  }

  // 7. Local icon component with name prop → try to find SVG map
  if (spec.startsWith(".") || spec.startsWith("/")) {
    return resolveLocalIconComponent(spec, props, componentDir);
  }

  return null;
}

/**
 * Extract SVG from inline JSX `<svg>...</svg>` element text.
 */
export function extractInlineSvg(jsxText: string): IconResolution | null {
  const match = jsxText.match(/<svg[\s\S]*?<\/svg>/i);
  if (match) {
    return { svgContent: normalizeSvg(match[0]), source: "inline-svg" };
  }
  return null;
}

/* ── Resolvers ── */

async function resolveSvgFile(
  specifier: string,
  componentDir: string,
): Promise<IconResolution | null> {
  try {
    const svgPath = path.resolve(componentDir, specifier);
    const content = await readFile(svgPath, "utf8");
    return { svgContent: normalizeSvg(content.trim()), source: "svg-file" };
  } catch {
    return null;
  }
}

async function resolveLucide(
  iconName: string,
  componentDir: string,
): Promise<IconResolution | null> {
  // lucide-react exports icons as PascalCase, the SVG files are kebab-case
  const kebab = toKebabCase(iconName);
  const candidates = [
    findNodeModules(componentDir, `lucide-react/dist/esm/icons/${kebab}.js`),
    findNodeModules(componentDir, `lucide-static/icons/${kebab}.svg`),
    findNodeModules(componentDir, `lucide-react/dist/cjs/icons/${kebab}.js`),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const content = await readFile(candidate, "utf8");
      const svg = extractSvgFromJsModule(content) ?? extractSvgFromFile(content);
      if (svg) return { svgContent: normalizeSvg(svg), source: "lucide" };
    } catch {
      continue;
    }
  }

  return null;
}

async function resolveReactIcons(
  iconName: string,
  specifier: string,
  componentDir: string,
): Promise<IconResolution | null> {
  // react-icons/fi → FiSearch, react-icons/md → MdSearch, etc.
  const iconPack = specifier.split("/")[1]; // "fi", "md", "hi", etc.
  const candidates = [
    findNodeModules(componentDir, `react-icons/${iconPack}/index.esm.js`),
    findNodeModules(componentDir, `react-icons/${iconPack}/index.js`),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const content = await readFile(candidate, "utf8");
      const svg = extractSvgForNamedExport(content, iconName);
      if (svg) return { svgContent: normalizeSvg(svg), source: "react-icons" };
    } catch {
      continue;
    }
  }

  return null;
}

async function resolveHeroicons(
  iconName: string,
  specifier: string,
  componentDir: string,
): Promise<IconResolution | null> {
  // @heroicons/react/24/outline → kebab-case SVG
  const parts = specifier.replace("@heroicons/react/", "").split("/"); // ["24", "outline"]
  const size = parts[0] || "24";
  const style = parts[1] || "outline";
  const kebab = toKebabCase(iconName.replace(/Icon$/, ""));

  const candidates = [
    findNodeModules(componentDir, `heroicons/${size}/${style}/${kebab}.svg`),
    findNodeModules(componentDir, `@heroicons/react/${size}/${style}/esm/${iconName}.js`),
    findNodeModules(componentDir, `@heroicons/react/${size}/${style}/${iconName}.js`),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const content = await readFile(candidate, "utf8");
      const svg = content.trim().startsWith("<svg") ? content.trim() : extractSvgFromJsModule(content);
      if (svg) return { svgContent: normalizeSvg(svg), source: "heroicons" };
    } catch {
      continue;
    }
  }

  return null;
}

async function resolvePhosphor(
  iconName: string,
  specifier: string,
  componentDir: string,
): Promise<IconResolution | null> {
  const kebab = toKebabCase(iconName);
  const candidates = [
    findNodeModules(componentDir, `@phosphor-icons/core/assets/regular/${kebab}.svg`),
    findNodeModules(componentDir, `phosphor-react/src/icons/${iconName}.tsx`),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const content = await readFile(candidate, "utf8");
      const svg = content.trim().startsWith("<svg") ? content.trim() : extractSvgFromJsModule(content);
      if (svg) return { svgContent: normalizeSvg(svg), source: "phosphor" };
    } catch {
      continue;
    }
  }

  return null;
}

async function resolveTabler(
  iconName: string,
  componentDir: string,
): Promise<IconResolution | null> {
  const kebab = toKebabCase(iconName.replace(/^Icon/, ""));
  const candidates = [
    findNodeModules(componentDir, `@tabler/icons/icons/${kebab}.svg`),
    findNodeModules(componentDir, `@tabler/icons-react/dist/esm/icons/${iconName}.mjs`),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const content = await readFile(candidate, "utf8");
      const svg = content.trim().startsWith("<svg") ? content.trim() : extractSvgFromJsModule(content);
      if (svg) return { svgContent: normalizeSvg(svg), source: "tabler" };
    } catch {
      continue;
    }
  }

  return null;
}

async function resolveLocalIconComponent(
  specifier: string,
  props: Record<string, unknown>,
  componentDir: string,
): Promise<IconResolution | null> {
  // If the component has a name prop, try to find the SVG in the resolved file
  const iconName = typeof props.name === "string" ? props.name : null;
  if (!iconName) return null;

  // Resolve the local file
  const extensions = [".tsx", ".ts", ".jsx", ".js", ""];
  for (const ext of extensions) {
    const filePath = path.resolve(componentDir, specifier + ext);
    try {
      const content = await readFile(filePath, "utf8");
      // Look for an SVG map pattern: case "search": return <svg>...</svg>
      // or: { search: <svg>...</svg> } or icons["search"]
      const svg = extractSvgForIconName(content, iconName);
      if (svg) return { svgContent: normalizeSvg(svg), source: "icon-map" };
    } catch {
      continue;
    }
  }

  return null;
}

/* ── SVG extraction helpers ── */

/**
 * Extract SVG string from a JS module that exports React createElement calls.
 * Handles patterns like: createElement("svg", { ... }, createElement("path", ...))
 * or template literal SVG strings.
 */
function extractSvgFromJsModule(content: string): string | null {
  // Pattern 1: Literal SVG string in module
  const svgLiteral = content.match(/<svg[\s\S]*?<\/svg>/i);
  if (svgLiteral) return svgLiteral[0];

  // Pattern 2: lucide-style array of [tag, attrs] tuples
  // e.g. [["path", { d: "M..." }], ["circle", { cx: "12", ... }]]
  const arrayMatch = content.match(/\[\s*\[["'](\w+)["'],\s*\{([^}]*)\}\]/g);
  if (arrayMatch) {
    return buildSvgFromLucideArray(content);
  }

  // Pattern 3: createElementArgs or defaultAttributes patterns
  const dAttr = content.match(/d\s*[:=]\s*["']([^"']+)["']/g);
  if (dAttr && dAttr.length > 0) {
    const paths = dAttr.map((m) => {
      const d = m.match(/["']([^"']+)["']/)?.[1];
      return d ? `<path d="${d}" />` : "";
    }).join("");
    if (paths) {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
    }
  }

  return null;
}

function extractSvgFromFile(content: string): string | null {
  if (content.trim().startsWith("<svg") || content.trim().startsWith("<?xml")) {
    const match = content.match(/<svg[\s\S]*<\/svg>/i);
    return match?.[0] ?? null;
  }
  return null;
}

/**
 * Extract SVG for a specific named export from a bundle file.
 * Handles patterns like: export var FiSearch = function(props) { return createElement("svg", ...
 */
function extractSvgForNamedExport(content: string, exportName: string): string | null {
  // Look for the named export's createElement or JSX pattern
  const escaped = exportName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    // react-icons style: GenIcon({...})
    new RegExp(`${escaped}[^=]*=[^{]*\\{[\\s\\S]*?(<svg[\\s\\S]*?<\\/svg>)`, "i"),
    // Direct SVG assignment
    new RegExp(`${escaped}[\\s\\S]*?(<svg[\\s\\S]*?<\\/svg>)`, "i"),
    // d attribute within the export block
    new RegExp(`${escaped}[\\s\\S]*?d\\s*[:=]\\s*["']([^"']+)["']`),
  ];

  for (const pattern of patterns) {
    const match = content.match(pattern);
    if (match?.[1]) {
      if (match[1].startsWith("<svg")) return match[1];
      // It's a path d attribute
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${match[1]}" /></svg>`;
    }
  }

  return null;
}

/**
 * Build SVG from lucide-style element arrays.
 * Format: [["path", { d: "..." }], ["circle", { cx: "12", ... }]]
 */
function buildSvgFromLucideArray(content: string): string | null {
  const elementsMatch = content.match(/\[\s*(\[["']\w+["'],\s*\{[^}]*\}\]\s*,?\s*)+\]/);
  if (!elementsMatch) return null;

  const elementPattern = /\[["'](\w+)["'],\s*\{([^}]*)\}\]/g;
  let children = "";
  let match;

  while ((match = elementPattern.exec(content)) !== null) {
    const tag = match[1];
    const attrs = match[2];
    const attrPairs = attrs.match(/(\w+)\s*:\s*["']([^"']*)["']/g);
    const attrStr = attrPairs
      ? attrPairs.map((a) => {
          const [key, val] = a.split(/\s*:\s*/);
          return `${key.trim()}="${val.replace(/["']/g, "").trim()}"`;
        }).join(" ")
      : "";
    children += `<${tag} ${attrStr} />`;
  }

  if (!children) return null;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${children}</svg>`;
}

/**
 * Find SVG content for a specific icon name in a local icon component.
 * Handles switch/case, object map, and conditional patterns.
 */
function extractSvgForIconName(content: string, iconName: string): string | null {
  const escaped = iconName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Pattern: case "search": return <svg>...</svg>
  const casePattern = new RegExp(
    `case\\s+["']${escaped}["']\\s*:\\s*return\\s*[(<]([\\s\\S]*?)<\\/svg>`,
    "i",
  );
  const caseMatch = content.match(casePattern);
  if (caseMatch) {
    const svg = caseMatch[0].match(/<svg[\s\S]*<\/svg>/i);
    if (svg) return svg[0];
  }

  // Pattern: search: <svg>...</svg> or "search": <svg>...</svg>
  const mapPattern = new RegExp(
    `["']?${escaped}["']?\\s*:\\s*[(<]([\\s\\S]*?)<\\/svg>`,
    "i",
  );
  const mapMatch = content.match(mapPattern);
  if (mapMatch) {
    const svg = mapMatch[0].match(/<svg[\s\S]*<\/svg>/i);
    if (svg) return svg[0];
  }

  return null;
}

/* ── Utilities ── */

function toKebabCase(str: string): string {
  return str
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/**
 * Walk up from componentDir to find a node_modules path.
 */
function findNodeModules(startDir: string, packagePath: string): string | null {
  let dir = startDir;
  const root = path.parse(dir).root;

  while (dir !== root) {
    const candidate = path.join(dir, "node_modules", packagePath);
    // We can't check existence synchronously in all contexts,
    // so return the candidate and let the caller try/catch
    // We check up to 5 levels to avoid infinite walks
    const nmDir = path.join(dir, "node_modules");
    if (dir.split(path.sep).length < startDir.split(path.sep).length - 5) break;
    // Return the first candidate — the caller will try to read it
    return candidate;
  }

  return path.join(startDir, "node_modules", packagePath);
}

/**
 * Normalize SVG for consistent inline rendering.
 * - Strip XML declarations
 * - Ensure viewBox
 * - Set width/height to 100% for flexible sizing
 */
function normalizeSvg(svg: string): string {
  // Strip XML declaration
  let result = svg.replace(/<\?xml[^?]*\?>\s*/g, "");
  // Strip comments
  result = result.replace(/<!--[\s\S]*?-->/g, "");
  // Ensure width/height are set to 100% for flexible container sizing
  result = result.replace(/<svg/, '<svg width="100%" height="100%"');
  // Remove duplicate width/height if they existed
  result = result.replace(/(width="100%"\s*)(width="[^"]*")/, "$1");
  result = result.replace(/(height="100%"\s*)(height="[^"]*")/, "$1");
  return result.trim();
}
