import ts from "typescript";

export interface StoryDefinition {
  storyName: string;
  componentId: string;
  args: Record<string, unknown>;
  argTypes?: Record<string, { control?: string; options?: string[] }>;
  sourceFile: string;
}

export interface StorybookMeta {
  componentId: string;
  title?: string;
  defaultArgs: Record<string, unknown>;
  argTypes: Record<string, { control?: string; options?: string[] }>;
  sourceFile: string;
}

/**
 * Evaluate a TypeScript AST node into a plain JS value where possible.
 * Handles literals, arrays, and object literals.
 */
function evaluateNode(node: ts.Node): unknown {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
    const operand = evaluateNode(node.operand);
    if (typeof operand === "number") return -operand;
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((el) => evaluateNode(el));
  }
  if (ts.isObjectLiteralExpression(node)) {
    const result: Record<string, unknown> = {};
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop) && prop.name) {
        const key = ts.isIdentifier(prop.name)
          ? prop.name.text
          : ts.isStringLiteral(prop.name)
            ? prop.name.text
            : undefined;
        if (key) {
          result[key] = evaluateNode(prop.initializer);
        }
      }
      if (ts.isShorthandPropertyAssignment(prop)) {
        result[prop.name.text] = undefined;
      }
    }
    return result;
  }
  return undefined;
}

/**
 * Extract a Record<string, unknown> from an ObjectLiteralExpression by
 * looking for a property with the given name.
 */
function extractObjectProperty(
  obj: ts.ObjectLiteralExpression,
  propertyName: string,
): Record<string, unknown> | undefined {
  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === propertyName &&
      ts.isObjectLiteralExpression(prop.initializer)
    ) {
      return evaluateNode(prop.initializer) as Record<string, unknown>;
    }
  }
  return undefined;
}

/**
 * Extract a string property value from an ObjectLiteralExpression.
 */
function extractStringProperty(
  obj: ts.ObjectLiteralExpression,
  propertyName: string,
): string | undefined {
  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === propertyName
    ) {
      if (ts.isStringLiteral(prop.initializer)) {
        return prop.initializer.text;
      }
    }
  }
  return undefined;
}

/**
 * Extract component identifier name from the `component` property of meta.
 * Handles: `component: Button` (identifier reference)
 */
function extractComponentRef(
  obj: ts.ObjectLiteralExpression,
): string | undefined {
  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === "component"
    ) {
      if (ts.isIdentifier(prop.initializer)) {
        return prop.initializer.text;
      }
    }
  }
  return undefined;
}

/**
 * Extract argTypes from a meta object. We parse the structure:
 *   argTypes: { propName: { control: "select", options: ["a", "b"] } }
 */
function extractArgTypes(
  obj: ts.ObjectLiteralExpression,
): Record<string, { control?: string; options?: string[] }> {
  const result: Record<string, { control?: string; options?: string[] }> = {};

  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === "argTypes" &&
      ts.isObjectLiteralExpression(prop.initializer)
    ) {
      for (const argProp of prop.initializer.properties) {
        if (
          ts.isPropertyAssignment(argProp) &&
          ts.isIdentifier(argProp.name) &&
          ts.isObjectLiteralExpression(argProp.initializer)
        ) {
          const argName = argProp.name.text;
          const control = extractStringProperty(argProp.initializer, "control");
          const optionsNode = argProp.initializer.properties.find(
            (p) =>
              ts.isPropertyAssignment(p) &&
              ts.isIdentifier(p.name) &&
              p.name.text === "options",
          );
          let options: string[] | undefined;
          if (
            optionsNode &&
            ts.isPropertyAssignment(optionsNode) &&
            ts.isArrayLiteralExpression(optionsNode.initializer)
          ) {
            options = optionsNode.initializer.elements
              .filter(ts.isStringLiteral)
              .map((el) => el.text);
          }
          result[argName] = { control, options };
        }
      }
    }
  }

  return result;
}

/**
 * Derive componentId from title (last segment) or component reference.
 */
function deriveComponentId(
  componentRef: string | undefined,
  title: string | undefined,
): string {
  if (componentRef) return componentRef;
  if (title) {
    const segments = title.split("/");
    return segments[segments.length - 1].trim();
  }
  return "Unknown";
}

/**
 * Parse a Storybook CSF (Component Story Format) file and extract meta + stories.
 *
 * Handles CSF3 patterns:
 * - `export default { title, component, args, argTypes }`
 * - `const meta = { ... } satisfies Meta<typeof X>; export default meta;`
 * - `export const Primary = { args: { ... } }`
 * - `export const Primary: Story = { args: { ... } }`
 */
export function parseStoriesFile(
  filePath: string,
  sourceText: string,
): { meta: StorybookMeta; stories: StoryDefinition[] } {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  let metaObject: ts.ObjectLiteralExpression | undefined;
  let defaultExportIdentifier: string | undefined;
  const namedExports: Array<{
    name: string;
    initializer: ts.ObjectLiteralExpression;
  }> = [];

  // Collect top-level variable declarations (for `const meta = { ... }; export default meta;`)
  const topLevelVars = new Map<string, ts.ObjectLiteralExpression>();

  for (const statement of sourceFile.statements) {
    // Track top-level const declarations with object initializers
    if (ts.isVariableStatement(statement)) {
      const isExported = statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      );

      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;

        let initExpr = decl.initializer;

        // Unwrap `{ ... } satisfies Meta<typeof X>`
        if (ts.isSatisfiesExpression(initExpr)) {
          initExpr = initExpr.expression;
        }
        // Unwrap `{ ... } as Meta`
        if (ts.isAsExpression(initExpr)) {
          initExpr = initExpr.expression;
        }

        if (ts.isObjectLiteralExpression(initExpr)) {
          topLevelVars.set(decl.name.text, initExpr);

          // If it's an exported named const, it's likely a story
          if (isExported) {
            namedExports.push({
              name: decl.name.text,
              initializer: initExpr,
            });
          }
        }
      }
    }

    // `export default { ... }` or `export default { ... } satisfies Meta<...>`
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      let expr = statement.expression;
      if (ts.isSatisfiesExpression(expr)) {
        expr = expr.expression;
      }
      if (ts.isAsExpression(expr)) {
        expr = expr.expression;
      }
      if (ts.isObjectLiteralExpression(expr)) {
        metaObject = expr;
      }
      if (ts.isIdentifier(expr)) {
        defaultExportIdentifier = expr.text;
      }
    }
  }

  // Resolve `export default meta` → look up `meta` in topLevelVars
  if (!metaObject && defaultExportIdentifier) {
    metaObject = topLevelVars.get(defaultExportIdentifier);
  }

  // Remove the default-exported variable from named exports (it's not a story)
  if (defaultExportIdentifier) {
    const idx = namedExports.findIndex((e) => e.name === defaultExportIdentifier);
    if (idx !== -1) namedExports.splice(idx, 1);
  }

  // Parse meta
  const componentRef = metaObject ? extractComponentRef(metaObject) : undefined;
  const title = metaObject ? extractStringProperty(metaObject, "title") : undefined;
  const defaultArgs = metaObject
    ? (extractObjectProperty(metaObject, "args") ?? {})
    : {};
  const argTypes = metaObject ? extractArgTypes(metaObject) : {};
  const componentId = deriveComponentId(componentRef, title);

  const meta: StorybookMeta = {
    componentId,
    title,
    defaultArgs,
    argTypes,
    sourceFile: filePath,
  };

  // Parse stories from named exports
  const stories: StoryDefinition[] = [];
  for (const { name, initializer } of namedExports) {
    const storyArgs = extractObjectProperty(initializer, "args") ?? {};
    const storyArgTypes = extractArgTypes(initializer);

    stories.push({
      storyName: name,
      componentId,
      args: storyArgs,
      argTypes: Object.keys(storyArgTypes).length > 0 ? storyArgTypes : undefined,
      sourceFile: filePath,
    });
  }

  return { meta, stories };
}
