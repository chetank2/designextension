/**
 * Explicit product decision: Figma's role in the Scenario Product system.
 *
 * VS Code is the primary bridge between source code and design artifacts.
 * Figma is a secondary consumer — it can read and display scenario data
 * but does not own or author canonical artifacts.
 *
 * This declaration resolves the ambiguous middle ground described in the
 * Phase 4 spec. It can be revisited if Figma becomes a first-class editor.
 */

export const FIGMA_ROLE = {
  position: "secondary-consumer" as const,
  primaryBridge: "vscode" as const,
  responsibilities: [
    "Display scenario data attached to component layers",
    "Allow designers to browse variant metadata",
    "Annotate Figma layers with scenario references",
  ],
  nonResponsibilities: [
    "Authoring canonical scenario sidecars",
    "Modifying source code",
    "Triggering extraction or schema generation",
    "Owning the component registry",
  ],
} as const;

export interface FigmaCapabilities {
  canRead: boolean;
  canAnnotate: boolean;
  canCreate: boolean;
  canModifySource: boolean;
  canTriggerExtraction: boolean;
}

export function getFigmaCapabilities(): FigmaCapabilities {
  return {
    canRead: true,
    canAnnotate: true,
    canCreate: false,
    canModifySource: false,
    canTriggerExtraction: false,
  };
}
