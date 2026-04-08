import type { PatchIntentEntry, WritebackTarget } from "./types.js";

export interface WritebackSafetyResult {
  safe: boolean;
  requiresReview: boolean;
  advisory: boolean;
  label: string;
  reasons: string[];
}

const SOURCE_TARGETS: WritebackTarget[] = ["component-props", "className-style-literal", "token-reference"];

export function classifyWritebackSafety(entry: PatchIntentEntry): WritebackSafetyResult {
  const reasons: string[] = [];

  if (entry.suggestedStrategy === "manual-review") {
    return { safe: false, requiresReview: true, advisory: true, label: "Advisory — manual review required", reasons: ["Strategy is manual-review"] };
  }

  if (entry.confidence === "low") {
    reasons.push("Low confidence change");
    return { safe: false, requiresReview: true, advisory: false, label: "Unsafe — low confidence, needs review", reasons };
  }

  if (SOURCE_TARGETS.includes(entry.suggestedTarget)) {
    reasons.push(`Target "${entry.suggestedTarget}" modifies source code`);
    return { safe: false, requiresReview: true, advisory: false, label: "Source change — requires review", reasons };
  }

  if (entry.suggestedStrategy === "llm-recommended") {
    reasons.push("LLM-recommended strategy needs human verification");
    return { safe: false, requiresReview: true, advisory: false, label: "AI suggestion — requires review", reasons };
  }

  if (entry.suggestedStrategy === "deterministic" && (entry.confidence === "high" || entry.confidence === "medium")) {
    return { safe: true, requiresReview: false, advisory: false, label: "Safe — deterministic change", reasons: [] };
  }

  return { safe: false, requiresReview: true, advisory: false, label: "Uncertain — review recommended", reasons: ["No clear safety classification"] };
}
