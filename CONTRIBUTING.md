# Contributing

## Setup

Requirements:

- Node.js 20+
- `pnpm` 10+

Install dependencies from the repo root:

```bash
pnpm install
```

## Repo Shape

This is a `pnpm` workspace monorepo. Most work happens in:

- [`packages/scenario-core`](./packages/scenario-core)
- [`packages/scenario-extractor`](./packages/scenario-extractor)
- [`packages/ui-schema`](./packages/ui-schema)
- [`packages/scenario-vscode`](./packages/scenario-vscode)

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) before making cross-package changes.

## Development Workflow

Build everything:

```bash
pnpm build
```

Run all package tests that define a `test` script:

```bash
pnpm test
```

Run full verification:

```bash
pnpm check
```

Run one package only:

```bash
pnpm --filter scenario-vscode test
pnpm --filter scenario-extractor build
```

## Contribution Guidelines

- Keep package boundaries real. Prefer moving shared logic into `scenario-core` or `ui-schema` instead of duplicating it in editor/webview code.
- When browser webviews need derived data, prefer computing it extension-side and sending data over the wire rather than reimplementing logic in inline webview scripts.
- Keep generated artifacts under `.scenario/` and source-of-truth logic under `packages/`.
- Add or update tests when changing parsing, schema normalization, explorer classification, or variant grouping logic.
- Favor conservative changes in `scenario-vscode`; it is the orchestration-heavy package and is easiest to overload with mixed concerns.

## Documentation Expectations

Update docs when you change:

- package responsibilities
- artifact formats or lifecycle
- root scripts or setup
- major explorer/canvas workflows

At minimum, update the root [`README.md`](./README.md) if the primary workflow changes.

