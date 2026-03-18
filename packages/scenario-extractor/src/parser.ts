/**
 * Unified component parser — discovers exported React function components
 * and extracts prop schemas from their TypeScript type annotations.
 *
 * Merged from:
 *   - packages/scenario-vscode/src/parser.ts (multi-component, arrow functions)
 *   - packages/scenario-cli/src/utils/ts-parser.ts (single-component, simpler) [deleted]
 */

import ts from "typescript";
import type { PropSchema, PropSchemaField } from "scenario-core";

/* ── Warning categories ── */

export type WarningCategory =
  | "skipped-expression"
  | "simplified-conditional"
  | "unknown-import"
  | "unsupported-pattern";

export interface ExtractionWarning {
  message: string;
  warningCategory: WarningCategory;
}

/* ── Extraction confidence ── */

export type ExtractionConfidence = "exact" | "inferred" | "unsupported";

export interface ParsedComponent {
  componentId: string;
  exportName: string;
  propsTypeName: string;
  propSchema: PropSchema;
  propSchemaStatus: "resolved" | "unresolved";
  editableProps: string[];
  variantDrivers: string[];
  requiredProps: string[];
  optionalProps: string[];
  warnings: string[];
  /** Structured warnings with categories */
  extractionWarnings: ExtractionWarning[];
  /** Whether this component was discovered through an HOC or wrapper */
  discoveredVia?: "direct" | "memo" | "forwardRef" | "hoc" | "barrel-export" | "wrapper";
}

interface ComponentSignature {
  exportName: string;
  propsTypeName: string;
  discoveredVia: ParsedComponent["discoveredVia"];
}

function inferSchemaField(
  typeNode: ts.TypeNode | undefined,
): PropSchemaField | undefined {
  if (!typeNode) {
    return { type: "unknown" };
  }

  if (ts.isUnionTypeNode(typeNode)) {
    const literalValues = typeNode.types
      .filter(ts.isLiteralTypeNode)
      .map((literal) =>
        ts.isStringLiteral(literal.literal) ? literal.literal.text : undefined,
      )
      .filter((value): value is string => Boolean(value));

    if (literalValues.length === typeNode.types.length) {
      return { type: "enum", values: literalValues };
    }
  }

  switch (typeNode.kind) {
    case ts.SyntaxKind.StringKeyword:
      return { type: "string" };
    case ts.SyntaxKind.NumberKeyword:
      return { type: "number" };
    case ts.SyntaxKind.BooleanKeyword:
      return { type: "boolean" };
    case ts.SyntaxKind.TypeLiteral:
      return { type: "object" };
    case ts.SyntaxKind.ArrayType:
      return { type: "array" };
    default:
      return { type: "unknown" };
  }
}

function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(
    modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function getPropSchemaFromMembers(
  members: ts.NodeArray<ts.TypeElement>,
  warnings: string[],
): PropSchema {
  const schema: PropSchema = {};

  for (const member of members) {
    if (!ts.isPropertySignature(member) || !member.name || !ts.isIdentifier(member.name)) {
      warnings.push("Ignored unsupported prop member.");
      continue;
    }

    const inferred = inferSchemaField(member.type) ?? { type: "unknown" };
    schema[member.name.text] = {
      ...inferred,
      required: !member.questionToken,
    };
  }

  return schema;
}

function findPropsType(
  sourceFile: ts.SourceFile,
  propsTypeName: string,
  warnings: string[],
): PropSchema | undefined {
  for (const statement of sourceFile.statements) {
    if (
      ts.isInterfaceDeclaration(statement) &&
      statement.name.text === propsTypeName
    ) {
      return getPropSchemaFromMembers(statement.members, warnings);
    }

    if (
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === propsTypeName &&
      ts.isTypeLiteralNode(statement.type)
    ) {
      return getPropSchemaFromMembers(statement.type.members, warnings);
    }
  }

  return undefined;
}

/** Known React HOC wrapper names */
const KNOWN_HOCS = new Set(["memo", "forwardRef", "withRouter", "withTheme", "withStyles", "connect"]);

/** Check if a call expression is a known HOC call (memo, forwardRef, etc.) */
function isHocCallExpression(expr: ts.Expression): expr is ts.CallExpression {
  if (!ts.isCallExpression(expr)) return false;
  const callee = expr.expression;
  // Direct calls: memo(Component), forwardRef(Component)
  if (ts.isIdentifier(callee) && KNOWN_HOCS.has(callee.text)) return true;
  // Qualified calls: React.memo(Component), React.forwardRef(Component)
  if (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    ts.isIdentifier(callee.name) &&
    KNOWN_HOCS.has(callee.name.text)
  ) {
    return true;
  }
  return false;
}

/** Determine HOC discovery type from a call expression */
function hocDiscoveryType(expr: ts.CallExpression): ParsedComponent["discoveredVia"] {
  const callee = expr.expression;
  let name = "";
  if (ts.isIdentifier(callee)) name = callee.text;
  else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)) name = callee.name.text;
  if (name === "memo") return "memo";
  if (name === "forwardRef") return "forwardRef";
  return "hoc";
}

/**
 * Extract the props type name from a function's first parameter.
 * Handles both TypeReferenceNode and inline type literals.
 */
function extractPropsTypeName(
  func: ts.FunctionLikeDeclarationBase,
): string | undefined {
  const firstParam = func.parameters[0];
  if (!firstParam?.type) return undefined;

  if (ts.isTypeReferenceNode(firstParam.type) && ts.isIdentifier(firstParam.type.typeName)) {
    return firstParam.type.typeName.text;
  }

  // Inline type literal: ({ foo }: { foo: string }) => ...
  if (ts.isTypeLiteralNode(firstParam.type)) {
    return "__inline__";
  }

  return undefined;
}

function findExportedFunctionComponents(sourceFile: ts.SourceFile): ComponentSignature[] {
  const functionMap = new Map<string, ts.FunctionLikeDeclarationBase>();

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functionMap.set(statement.name.text, statement);
    }

    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) {
          continue;
        }
        if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)) {
          functionMap.set(declaration.name.text, declaration.initializer);
        }
      }
    }
  }

  const resolveFunctionFromExpression = (
    expression: ts.Expression,
  ): ts.FunctionLikeDeclarationBase | undefined => {
    if (ts.isParenthesizedExpression(expression)) {
      return resolveFunctionFromExpression(expression.expression);
    }
    if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
      return expression;
    }
    if (ts.isIdentifier(expression)) {
      return functionMap.get(expression.text);
    }
    if (ts.isCallExpression(expression)) {
      for (const arg of expression.arguments) {
        const resolved = resolveFunctionFromExpression(arg);
        if (resolved) return resolved;
      }
    }
    return undefined;
  };

  const components: ComponentSignature[] = [];

  for (const statement of sourceFile.statements) {
    // Exported function declaration: export function Foo(props: FooProps) { ... }
    // Also handles: export default function Foo(props: FooProps) { ... }
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      isExported(statement)
    ) {
      const firstParam = statement.parameters[0];
      if (
        firstParam?.type &&
        ts.isTypeReferenceNode(firstParam.type) &&
        ts.isIdentifier(firstParam.type.typeName)
      ) {
        components.push({
          exportName: statement.name.text,
          propsTypeName: firstParam.type.typeName.text,
          discoveredVia: "direct",
        });
      }
    }

    // Exported variable statement: export const Foo = ...
    if (
      ts.isVariableStatement(statement) &&
      isExported(statement)
    ) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.initializer &&
          (ts.isArrowFunction(declaration.initializer) ||
            ts.isFunctionExpression(declaration.initializer))
        ) {
          const firstParam = declaration.initializer.parameters[0];
          if (
            firstParam?.type &&
            ts.isTypeReferenceNode(firstParam.type) &&
            ts.isIdentifier(firstParam.type.typeName)
          ) {
            components.push({
              exportName: declaration.name.text,
              propsTypeName: firstParam.type.typeName.text,
              discoveredVia: "direct",
            });
          }
        }

        // HOC-wrapped: export const Foo = memo(function Foo(props: FooProps) { ... })
        // Also handles: React.memo, React.forwardRef, withRouter, etc.
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.initializer &&
          ts.isCallExpression(declaration.initializer)
        ) {
          const hocCall = declaration.initializer;
          const discoveredVia = isHocCallExpression(hocCall)
            ? hocDiscoveryType(hocCall)
            : undefined;

          const resolved = resolveFunctionFromExpression(hocCall);
          if (resolved) {
            const firstParam = resolved.parameters[0];
            if (
              firstParam?.type &&
              ts.isTypeReferenceNode(firstParam.type) &&
              ts.isIdentifier(firstParam.type.typeName)
            ) {
              components.push({
                exportName: declaration.name.text,
                propsTypeName: firstParam.type.typeName.text,
                discoveredVia: discoveredVia ?? "hoc",
              });
            }
          }
        }
      }
    }

    // Barrel re-exports: export { Foo } from './Foo'
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && statement.exportClause) {
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          const exportedName = element.name.text;
          const localName = element.propertyName?.text ?? exportedName;
          // Record barrel exports — the resolved component may be in another file
          // For now, check if we have it in the local function map
          const localFunc = functionMap.get(localName);
          if (localFunc) {
            const propsTypeName = extractPropsTypeName(localFunc);
            if (propsTypeName) {
              components.push({
                exportName: exportedName,
                propsTypeName,
                discoveredVia: "barrel-export",
              });
            }
          }
        }
      }
    }

    // Default export assignment: export default memo(Component)
    if (
      ts.isExportAssignment(statement) &&
      !statement.isExportEquals &&
      ts.isCallExpression(statement.expression)
    ) {
      const callExpr = statement.expression;
      const discoveredVia = isHocCallExpression(callExpr)
        ? hocDiscoveryType(callExpr)
        : "hoc";
      const resolved = resolveFunctionFromExpression(callExpr);
      if (resolved) {
        // Try to get the name from the function or from the HOC argument
        let exportName = "default";
        if (ts.isFunctionDeclaration(resolved) && resolved.name) {
          exportName = resolved.name.text;
        } else if (ts.isFunctionExpression(resolved) && resolved.name) {
          exportName = resolved.name.text;
        }

        const propsTypeName = extractPropsTypeName(resolved);
        if (propsTypeName) {
          components.push({
            exportName,
            propsTypeName,
            discoveredVia,
          });
        }
      }
    }
  }

  return components;
}

function detectVariantDrivers(propSchema: PropSchema): string[] {
  return Object.entries(propSchema)
    .filter(([, field]) => field.type === "enum" || field.type === "boolean")
    .map(([name]) => name);
}

/**
 * Parse a component file and return all exported function components
 * with their prop schemas. Handles function declarations, arrow functions,
 * function expressions, HOC wrappers (memo, forwardRef, withRouter),
 * and barrel re-exports.
 */
export function parseComponentFile(
  filePath: string,
  sourceText: string,
): ParsedComponent[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const components = findExportedFunctionComponents(sourceFile);

  return components.flatMap((component): ParsedComponent[] => {
    const warnings: string[] = [];
    const extractionWarnings: ExtractionWarning[] = [];

    // Handle inline type literals
    if (component.propsTypeName === "__inline__") {
      // Find inline type literal from the function's first parameter
      const inlinePropSchema = findInlinePropsType(sourceFile, component.exportName, warnings);
      if (inlinePropSchema) {
        const editableProps = Object.keys(inlinePropSchema);
        return [
          {
            componentId: component.exportName,
            exportName: component.exportName,
            propsTypeName: "(inline)",
            propSchema: inlinePropSchema,
            propSchemaStatus: "resolved",
            editableProps,
            variantDrivers: detectVariantDrivers(inlinePropSchema),
            requiredProps: editableProps.filter((name) => inlinePropSchema[name]?.required),
            optionalProps: editableProps.filter((name) => !inlinePropSchema[name]?.required),
            warnings,
            extractionWarnings,
            discoveredVia: component.discoveredVia,
          },
        ];
      }
    }

    const propSchema = findPropsType(sourceFile, component.propsTypeName, warnings);

    if (!propSchema) {
      const warningMsg = `Unsupported props type "${component.propsTypeName}". Only local interfaces and type literals are indexed.`;
      return [
        {
          componentId: component.exportName,
          exportName: component.exportName,
          propsTypeName: component.propsTypeName,
          propSchema: {},
          propSchemaStatus: "unresolved",
          editableProps: [],
          variantDrivers: [],
          requiredProps: [],
          optionalProps: [],
          warnings: [warningMsg],
          extractionWarnings: [{
            message: warningMsg,
            warningCategory: "unsupported-pattern",
          }],
          discoveredVia: component.discoveredVia,
        },
      ];
    }

    const editableProps = Object.keys(propSchema);

    return [
      {
        componentId: component.exportName,
        exportName: component.exportName,
        propsTypeName: component.propsTypeName,
        propSchema,
        propSchemaStatus: "resolved",
        editableProps,
        variantDrivers: detectVariantDrivers(propSchema),
        requiredProps: editableProps.filter((name) => propSchema[name]?.required),
        optionalProps: editableProps.filter((name) => !propSchema[name]?.required),
        warnings,
        extractionWarnings,
        discoveredVia: component.discoveredVia,
      },
    ];
  });
}

/** Find inline type literal in a function's first parameter */
function findInlinePropsType(
  sourceFile: ts.SourceFile,
  componentName: string,
  warnings: string[],
): PropSchema | undefined {
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === componentName) {
      const firstParam = statement.parameters[0];
      if (firstParam?.type && ts.isTypeLiteralNode(firstParam.type)) {
        return getPropSchemaFromMembers(firstParam.type.members, warnings);
      }
    }
    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || decl.name.text !== componentName) continue;
        const init = decl.initializer;
        if (!init) continue;
        const func = ts.isArrowFunction(init) || ts.isFunctionExpression(init) ? init : undefined;
        if (func) {
          const firstParam = func.parameters[0];
          if (firstParam?.type && ts.isTypeLiteralNode(firstParam.type)) {
            return getPropSchemaFromMembers(firstParam.type.members, warnings);
          }
        }
      }
    }
  }
  return undefined;
}

/**
 * Convenience wrapper for single-component parsing (CLI use case).
 * Returns the first exported component found, or throws.
 */
export function parseComponentProps(
  filePath: string,
  sourceText: string,
): ParsedComponent {
  const results = parseComponentFile(filePath, sourceText);

  if (results.length === 0) {
    throw new Error(
      "No exported function components found. The parser supports function declarations and arrow function variable declarations with typed props.",
    );
  }

  return results[0];
}
