import ts from "typescript";
import type { DiscoveredComponent, StyleSignal } from "../types.js";

interface ComponentSignature {
  exportName: string;
  exportKind: "default" | "named";
  propsTypeName: string;
}

function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(
    modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function hasDefaultExport(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(
    modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
  );
}

function extractPropsTypeName(param: ts.ParameterDeclaration): string | undefined {
  if (
    param.type &&
    ts.isTypeReferenceNode(param.type) &&
    ts.isIdentifier(param.type.typeName)
  ) {
    return param.type.typeName.text;
  }
  // Handle inline destructured types
  if (param.type && ts.isTypeLiteralNode(param.type)) {
    return "__InlineProps";
  }
  return undefined;
}

function findComponents(sourceFile: ts.SourceFile): ComponentSignature[] {
  const components: ComponentSignature[] = [];
  let defaultExportName: string | undefined;

  for (const statement of sourceFile.statements) {
    // export function ComponentName(props: PropsType)
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      isExported(statement)
    ) {
      const firstParam = statement.parameters[0];
      const propsTypeName = firstParam ? extractPropsTypeName(firstParam) : undefined;
      if (propsTypeName) {
        components.push({
          exportName: statement.name.text,
          exportKind: hasDefaultExport(statement) ? "default" : "named",
          propsTypeName,
        });
      }
    }

    // export const ComponentName = (props: PropsType) => { ... }
    if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.initializer
        ) {
          const init = unwrapHigherOrderComponent(declaration.initializer);
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
            const firstParam = init.parameters[0];
            const propsTypeName = firstParam ? extractPropsTypeName(firstParam) : undefined;
            if (propsTypeName) {
              components.push({
                exportName: declaration.name.text,
                exportKind: "named",
                propsTypeName,
              });
            }
          }
        }
      }
    }

    // export default ComponentName
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
      defaultExportName = statement.expression.text;
    }
  }

  // Mark any component that matches a `export default X` as default export
  if (defaultExportName) {
    for (const comp of components) {
      if (comp.exportName === defaultExportName) {
        comp.exportKind = "default";
      }
    }
  }

  return components;
}

/**
 * Unwrap React.memo, React.forwardRef, and similar higher-order wrappers
 * to get at the inner function expression.
 */
function unwrapHigherOrderComponent(node: ts.Expression): ts.Expression {
  if (ts.isCallExpression(node) && node.arguments.length > 0) {
    const callee = node.expression;
    // memo(Component), forwardRef(Component)
    if (ts.isIdentifier(callee)) {
      const name = callee.text;
      if (name === "memo" || name === "forwardRef") {
        return unwrapHigherOrderComponent(node.arguments[0]);
      }
    }
    // React.memo(Component), React.forwardRef(Component)
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "React"
    ) {
      const prop = callee.name.text;
      if (prop === "memo" || prop === "forwardRef") {
        return unwrapHigherOrderComponent(node.arguments[0]);
      }
    }
  }
  return node;
}

function detectStyleSignals(sourceText: string): StyleSignal[] {
  const signals: StyleSignal[] = [];

  if (/\bstyle\s*=\s*\{/.test(sourceText)) {
    signals.push("inline-style");
  }
  if (/\bclassName\s*=/.test(sourceText)) {
    // Distinguish utility classes from CSS modules
    if (/\bstyles\.\w+/.test(sourceText) || /\bimport\s+\w+\s+from\s+['"][^'"]+\.module\./.test(sourceText)) {
      signals.push("css-modules");
    } else {
      signals.push("utility-classes");
    }
  }
  if (/\bstyled\.\w+/.test(sourceText) || /\bstyled\(/.test(sourceText)) {
    signals.push("styled-components");
  }
  if (/\bcss\`/.test(sourceText) || /\bimport.*from\s+['"]@emotion/.test(sourceText)) {
    signals.push("emotion");
  }
  if (/\bft-design-system\b/.test(sourceText) || /\bdesign-system\b/.test(sourceText)) {
    signals.push("design-system");
  }

  return signals.length > 0 ? signals : ["unknown"];
}

function detectProviderRisk(sourceText: string, exportName: string): boolean {
  if (/Provider$/.test(exportName)) return true;
  if (/\bcreateContext\b/.test(sourceText) && /\bProvider\b/.test(sourceText)) return true;
  return false;
}

export function canHandleReact(filePath: string, sourceText: string): boolean {
  if (!filePath.endsWith(".tsx") && !filePath.endsWith(".ts")) return false;
  // Must have JSX or React imports
  if (
    sourceText.includes("React") ||
    sourceText.includes("jsx") ||
    sourceText.includes("from 'react'") ||
    sourceText.includes('from "react"') ||
    filePath.endsWith(".tsx")
  ) {
    return true;
  }
  return false;
}

export function discoverReactComponents(
  workspaceRoot: string,
  files: Array<{ filePath: string; sourceText: string }>,
): DiscoveredComponent[] {
  const components: DiscoveredComponent[] = [];

  for (const { filePath, sourceText } of files) {
    if (!canHandleReact(filePath, sourceText)) continue;

    const sourceFile = ts.createSourceFile(
      filePath,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    const sigs = findComponents(sourceFile);
    const styleSignals = detectStyleSignals(sourceText);

    for (const sig of sigs) {
      // Only uppercase-starting names are components
      if (!sig.exportName[0] || sig.exportName[0] !== sig.exportName[0].toUpperCase()) {
        continue;
      }

      components.push({
        componentId: sig.exportName,
        exportName: sig.exportName,
        filePath,
        framework: "react",
        exportKind: sig.exportKind,
        propsTypeName: sig.propsTypeName,
        styleSignals,
        providerRisk: detectProviderRisk(sourceText, sig.exportName),
        previewability: "needs-config",
      });
    }
  }

  return components;
}
