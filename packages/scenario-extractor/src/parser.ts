/**
 * Unified component parser — discovers exported React function components
 * and extracts prop schemas from their TypeScript type annotations.
 *
 * Merged from:
 *   - packages/scenario-vscode/src/parser.ts (multi-component, arrow functions)
 *   - packages/scenario-cli/src/utils/ts-parser.ts (single-component, simpler) [deleted]
 */

import ts from "typescript";
import path from "node:path";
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

/** Type-reference names that represent React renderable content (not data objects). */
const REACT_NODE_TYPES = new Set([
  "ReactNode", "ReactElement", "JSXElement", "Element",
]);

/** Qualified names (e.g. React.ReactNode) that represent renderable content. */
function isQualifiedNodeType(typeNode: ts.TypeReferenceNode): boolean {
  const { typeName } = typeNode;
  if (ts.isQualifiedName(typeName)) {
    const right = typeName.right.text;
    return REACT_NODE_TYPES.has(right);
  }
  return false;
}

function inferSchemaField(
  typeNode: ts.TypeNode | undefined,
): PropSchemaField | undefined {
  if (!typeNode) {
    return { type: "unknown" };
  }

  if (ts.isUnionTypeNode(typeNode)) {
    // Check if the union contains a ReactNode-like type (e.g. ReactNode | null)
    const hasNodeType = typeNode.types.some(
      (t) =>
        (ts.isTypeReferenceNode(t) &&
          ((ts.isIdentifier(t.typeName) && REACT_NODE_TYPES.has(t.typeName.text)) ||
            isQualifiedNodeType(t))) ||
        ts.isJsxElement(t as unknown as ts.Node),
    );
    if (hasNodeType) {
      return { type: "node" };
    }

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

  // Function types: () => void, (args) => ReturnType
  if (ts.isFunctionTypeNode(typeNode)) {
    return { type: "function" };
  }

  // Type references: ReactNode, JSX.Element, React.ReactNode, etc.
  if (ts.isTypeReferenceNode(typeNode)) {
    const { typeName } = typeNode;

    if (ts.isIdentifier(typeName)) {
      if (REACT_NODE_TYPES.has(typeName.text)) {
        return { type: "node" };
      }
      // MouseEventHandler, ChangeEventHandler, etc.
      if (typeName.text.endsWith("EventHandler") || typeName.text.endsWith("Handler")) {
        return { type: "function" };
      }
    }

    if (isQualifiedNodeType(typeNode)) {
      return { type: "node" };
    }

    // React.MouseEventHandler, etc.
    if (
      ts.isQualifiedName(typeName) &&
      ts.isIdentifier(typeName.right) &&
      (typeName.right.text.endsWith("EventHandler") || typeName.right.text.endsWith("Handler"))
    ) {
      return { type: "function" };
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

/* ── Type-checker-based prop resolution ── */

/**
 * Map a TypeScript type (from the checker) to a PropSchemaField.
 * This is much more accurate than AST-only `inferSchemaField` because
 * it resolves imported types, type aliases, generics, and intersections.
 */
function inferSchemaFieldFromCheckerType(
  checker: ts.TypeChecker,
  type: ts.Type,
): PropSchemaField {
  // Unwrap union types
  if (type.isUnion()) {
    const members = type.types.filter(
      (t) => !(t.flags & ts.TypeFlags.Null) && !(t.flags & ts.TypeFlags.Undefined),
    );

    // Check for ReactNode-like in union
    for (const member of type.types) {
      const name = checker.typeToString(member);
      if (REACT_NODE_TYPES.has(name) || name === "React.ReactNode" || name === "React.ReactElement") {
        return { type: "node" };
      }
    }

    // String literal union → enum
    const literals = members
      .filter((t) => t.isStringLiteral())
      .map((t) => (t as ts.StringLiteralType).value);
    if (literals.length > 0 && literals.length === members.length) {
      return { type: "enum", values: literals };
    }

    // Single remaining non-null type → recurse
    if (members.length === 1) {
      return inferSchemaFieldFromCheckerType(checker, members[0]);
    }
  }

  const flags = type.flags;

  if (flags & ts.TypeFlags.String || flags & ts.TypeFlags.StringLiteral) {
    return { type: "string" };
  }
  if (flags & ts.TypeFlags.Number || flags & ts.TypeFlags.NumberLiteral) {
    return { type: "number" };
  }
  if (flags & ts.TypeFlags.Boolean || flags & ts.TypeFlags.BooleanLiteral) {
    return { type: "boolean" };
  }

  // Check for function (call signatures)
  const callSignatures = type.getCallSignatures();
  if (callSignatures.length > 0) {
    return { type: "function" };
  }

  // Check type name for ReactNode-like
  const typeName = checker.typeToString(type);
  if (REACT_NODE_TYPES.has(typeName) || typeName.startsWith("React.ReactNode") || typeName.startsWith("React.ReactElement")) {
    return { type: "node" };
  }
  if (typeName.endsWith("EventHandler") || typeName.endsWith("Handler")) {
    return { type: "function" };
  }

  // Array check
  if (checker.isArrayType(type)) {
    return { type: "array" };
  }

  // Object (has properties, no call signatures)
  if (type.flags & ts.TypeFlags.Object) {
    const objectType = type as ts.ObjectType;
    if (objectType.objectFlags & ts.ObjectFlags.Interface ||
        objectType.objectFlags & ts.ObjectFlags.Anonymous ||
        objectType.objectFlags & ts.ObjectFlags.Reference) {
      // Exclude array-like and function-like
      if (!checker.isArrayType(type) && callSignatures.length === 0) {
        return { type: "object" };
      }
    }
  }

  return { type: "unknown" };
}

/**
 * Resolve prop schema using the TypeScript type checker.
 * This follows imports, resolves type aliases, and handles generics.
 */
function resolvePropsWithChecker(
  checker: ts.TypeChecker,
  sourceFile: ts.SourceFile,
  propsTypeName: string,
): PropSchema | undefined {
  // Find the props type symbol in the source file
  for (const statement of sourceFile.statements) {
    let symbol: ts.Symbol | undefined;

    if (ts.isInterfaceDeclaration(statement) && statement.name.text === propsTypeName) {
      symbol = checker.getSymbolAtLocation(statement.name);
    } else if (ts.isTypeAliasDeclaration(statement) && statement.name.text === propsTypeName) {
      symbol = checker.getSymbolAtLocation(statement.name);
    }

    if (symbol) {
      const type = checker.getDeclaredTypeOfSymbol(symbol);
      const properties = checker.getPropertiesOfType(type);
      const schema: PropSchema = {};

      for (const prop of properties) {
        const propType = checker.getTypeOfSymbol(prop);
        const declaration = prop.valueDeclaration ?? prop.declarations?.[0];
        const isOptional = Boolean(
          declaration && ts.isPropertySignature(declaration) && declaration.questionToken,
        );

        schema[prop.name] = {
          ...inferSchemaFieldFromCheckerType(checker, propType),
          required: !isOptional,
        };
      }

      return Object.keys(schema).length > 0 ? schema : undefined;
    }
  }

  // Try to find imported type - search for import statement
  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings)
    ) {
      for (const specifier of statement.importClause.namedBindings.elements) {
        if (specifier.name.text === propsTypeName) {
          const symbol = checker.getSymbolAtLocation(specifier.name);
          if (symbol) {
            const resolved = checker.getAliasedSymbol(symbol);
            const type = checker.getDeclaredTypeOfSymbol(resolved);
            const properties = checker.getPropertiesOfType(type);
            const schema: PropSchema = {};

            for (const prop of properties) {
              const propType = checker.getTypeOfSymbol(prop);
              const declaration = prop.valueDeclaration ?? prop.declarations?.[0];
              const isOptional = Boolean(
                declaration && ts.isPropertySignature(declaration) && declaration.questionToken,
              );

              schema[prop.name] = {
                ...inferSchemaFieldFromCheckerType(checker, propType),
                required: !isOptional,
              };
            }

            return Object.keys(schema).length > 0 ? schema : undefined;
          }
        }
      }
    }
  }

  return undefined;
}

/**
 * Pre-built TypeScript program + checker for batch parsing.
 * Create once per workspace scan via `createProjectTypeChecker`,
 * then pass to `parseComponentFileWithProgram` for each file.
 */
export interface ProjectTypeChecker {
  program: ts.Program;
  checker: ts.TypeChecker;
}

/**
 * Create a TypeScript program for the given project root.
 * This is expensive — call once per scan, not per file.
 * Returns undefined if tsconfig.json is not found or program creation fails.
 */
export function createProjectTypeChecker(projectRoot: string): ProjectTypeChecker | undefined {
  try {
    const tsconfigPath = ts.findConfigFile(projectRoot, ts.sys.fileExists, "tsconfig.json");
    if (!tsconfigPath) return undefined;

    const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsedConfig = ts.parseJsonConfigFileContent(
      configFile.config,
      ts.sys,
      path.dirname(tsconfigPath),
    );
    const program = ts.createProgram(parsedConfig.fileNames, {
      ...parsedConfig.options,
      noEmit: true,
    });
    return { program, checker: program.getTypeChecker() };
  } catch {
    return undefined;
  }
}

/**
 * Parse a component file using a TypeScript program for full type resolution.
 * Falls back to single-file parsing if program creation fails.
 *
 * @param filePath Absolute path to the component file
 * @param sourceText Source text of the component file
 * @param projectRootOrChecker Workspace root directory OR a pre-built ProjectTypeChecker
 */
export function parseComponentFileWithProgram(
  filePath: string,
  sourceText: string,
  projectRootOrChecker: string | ProjectTypeChecker,
): ParsedComponent[] {
  // First, do the AST-only parse to discover components and get basic schemas
  const baseResults = parseComponentFile(filePath, sourceText);

  // Resolve or create checker
  let program: ts.Program | undefined;
  let checker: ts.TypeChecker | undefined;

  if (typeof projectRootOrChecker === "string") {
    const result = createProjectTypeChecker(projectRootOrChecker);
    if (result) {
      program = result.program;
      checker = result.checker;
    }
  } else {
    program = projectRootOrChecker.program;
    checker = projectRootOrChecker.checker;
  }

  if (!checker || !program) {
    return baseResults;
  }

  // Get the source file from the program (with resolved modules)
  const programSourceFile = program.getSourceFile(filePath);
  if (!programSourceFile) {
    return baseResults;
  }

  // Enhance each component's propSchema with type-checker resolution
  return baseResults.map((component) => {
    if (component.propSchemaStatus === "resolved" && Object.keys(component.propSchema).length > 0) {
      // Already resolved from local types — but enhance individual fields
      // that are "unknown" by re-resolving with the checker
      const enhancedSchema = resolvePropsWithChecker(
        checker,
        programSourceFile,
        component.propsTypeName,
      );
      if (enhancedSchema) {
        const merged: PropSchema = {};
        for (const [name, field] of Object.entries(component.propSchema)) {
          const enhanced = enhancedSchema[name];
          if (enhanced && (field.type === "unknown" || enhanced.type !== "unknown")) {
            merged[name] = { ...enhanced, required: field.required };
          } else {
            merged[name] = field;
          }
        }
        return {
          ...component,
          propSchema: merged,
          editableProps: Object.keys(merged),
          variantDrivers: detectVariantDrivers(merged),
          requiredProps: Object.keys(merged).filter((n) => merged[n]?.required),
          optionalProps: Object.keys(merged).filter((n) => !merged[n]?.required),
        };
      }
    }

    if (component.propSchemaStatus === "unresolved") {
      // Props type was imported — try to resolve with checker
      const resolvedSchema = resolvePropsWithChecker(
        checker,
        programSourceFile,
        component.propsTypeName,
      );
      if (resolvedSchema) {
        return {
          ...component,
          propSchema: resolvedSchema,
          propSchemaStatus: "resolved" as const,
          editableProps: Object.keys(resolvedSchema),
          variantDrivers: detectVariantDrivers(resolvedSchema),
          requiredProps: Object.keys(resolvedSchema).filter((n) => resolvedSchema[n]?.required),
          optionalProps: Object.keys(resolvedSchema).filter((n) => !resolvedSchema[n]?.required),
          warnings: [],
          extractionWarnings: [],
        };
      }
    }

    return component;
  });
}
