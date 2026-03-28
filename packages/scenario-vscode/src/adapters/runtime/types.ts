import type { PreviewConfig } from "scenario-core";

export type { PreviewConfig } from "scenario-core";

export interface PreviewShellInput {
  workspaceRoot: string;
  mainPath: string;
  configPath: string;
  previewAppPath: string;
  cssImports: string[];
  providerImports: Array<{ name: string; specifier: string }>;
  previewConfig?: PreviewConfig;
}

export interface PreviewUrlInput {
  workspaceRoot: string;
  generatorVersion: string;
  /** Resolved preview base URL. When provided, adapters use this instead of a hardcoded default. */
  baseUrl?: string;
}

export interface RuntimeAdapter {
  id: string;
  detect(workspaceRoot: string): Promise<boolean>;
  ensurePreviewShell(input: PreviewShellInput): Promise<void>;
  getPreviewUrl(input: PreviewUrlInput): string | undefined;
}
