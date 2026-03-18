import path from "node:path";
import { stat } from "node:fs/promises";
import * as ts from "typescript";
import * as vscode from "vscode";
import { FileCache } from "./cache.js";
import { markEnd, markStart } from "./perf.js";
import type {
  DesignToken,
  TokenCategory,
  TokenCollection,
  TokenSource,
} from "./types.js";

const DEFAULT_EXCLUDE = "**/{node_modules,dist,build,.git,.next,.turbo,.scenario,coverage}/**";

const tokenFileCache = new FileCache<DesignToken[]>();
let cachedCollection: TokenCollection | null = null;

const TOKEN_NAME_RULES: Array<{ pattern: RegExp; category: TokenCategory }> = [
  { pattern: /(color|bg|background|foreground|fill|stroke|border)/i, category: "color" },
  { pattern: /(spacing|space|gap|margin|padding|inset)/i, category: "spacing" },
  { pattern: /(radius|rounded|corner)/i, category: "radius" },
  { pattern: /(shadow|elevation)/i, category: "shadow" },
  { pattern: /(font|text|letter|line-height|lineheight|tracking|leading)/i, category: "typography" },
  { pattern: /(width|height|size|min|max)/i, category: "sizing" },
];

function sanitizeValue(value: string): string {
  return value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();
}

function categoryFromDeclaredType(type?: string): TokenCategory | undefined {
  if (!type) return undefined;
  if (/color/i.test(type)) return "color";
  if (/(space|spacing)/i.test(type)) return "spacing";
  if (/(radius|corner)/i.test(type)) return "radius";
  if (/(shadow|elevation)/i.test(type)) return "shadow";
  if (/(font|typography|text)/i.test(type)) return "typography";
  if (/(size|dimension|sizing)/i.test(type)) return "sizing";
  return undefined;
}

export function inferTokenCategory(
  name: string,
  value: string,
  declaredType?: string,
): TokenCategory {
  const typed = categoryFromDeclaredType(declaredType);
  if (typed) return typed;

  for (const rule of TOKEN_NAME_RULES) {
    if (rule.pattern.test(name)) {
      return rule.category;
    }
  }

  if (/^(#|rgb\(|rgba\(|hsl\(|hsla\()/i.test(value)) return "color";
  if (/(^|\s)-?\d*\.?\d+(px|rem|em|vh|vw|%)($|\s)/i.test(value)) return "spacing";
  return "other";
}

function makeToken(
  name: string,
  value: string,
  source: TokenSource,
  filePath: string,
  declaredType?: string,
): DesignToken {
  const sanitizedValue = sanitizeValue(value);
  return {
    name,
    value: sanitizedValue,
    category: inferTokenCategory(name, sanitizedValue, declaredType),
    source,
    filePath,
  };
}

function uniqueTokens(tokens: DesignToken[]): DesignToken[] {
  const seen = new Set<string>();
  return tokens.filter((token) => {
    const key = `${token.source}::${token.filePath}::${token.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseCssCustomProperties(content: string, filePath: string): DesignToken[] {
  const tokens: DesignToken[] = [];
  const pattern = /(--[A-Za-z0-9_-]+)\s*:\s*([^;}{]+);/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    tokens.push(makeToken(match[1], match[2], "css-custom-property", filePath));
  }
  return tokens;
}

export function parseScssVariables(content: string, filePath: string): DesignToken[] {
  const tokens: DesignToken[] = [];
  const pattern = /\$([A-Za-z0-9_-]+)\s*:\s*([^;}{]+);/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    tokens.push(makeToken(`$${match[1]}`, match[2], "scss-variable", filePath));
  }
  return tokens;
}

function walkTokenJson(
  value: unknown,
  filePath: string,
  sourcePath: string[],
  output: DesignToken[],
): void {
  if (!value || typeof value !== "object") {
    return;
  }

  const record = value as Record<string, unknown>;
  const directValue = typeof record.value === "string" || typeof record.value === "number"
    ? record.value
    : typeof record.$value === "string" || typeof record.$value === "number"
      ? record.$value
      : undefined;
  const directType = typeof record.type === "string"
    ? record.type
    : typeof record.$type === "string"
      ? record.$type
      : undefined;

  if (directValue !== undefined) {
    output.push(
      makeToken(sourcePath.join("."), String(directValue), "design-token-json", filePath, directType),
    );
    return;
  }

  for (const [key, nested] of Object.entries(record)) {
    walkTokenJson(nested, filePath, [...sourcePath, key], output);
  }
}

export function parseDesignTokenJson(content: string, filePath: string): DesignToken[] {
  try {
    const parsed = JSON.parse(content) as unknown;
    const tokens: DesignToken[] = [];
    walkTokenJson(parsed, filePath, [], tokens);
    return tokens.filter((token) => token.name.length > 0);
  } catch {
    return [];
  }
}

function propertyNameText(name: ts.PropertyName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function literalText(node: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return "true";
  if (node.kind === ts.SyntaxKind.FalseKeyword) return "false";
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

function collectObjectLiteralTokens(
  objectLiteral: ts.ObjectLiteralExpression,
  source: TokenSource,
  filePath: string,
  prefix: string[],
  out: DesignToken[],
): void {
  for (const prop of objectLiteral.properties) {
    if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) {
      continue;
    }
    const key = propertyNameText(prop.name);
    if (!key) continue;
    const nextPath = [...prefix, key];
    const initializer = ts.isPropertyAssignment(prop)
      ? prop.initializer
      : ts.factory.createIdentifier(prop.name.text);
    const literal = literalText(initializer);
    if (literal !== undefined) {
      out.push(makeToken(nextPath.join("."), literal, source, filePath));
      continue;
    }
    if (ts.isObjectLiteralExpression(initializer)) {
      collectObjectLiteralTokens(initializer, source, filePath, nextPath, out);
    }
  }
}

function findThemeObjectLiteral(sourceFile: ts.SourceFile, names: string[]): ts.ObjectLiteralExpression | null {
  let found: ts.ObjectLiteralExpression | null = null;

  function visit(node: ts.Node): void {
    if (found) return;

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.includes(node.name.text)) {
      if (node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
        found = node.initializer;
        return;
      }
    }

    if (ts.isExportAssignment(node) && ts.isObjectLiteralExpression(node.expression)) {
      for (const property of node.expression.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const key = propertyNameText(property.name);
        if (key && names.includes(key) && ts.isObjectLiteralExpression(property.initializer)) {
          found = property.initializer;
          return;
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

export function parseCssInJsTheme(content: string, filePath: string): DesignToken[] {
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const objectLiteral = findThemeObjectLiteral(sourceFile, ["theme", "tokens"]);
  if (!objectLiteral) return [];
  const tokens: DesignToken[] = [];
  collectObjectLiteralTokens(objectLiteral, "css-in-js-theme", filePath, [], tokens);
  return tokens;
}

function findPropertyObject(
  objectLiteral: ts.ObjectLiteralExpression,
  key: string,
): ts.ObjectLiteralExpression | null {
  for (const prop of objectLiteral.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    if (propertyNameText(prop.name) !== key) continue;
    if (ts.isObjectLiteralExpression(prop.initializer)) {
      return prop.initializer;
    }
  }
  return null;
}

export function parseTailwindConfig(content: string, filePath: string): DesignToken[] {
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let rootConfig: ts.ObjectLiteralExpression | null = null;

  function visit(node: ts.Node): void {
    if (rootConfig) return;
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.expression.getText(sourceFile) === "module" &&
      node.left.name.text === "exports" &&
      ts.isObjectLiteralExpression(node.right)
    ) {
      rootConfig = node.right;
      return;
    }
    if (ts.isExportAssignment(node) && ts.isObjectLiteralExpression(node.expression)) {
      rootConfig = node.expression;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  if (!rootConfig) return [];

  const theme = findPropertyObject(rootConfig, "theme");
  if (!theme) return [];

  const namespaces = ["colors", "spacing", "borderRadius", "boxShadow", "fontFamily", "fontSize", "lineHeight", "letterSpacing"];
  const tokens: DesignToken[] = [];

  for (const key of namespaces) {
    const obj = findPropertyObject(theme, key);
    if (obj) {
      collectObjectLiteralTokens(obj, "tailwind-config", filePath, [key], tokens);
    }
  }

  const extend = findPropertyObject(theme, "extend");
  if (extend) {
    for (const key of namespaces) {
      const obj = findPropertyObject(extend, key);
      if (obj) {
        collectObjectLiteralTokens(obj, "tailwind-config", filePath, [`extend.${key}`], tokens);
      }
    }
  }

  return tokens;
}

function chooseParser(filePath: string): ((content: string, filePath: string) => DesignToken[]) | null {
  const normalized = filePath.replace(/\\/g, "/");
  const base = path.basename(normalized).toLowerCase();

  if (/tailwind\.config\.(js|ts|mjs|cjs)$/.test(base)) return parseTailwindConfig;
  if (/(\.tokens\.json|tokens\.json|design-tokens\.json)$/.test(base) || /\/tokens\/.*\.json$/.test(normalized)) {
    return parseDesignTokenJson;
  }
  if (/(^|\/)(theme|tokens)\.(ts|js|tsx|jsx)$/.test(normalized)) return parseCssInJsTheme;
  if (/\.(scss|sass)$/.test(base)) {
    return (content, relPath) => [
      ...parseCssCustomProperties(content, relPath),
      ...parseScssVariables(content, relPath),
    ];
  }
  if (/\.css$/.test(base)) return parseCssCustomProperties;
  return null;
}

async function scanFile(workspaceRoot: string, filePath: string): Promise<DesignToken[]> {
  const parser = chooseParser(filePath);
  if (!parser) return [];

  const fileStat = await stat(filePath);
  const cached = tokenFileCache.get(filePath, fileStat.mtimeMs);
  if (cached) return cached;

  const content = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(filePath))).toString("utf8");
  const relativePath = path.relative(workspaceRoot, filePath);
  const parsed = uniqueTokens(parser(content, relativePath));
  tokenFileCache.set(filePath, fileStat.mtimeMs, parsed);
  return parsed;
}

async function gatherFiles(): Promise<string[]> {
  const groups = [
    "**/*.{css,scss,sass}",
    "**/tailwind.config.{js,ts,mjs,cjs}",
    "**/tokens.json",
    "**/design-tokens.json",
    "**/*.tokens.json",
    "**/tokens/**/*.json",
    "**/theme.{ts,js,tsx,jsx}",
    "**/tokens.{ts,js}",
  ];

  const uris = await Promise.all(groups.map((glob) => vscode.workspace.findFiles(glob, DEFAULT_EXCLUDE)));
  const seen = new Set<string>();
  const files: string[] = [];
  for (const group of uris) {
    for (const uri of group) {
      if (seen.has(uri.fsPath)) continue;
      seen.add(uri.fsPath);
      files.push(uri.fsPath);
    }
  }
  return files;
}

export async function scanWorkspaceTokens(workspaceRoot: string): Promise<TokenCollection> {
  if (cachedCollection) {
    return cachedCollection;
  }

  markStart("scanWorkspaceTokens");
  const files = await gatherFiles();
  const tokens = (await Promise.all(files.map((filePath) => scanFile(workspaceRoot, filePath)))).flat();
  const collection: TokenCollection = {
    tokens: uniqueTokens(tokens).sort((left, right) => left.name.localeCompare(right.name)),
    sources: Array.from(
      new Map(
        uniqueTokens(tokens).map((token) => [`${token.source}::${token.filePath}`, { type: token.source, filePath: token.filePath }]),
      ).values(),
    ),
    scannedAt: new Date().toISOString(),
  };
  cachedCollection = collection;
  const timing = markEnd("scanWorkspaceTokens");
  if (timing) {
    console.log(`[scenario-perf] ${timing.label}: ${timing.durationMs}ms`);
  }
  return collection;
}

export function invalidateTokenFile(filePath: string): void {
  tokenFileCache.invalidate(filePath);
  cachedCollection = null;
}

export function clearTokenCache(): void {
  tokenFileCache.clear();
  cachedCollection = null;
}
