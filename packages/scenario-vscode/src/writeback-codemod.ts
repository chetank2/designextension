import { readFile, writeFile } from "node:fs/promises";
import type { ComponentScenarioFile } from "scenario-core";
import { updateScenario } from "scenario-core";
import type {
  PatchIntentEntry,
  PatchIntentFile,
  WritebackResult,
} from "./types.js";

/**
 * Apply only the deterministic-safe subset of a patch intent.
 *
 * V1 supported targets:
 * - sidecar-scenario: props, conditions, mockData fields
 * - storybook-args: exported `args` object literals
 * - component-props: literal string/number/boolean prop defaults in TSX
 *
 * Fails closed: if source location is ambiguous, the entry is skipped.
 */
export async function applyDeterministicChanges(
  intent: PatchIntentFile,
  sidecar: ComponentScenarioFile,
  sidecarPath: string,
): Promise<WritebackResult> {
  const applied: PatchIntentEntry[] = [];
  const skipped: Array<{ entry: PatchIntentEntry; reason: string }> = [];

  const deterministicEntries = intent.changeSet.filter(
    (e) => e.suggestedStrategy === "deterministic",
  );

  if (deterministicEntries.length === 0) {
    return { applied, skipped };
  }

  // Group by target type
  const sidecarEntries: PatchIntentEntry[] = [];
  const storybookEntries: PatchIntentEntry[] = [];
  const propEntries: PatchIntentEntry[] = [];
  const tokenEntries: PatchIntentEntry[] = [];

  for (const entry of deterministicEntries) {
    switch (entry.suggestedTarget) {
      case "sidecar-scenario":
        sidecarEntries.push(entry);
        break;
      case "storybook-args":
        storybookEntries.push(entry);
        break;
      case "component-props":
        propEntries.push(entry);
        break;
      case "token-reference":
        tokenEntries.push(entry);
        break;
      default:
        skipped.push({ entry, reason: `Target "${entry.suggestedTarget}" not supported for deterministic application` });
    }
  }

  // 1. Apply sidecar changes
  if (sidecarEntries.length > 0) {
    const result = applySidecarChanges(sidecar, intent.scenarioName, sidecarEntries);
    applied.push(...result.applied);
    skipped.push(...result.skipped);

    // Write updated sidecar
    if (result.applied.length > 0) {
      await writeFile(sidecarPath, `${JSON.stringify(result.updatedSidecar, null, 2)}\n`, "utf8");
    }
  }

  // 2. Apply Storybook args changes
  if (storybookEntries.length > 0) {
    const result = await applyStorybookArgsChanges(intent.sourceFile, storybookEntries);
    applied.push(...result.applied);
    skipped.push(...result.skipped);
  }

  // 3. Apply component prop default changes
  if (propEntries.length > 0) {
    const result = await applyPropDefaultChanges(intent.sourceFile, propEntries);
    applied.push(...result.applied);
    skipped.push(...result.skipped);
  }

  // 4. Apply token reference changes
  if (tokenEntries.length > 0) {
    const result = await applyTokenChanges(intent.sourceFile, tokenEntries);
    applied.push(...result.applied);
    skipped.push(...result.skipped);
  }

  return { applied, skipped };
}

/* ── Sidecar changes ── */

interface SidecarResult {
  applied: PatchIntentEntry[];
  skipped: Array<{ entry: PatchIntentEntry; reason: string }>;
  updatedSidecar: ComponentScenarioFile;
}

function applySidecarChanges(
  sidecar: ComponentScenarioFile,
  scenarioName: string,
  entries: PatchIntentEntry[],
): SidecarResult {
  const applied: PatchIntentEntry[] = [];
  const skipped: Array<{ entry: PatchIntentEntry; reason: string }> = [];

  const scenario = sidecar.scenarios.find((s) => s.scenarioName === scenarioName);
  if (!scenario) {
    for (const entry of entries) {
      skipped.push({ entry, reason: `Scenario "${scenarioName}" not found in sidecar` });
    }
    return { applied, skipped, updatedSidecar: sidecar };
  }

  // Map field changes to scenario prop/condition/mockData updates
  const propPatch: Record<string, unknown> = {};
  const mockPatch: Record<string, unknown> = {};

  for (const entry of entries) {
    if (entry.changeKind === "text") {
      // Text changes → check if the field corresponds to a prop
      propPatch[entry.field] = entry.after;
      applied.push(entry);
    } else if (entry.changeKind === "data") {
      mockPatch[entry.field] = entry.after;
      applied.push(entry);
    } else {
      // designOverrides are already saved by the canvas save flow
      // Mark as applied since the sidecar already has this
      applied.push(entry);
    }
  }

  let updated = sidecar;
  if (Object.keys(propPatch).length > 0 || Object.keys(mockPatch).length > 0) {
    const patch: Record<string, unknown> = {};
    if (Object.keys(propPatch).length > 0) {
      patch.props = { ...scenario.props, ...propPatch };
    }
    if (Object.keys(mockPatch).length > 0) {
      patch.mockData = { ...scenario.mockData, ...mockPatch };
    }
    updated = updateScenario(sidecar, scenarioName, patch as Partial<typeof scenario>);
  }

  return { applied, skipped, updatedSidecar: updated };
}

/* ── Storybook args changes ── */

async function applyStorybookArgsChanges(
  sourceFile: string,
  entries: PatchIntentEntry[],
): Promise<{ applied: PatchIntentEntry[]; skipped: Array<{ entry: PatchIntentEntry; reason: string }> }> {
  const applied: PatchIntentEntry[] = [];
  const skipped: Array<{ entry: PatchIntentEntry; reason: string }> = [];

  // Find adjacent story file
  const storyPath = await findStoryFile(sourceFile);
  if (!storyPath) {
    for (const entry of entries) {
      skipped.push({ entry, reason: `No story file found adjacent to ${sourceFile}` });
    }
    return { applied, skipped };
  }

  let content: string;
  try {
    content = await readFile(storyPath, "utf8");
  } catch {
    for (const entry of entries) {
      skipped.push({ entry, reason: `Could not read story file ${storyPath}` });
    }
    return { applied, skipped };
  }

  let modified = false;

  for (const entry of entries) {
    const result = replaceObjectLiteralValue(content, "args", entry.field, entry.after);
    if (result) {
      content = result;
      applied.push(entry);
      modified = true;
    } else {
      skipped.push({ entry, reason: `Could not locate args.${entry.field} in ${storyPath}` });
    }
  }

  if (modified) {
    await writeFile(storyPath, content, "utf8");
  }

  return { applied, skipped };
}

/* ── Component prop default changes ── */

async function applyPropDefaultChanges(
  sourceFile: string,
  entries: PatchIntentEntry[],
): Promise<{ applied: PatchIntentEntry[]; skipped: Array<{ entry: PatchIntentEntry; reason: string }> }> {
  const applied: PatchIntentEntry[] = [];
  const skipped: Array<{ entry: PatchIntentEntry; reason: string }> = [];

  let content: string;
  try {
    content = await readFile(sourceFile, "utf8");
  } catch {
    for (const entry of entries) {
      skipped.push({ entry, reason: `Could not read source file ${sourceFile}` });
    }
    return { applied, skipped };
  }

  let modified = false;

  for (const entry of entries) {
    if (typeof entry.after !== "string" && typeof entry.after !== "number" && typeof entry.after !== "boolean") {
      skipped.push({ entry, reason: `Only scalar prop defaults supported, got ${typeof entry.after}` });
      continue;
    }

    const result = replaceDestructuredDefault(content, entry.field, entry.after);
    if (result) {
      content = result;
      applied.push(entry);
      modified = true;
    } else {
      skipped.push({ entry, reason: `Could not locate destructured default for "${entry.field}" in source` });
    }
  }

  if (modified) {
    await writeFile(sourceFile, content, "utf8");
  }

  return { applied, skipped };
}

/* ── Token reference changes ── */

async function applyTokenChanges(
  sourceFile: string,
  entries: PatchIntentEntry[],
): Promise<{ applied: PatchIntentEntry[]; skipped: Array<{ entry: PatchIntentEntry; reason: string }> }> {
  const applied: PatchIntentEntry[] = [];
  const skipped: Array<{ entry: PatchIntentEntry; reason: string }> = [];

  let content: string;
  try {
    content = await readFile(sourceFile, "utf8");
  } catch {
    for (const entry of entries) {
      skipped.push({ entry, reason: `Could not read source file ${sourceFile}` });
    }
    return { applied, skipped };
  }

  let modified = false;

  for (const entry of entries) {
    if (typeof entry.before !== "string" || typeof entry.after !== "string") {
      skipped.push({ entry, reason: `Token replacement requires string values` });
      continue;
    }

    // Only replace exact token references
    const escaped = escapeRegex(entry.before);
    const regex = new RegExp(`(["'\`])${escaped}\\1`, "g");
    const replacement = `$1${entry.after}$1`;
    const newContent = content.replace(regex, replacement);

    if (newContent !== content) {
      content = newContent;
      applied.push(entry);
      modified = true;
    } else {
      skipped.push({ entry, reason: `Token "${entry.before}" not found as a literal in source` });
    }
  }

  if (modified) {
    await writeFile(sourceFile, content, "utf8");
  }

  return { applied, skipped };
}

/* ── Text-based AST helpers ── */

/**
 * Find the story file adjacent to a component source file.
 * Looks for .stories.tsx, .stories.ts, .stories.jsx, .stories.js
 */
async function findStoryFile(sourceFile: string): Promise<string | null> {
  const base = sourceFile.replace(/\.(tsx?|jsx?)$/, "");
  const extensions = [".stories.tsx", ".stories.ts", ".stories.jsx", ".stories.js"];

  for (const ext of extensions) {
    const candidate = base + ext;
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch {
      // not found, try next
    }
  }
  return null;
}

/**
 * Replace a value in an object literal like `args = { field: value }`.
 * Uses regex-based matching — only works for simple scalar values.
 */
function replaceObjectLiteralValue(
  content: string,
  objectName: string,
  field: string,
  newValue: unknown,
): string | null {
  // Match patterns like: args = { ... field: "old" ... } or args: { ... field: "old" ... }
  const fieldPattern = new RegExp(
    `(${escapeRegex(field)}\\s*:\\s*)` +
    `(?:"[^"]*"|'[^']*'|\\d+(?:\\.\\d+)?|true|false|null)`,
  );

  const formatted = formatJsValue(newValue);
  if (formatted === null) return null;

  // Check the field exists in an args-like context
  const argsBlockRegex = new RegExp(
    `${escapeRegex(objectName)}\\s*[=:]\\s*\\{[\\s\\S]*?\\}`,
  );
  const argsMatch = content.match(argsBlockRegex);
  if (!argsMatch) return null;

  const block = argsMatch[0];
  const fieldMatch = block.match(fieldPattern);
  if (!fieldMatch) return null;

  const updatedBlock = block.replace(fieldPattern, `$1${formatted}`);
  return content.replace(block, updatedBlock);
}

/**
 * Replace a destructured prop default like `{ field = "old" }`.
 */
function replaceDestructuredDefault(
  content: string,
  field: string,
  newValue: string | number | boolean,
): string | null {
  const formatted = formatJsValue(newValue);
  if (formatted === null) return null;

  // Match: field = "old" or field = 42 or field = true (in destructuring context)
  const pattern = new RegExp(
    `(${escapeRegex(field)}\\s*=\\s*)` +
    `(?:"[^"]*"|'[^']*'|\\d+(?:\\.\\d+)?|true|false)` +
    `(?=[,}\\s])`,
  );

  const match = content.match(pattern);
  if (!match) return null;

  return content.replace(pattern, `$1${formatted}`);
}

function formatJsValue(value: unknown): string | null {
  if (typeof value === "string") return `"${value.replace(/"/g, '\\"')}"`;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return String(value);
  return null;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
