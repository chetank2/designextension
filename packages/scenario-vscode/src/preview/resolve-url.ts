import * as vscode from "vscode";

/* ── Stack-specific default ports ── */

const STACK_DEFAULT_PORTS: Record<string, number> = {
  vite: 5173,
  storybook: 6006,
  generic: 8080,
};

export type PreviewStack = "vite" | "storybook" | "generic";

/**
 * Return a placeholder string for URL input boxes, e.g.
 * "http://localhost:5173 or https://your-dev-host"
 */
export function getPreviewUrlPlaceholder(stack?: PreviewStack): string {
  const port = STACK_DEFAULT_PORTS[stack ?? "generic"] ?? 8080;
  return `http://localhost:${port} or https://your-dev-host`;
}

/**
 * Return a suggested localhost URL for the given stack.
 * This is only used as the pre-filled *suggestion* in user prompts,
 * never as a silent runtime default.
 */
export function getPreviewUrlSuggestion(stack?: PreviewStack): string {
  const port = STACK_DEFAULT_PORTS[stack ?? "generic"] ?? 8080;
  return `http://localhost:${port}`;
}

/**
 * Return the explicit base URL if provided, or `undefined` to signal
 * that the caller must resolve the URL through config or user prompt.
 */
export function getStackBaseUrl(baseUrl: string | undefined, _stack: PreviewStack): string | undefined {
  if (baseUrl) return baseUrl;
  return undefined;
}

const PERSISTED_URL_KEY = "scenarioTools.lastPreviewUrl";

export interface ResolvePreviewUrlOptions {
  stack?: PreviewStack;
  /** When true, prompt the user if no URL can be resolved from config or state. */
  promptIfMissing?: boolean;
}

/**
 * Resolve the preview base URL with the following precedence:
 *
 * 1. VS Code setting `scenarioTools.previewBaseUrl`
 * 2. Previously persisted URL from workspace state
 * 3. If `promptIfMissing`, ask the user
 * 4. `undefined` — caller decides what to do
 */
export async function resolvePreviewBaseUrl(
  context: vscode.ExtensionContext,
  options?: ResolvePreviewUrlOptions,
): Promise<string | undefined> {
  const stack = options?.stack ?? "generic";

  // 1. Explicit workspace/user setting
  const config = vscode.workspace.getConfiguration("scenarioTools");
  const configured = config.get<string>("previewBaseUrl");
  if (configured) return configured;

  // 2. Persisted last-used URL
  const persisted = context.workspaceState.get<string>(PERSISTED_URL_KEY);
  if (persisted) return persisted;

  // 3. Prompt
  if (options?.promptIfMissing) {
    const suggestion = getPreviewUrlSuggestion(stack);
    const input = await vscode.window.showInputBox({
      title: "Set app preview URL",
      prompt: "Start your app locally, then enter the full URL where it is running.",
      placeHolder: getPreviewUrlPlaceholder(stack),
      value: suggestion,
      valueSelection: [0, suggestion.length],
      ignoreFocusOut: true,
      validateInput: (value) => {
        const trimmed = value.trim().replace(/\/+$/, "");
        if (!trimmed) return "A running app URL is required.";
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return "Use an http:// or https:// URL.";
          }
          return undefined;
        } catch {
          return `Enter a valid absolute URL, for example ${suggestion}`;
        }
      },
    });
    if (input) {
      const normalized = input.trim().replace(/\/+$/, "");
      await context.workspaceState.update(PERSISTED_URL_KEY, normalized);
      return normalized;
    }
  }

  return undefined;
}
