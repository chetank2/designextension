# AGENTS.md

This repo contains scenario tooling for reusable UI components.

## Project Split

- Track A: scenario authoring, validation, and AI-assisted code generation
- Track B: repo extraction, UI schema editing, and design-surface rendering

Track A is implemented enough to use today.
Track B is partially scaffolded and should be treated as experimental.

## Canonical Sources

- Scenario model: `packages/scenario-core/src/types.ts`
- Scenario operations: `packages/scenario-core/src/operations.ts`
- Validation rules: `packages/scenario-core/src/validators.ts`
- Prompt generation: `packages/scenario-core/src/prompt.ts`
- Unified component parser: `packages/scenario-extractor/src/parser.ts`
- VS Code extension: `packages/scenario-vscode/src/`
- Figma plugin: `packages/figma-plugin/src/`

## Codex Workflow Expectations

When working in this repo, prefer these workflows:

### Scenario Scan

- Read a real React component file
- Create or refresh `ComponentName.scenario.json`
- Preserve existing scenarios when updating a sidecar
- Validate after writing

### Scenario Add

- Read the sidecar and target component
- Add a draft scenario with:
  - conditions
  - props
  - mockData
  - visualChanges
  - preserveBehavior
  - conditionalLogic
  - notes
- Prefer deriving from `Default` when it exists

### Scenario Generate

- Use a sidecar plus scenario name to guide conservative code changes
- Preserve adjacent variants and existing behavior
- Avoid unrelated refactors

### Scenario Validate

- Apply the `scenario-core` validation rules
- Report errors and warnings clearly
- Do not auto-fix unless explicitly asked

### Scenario Full

- Happy path only:
  - scan
  - add scenario
  - generate code
  - validate

## Important Constraints

- Starter sidecars under `.scenario/sidecars/` are drafts.
- `component-registry.json` and `scenario-suggestions.json` are not direct Figma-plugin inputs.
- The Figma plugin expects per-component `.scenario.json` files.
- The render-schema canvas works on `render-schema.json`, not on `.scenario.json`.

## Current Output Artifacts

The VS Code extension can generate:

- `.scenario/component-registry.json`
- `.scenario/scenario-suggestions.json`
- `.scenario/sidecars/*.scenario.json`
- `.scenario/render-edits/*.edits.json`
- `.scenario/implementation-briefs/*.implementation-brief.md`

## Preferred Execution Style

- Use deterministic tooling first.
- Use model judgment to fill gaps, not to replace structure blindly.
- Keep changes conservative and auditable.
