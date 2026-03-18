import type { UISchemaDocument, UISchemaNode } from "./types.js";

function validateNode(
  node: UISchemaNode,
  path: string,
  issues: string[],
): void {
  if (!node.id) {
    issues.push(`${path}: node id is required.`);
  }

  if (node.type === "text" && typeof node.text !== "string") {
    issues.push(`${path}: text nodes require a string text value.`);
  }

  if (node.type === "frame") {
    if (!Array.isArray(node.children)) {
      issues.push(`${path}: frame nodes require a children array.`);
      return;
    }

    node.children.forEach((child, index) => {
      validateNode(child, `${path}.children[${index}]`, issues);
    });
  }
}

export function validateUISchemaDocument(document: UISchemaDocument): string[] {
  const issues: string[] = [];

  if (document.version !== "0.1") {
    issues.push("document.version must be \"0.1\".");
  }

  if (!document.componentId) {
    issues.push("document.componentId is required.");
  }

  if (!document.sourceFile) {
    issues.push("document.sourceFile is required.");
  }

  if (!document.scenarioName) {
    issues.push("document.scenarioName is required.");
  }

  validateNode(document.root, "root", issues);

  return issues;
}
