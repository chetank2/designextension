# Scenario Product

Scenario Product is a monorepo for turning implemented UI into structured, explorable design surfaces.

The project spans:

- deterministic scenario and sidecar types
- TypeScript/TSX extraction of component props and variants
- normalized UI/design schema generation
- VS Code tooling for explorer, canvas, diagnostics, and variant inspection
- supporting CLI and plugin integrations

## Current Status

This repo is currently in alpha / advanced internal prototype stage.

Recent work has focused on the design-surface layer:

- normalized design schema for designer-facing naming and role classification
- Figma-like render-schema and component canvases in VS Code
- variant matrix / strip / detail UX
- explorer filtering for infrastructure-only components

## Monorepo Layout

- [`packages/scenario-core`](./packages/scenario-core)
  Shared schema types, validators, file formats, and prompt-related primitives.
- [`packages/scenario-extractor`](./packages/scenario-extractor)
  TypeScript-based component parsing and richer extraction logic.
- [`packages/ui-schema`](./packages/ui-schema)
  Canonical UI schema and design-surface normalization utilities.
- [`packages/scenario-vscode`](./packages/scenario-vscode)
  Main editor integration: scanning, explorer, canvases, diagnostics, and artifacts.
- [`packages/scenario-cli`](./packages/scenario-cli)
  CLI wrapper for scan/validate workflows.
- [`packages/figma-plugin`](./packages/figma-plugin)
  Early plugin-side integration built on shared scenario data.

Generated repo artifacts live under [`.scenario/`](./.scenario).

## Architecture

At a high level, the data flow is:

1. `scenario-extractor` parses component files and produces prop/variant metadata.
2. `scenario-vscode` scans the workspace and builds registries plus scenario sidecars.
3. Render schemas are generated from sidecars.
4. `ui-schema` normalizes raw UI schema into a design-facing representation.
5. VS Code webviews render explorers, canvases, variant sets, and diagnostics from that data.

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for more detail.

## Getting Started

Requirements:

- Node.js 20+
- `pnpm` 10+

Install dependencies:

```bash
pnpm install
```

Build all packages:

```bash
pnpm build
```

Run all available tests:

```bash
pnpm test
```

Run full build + test verification:

```bash
pnpm check
```

## Common Workflows

Build a single package:

```bash
pnpm --filter scenario-vscode build
```

Run tests for a single package:

```bash
pnpm --filter scenario-vscode test
pnpm --filter scenario-extractor test
```

## Documentation

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md): package responsibilities, runtime flow, and artifact model
- [`CONTRIBUTING.md`](./CONTRIBUTING.md): local setup and contribution workflow
- [`docs/SKILLS_WORKFLOW.md`](./docs/SKILLS_WORKFLOW.md): repo-local skills and workflow split
- [`docs/AI_EVALUATION_RUBRIC.md`](./docs/AI_EVALUATION_RUBRIC.md): evaluation framework for generated prompts

## Design Goals

This repo is aimed at a gap most teams still handle manually:

- developers need faster ways to inspect implemented UI structure and variants
- designers need a clearer view of what actually exists in code
- both sides need a shared surface between source code and design intent

The project is intended to make implemented UI easier to explore like design, not just inspect like source.

