# CLAUDE.md

This repository contains two related tracks:

1. Track A: scenario authoring and AI-assisted code generation
2. Track B: repo-to-schema and schema-to-design tooling

## Primary Project Conventions

- The canonical scenario model lives in `packages/scenario-core/src/types.ts`.
- Per-component sidecars use the filename pattern `ComponentName.scenario.json`.
- Scenario validation rules live in `packages/scenario-core/src/validators.ts`.
- The unified component parser lives in `packages/scenario-extractor/src/parser.ts`.
- The VS Code extension in `packages/scenario-vscode` generates:
  - `.scenario/component-registry.json`
  - `.scenario/scenario-suggestions.json`
  - `.scenario/sidecars/*.scenario.json`

## Claude Skills

The repo-local Claude skills live under `.claude/skills/`:

- `/scenario-scan`
- `/scenario-add`
- `/scenario-generate`
- `/scenario-validate`
- `/scenario-full`

Use them for Track A workflows.

## Guardrails

- Preserve existing scenarios when refreshing sidecars.
- Treat generated starter sidecars and suggestions as drafts, not final truth.
- Preserve existing component behavior unless a scenario explicitly requires a shared fix.
- Do not treat the Figma plugin as the repo-to-Figma rendering engine. That requires the separate extractor/schema/renderer Track B pipeline.

## Useful Files

- `packages/scenario-core/src/types.ts`
- `packages/scenario-core/src/operations.ts`
- `packages/scenario-core/src/validators.ts`
- `packages/scenario-core/src/prompt.ts`
- `packages/scenario-vscode/src/extension.ts`
- `packages/scenario-vscode/src/canvas.ts`
- `packages/figma-plugin/src/code.ts`
- `packages/figma-plugin/src/ui.ts`
