import type { PatchIntentFile, PatchIntentEntry } from "./types.js";

/**
 * Generate a human-readable implementation brief from a patch-intent file.
 * Designed to be copied directly into Codex/Claude for LLM-assisted code changes.
 */
export function generateWritebackBrief(intent: PatchIntentFile): string {
  const sections: string[] = [];

  // Header
  sections.push(`# Change Brief: ${intent.componentId} — ${intent.scenarioName}`);
  sections.push("");
  sections.push(`**Source file:** \`${intent.sourceFile}\``);
  sections.push(`**Sidecar:** \`${intent.sidecarPath}\``);
  sections.push(`**Generated:** ${intent.generatedAt}`);
  sections.push("");

  // Summary
  const byKind = groupBy(intent.changeSet, (e) => e.changeKind);
  sections.push("## Summary");
  sections.push("");
  for (const [kind, entries] of Object.entries(byKind)) {
    sections.push(`- **${kind}**: ${entries.length} change${entries.length > 1 ? "s" : ""}`);
  }
  sections.push("");

  // Detailed changes
  sections.push("## Changes");
  sections.push("");

  for (const entry of intent.changeSet) {
    sections.push(`### ${entry.nodeId} — \`${entry.field}\``);
    sections.push("");
    sections.push(`- **Kind:** ${entry.changeKind}`);
    sections.push(`- **Before:** ${formatValue(entry.before)}`);
    sections.push(`- **After:** ${formatValue(entry.after)}`);
    sections.push(`- **Suggested target:** ${entry.suggestedTarget}`);
    sections.push(`- **Strategy:** ${entry.suggestedStrategy}`);
    sections.push(`- **Confidence:** ${entry.confidence}`);
    sections.push(`- **Reason:** ${entry.reason}`);
    if (entry.safetyLabel) {
      sections.push(`- **Safety:** ${entry.safetyLabel}`);
    }
    sections.push("");
  }

  // Suggested implementation approach
  const deterministicEntries = intent.changeSet.filter((e) => e.suggestedStrategy === "deterministic");
  const llmEntries = intent.changeSet.filter((e) => e.suggestedStrategy === "llm-recommended");
  const manualEntries = intent.changeSet.filter((e) => e.suggestedStrategy === "manual-review");

  sections.push("## Suggested Approach");
  sections.push("");

  if (deterministicEntries.length > 0) {
    sections.push(`### Auto-applicable (${deterministicEntries.length})`);
    sections.push("These changes can be applied deterministically via codemods:");
    sections.push("");
    for (const e of deterministicEntries) {
      sections.push(`- \`${e.nodeId}.${e.field}\`: ${e.suggestedTarget}`);
    }
    sections.push("");
  }

  if (llmEntries.length > 0) {
    sections.push(`### LLM-recommended (${llmEntries.length})`);
    sections.push("These changes need code analysis to determine the right edit location:");
    sections.push("");
    for (const e of llmEntries) {
      sections.push(`- \`${e.nodeId}.${e.field}\`: ${formatValue(e.before)} → ${formatValue(e.after)}`);
      sections.push(`  - Target: ${e.suggestedTarget} — ${e.reason}`);
    }
    sections.push("");
  }

  if (manualEntries.length > 0) {
    sections.push(`### Manual review (${manualEntries.length})`);
    sections.push("These changes are complex and should be reviewed by a developer:");
    sections.push("");
    for (const e of manualEntries) {
      sections.push(`- \`${e.nodeId}.${e.field}\`: ${e.reason}`);
    }
    sections.push("");
  }

  // Files to edit
  sections.push("## Files to Edit");
  sections.push("");
  sections.push(`- \`${intent.sourceFile}\` — primary component source`);
  sections.push(`- \`${intent.sidecarPath}\` — scenario sidecar (designOverrides already saved)`);

  const targets = new Set(intent.changeSet.map((e) => e.suggestedTarget));
  if (targets.has("storybook-args")) {
    sections.push(`- Look for \`*.stories.tsx\` or \`*.stories.ts\` adjacent to \`${intent.sourceFile}\``);
  }
  if (targets.has("token-reference")) {
    sections.push(`- Check CSS/SCSS files for token definitions`);
  }
  sections.push("");

  // Constraints
  sections.push("## Constraints");
  sections.push("");
  sections.push("- Preserve existing component behavior and public API.");
  sections.push("- Prefer updating existing tokens/classes over hardcoded inline styles.");
  sections.push("- Make conservative, minimal code changes.");
  sections.push("- Do not restructure JSX tree or refactor layout logic.");
  sections.push("- If a change maps to a prop default, update the default value, not the prop type.");
  sections.push("- Keep adjacent scenarios safe — changes should only affect the targeted variant.");
  sections.push("");

  return sections.join("\n");
}

/* ── Helpers ── */

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "`null`";
  if (typeof value === "string") return `\`${value}\``;
  if (typeof value === "number" || typeof value === "boolean") return `\`${String(value)}\``;
  return `\`${JSON.stringify(value)}\``;
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Record<string, T[]> {
  const result: Record<string, T[]> = {};
  for (const item of items) {
    const key = keyFn(item);
    (result[key] ??= []).push(item);
  }
  return result;
}
