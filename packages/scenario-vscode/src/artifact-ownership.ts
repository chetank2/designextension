export type ArtifactKind =
  | "source-code"
  | "registry-entry"
  | "sidecar"
  | "render-schema"
  | "runtime-capture"
  | "render-edit"
  | "implementation-brief"
  | "patch-intent";

export type OwnerRole = "developer" | "designer" | "system" | "system+developer";

export interface ArtifactFlowRules {
  /** What this artifact is derived from. */
  derivesFrom: ArtifactKind[];
  /** What artifacts can be generated from this one. */
  canPropagateTo: ArtifactKind[];
  /** Whether writing to this artifact requires human review. */
  writeRequiresReview: boolean;
  /** Whether this artifact is auto-generated and can be safely regenerated. */
  regenerable: boolean;
}

const OWNERSHIP: Record<ArtifactKind, OwnerRole> = {
  "source-code": "developer",
  "registry-entry": "system",
  "sidecar": "system+developer",
  "render-schema": "system",
  "runtime-capture": "system",
  "render-edit": "designer",
  "implementation-brief": "system",
  "patch-intent": "system",
};

const FLOW_RULES: Record<ArtifactKind, ArtifactFlowRules> = {
  "source-code": {
    derivesFrom: [],
    canPropagateTo: ["registry-entry"],
    writeRequiresReview: true,
    regenerable: false,
  },
  "registry-entry": {
    derivesFrom: ["source-code"],
    canPropagateTo: ["sidecar", "render-schema"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "sidecar": {
    derivesFrom: ["registry-entry"],
    canPropagateTo: ["render-schema", "implementation-brief"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "render-schema": {
    derivesFrom: ["sidecar", "source-code"],
    canPropagateTo: ["render-edit", "patch-intent"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "runtime-capture": {
    derivesFrom: ["source-code"],
    canPropagateTo: ["render-schema"],
    writeRequiresReview: false,
    regenerable: true,
  },
  "render-edit": {
    derivesFrom: ["render-schema"],
    canPropagateTo: ["patch-intent"],
    writeRequiresReview: false,
    regenerable: false,
  },
  "implementation-brief": {
    derivesFrom: ["sidecar", "render-edit", "patch-intent"],
    canPropagateTo: ["source-code"],
    writeRequiresReview: true,
    regenerable: true,
  },
  "patch-intent": {
    derivesFrom: ["render-edit"],
    canPropagateTo: ["source-code", "sidecar"],
    writeRequiresReview: true,
    regenerable: true,
  },
};

export function getArtifactOwner(kind: ArtifactKind): OwnerRole {
  return OWNERSHIP[kind];
}

export function getArtifactFlowRules(kind: ArtifactKind): ArtifactFlowRules {
  return FLOW_RULES[kind];
}
