import type { UISchemaDocument } from "ui-schema";

export interface FidelityDiff {
  direction: "improved" | "degraded" | "unchanged";
  scoreDelta?: number;
  sourceChanged: boolean;
  previousSource?: string;
  currentSource?: string;
  previousScore?: number;
  currentScore?: number;
}

export function compareFidelity(
  previous: UISchemaDocument,
  current: UISchemaDocument,
): FidelityDiff {
  const prevScore = previous.meta?.fidelityScore;
  const currScore = current.meta?.fidelityScore;
  const prevSource = previous.meta?.schemaSource;
  const currSource = current.meta?.schemaSource;

  const sourceChanged = prevSource !== currSource;

  let scoreDelta: number | undefined;
  let direction: FidelityDiff["direction"] = "unchanged";

  if (prevScore !== undefined && currScore !== undefined) {
    scoreDelta = currScore - prevScore;
    if (scoreDelta > 0) direction = "improved";
    else if (scoreDelta < 0) direction = "degraded";
  } else if (sourceChanged) {
    const sourceRank: Record<string, number> = {
      "source-fallback": 0,
      "extracted": 1,
      "hybrid": 2,
      "runtime": 3,
    };
    const prevRank = sourceRank[prevSource ?? ""] ?? -1;
    const currRank = sourceRank[currSource ?? ""] ?? -1;
    if (currRank > prevRank) direction = "improved";
    else if (currRank < prevRank) direction = "degraded";
  }

  return {
    direction,
    scoreDelta,
    sourceChanged,
    previousSource: prevSource,
    currentSource: currSource,
    previousScore: prevScore,
    currentScore: currScore,
  };
}
