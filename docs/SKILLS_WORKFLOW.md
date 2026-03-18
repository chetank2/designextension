# Scenario Skills Workflow

This repo now includes repo-local skill packs for both Claude-style and Codex-style usage.

## Claude-style skills

- `.claude/skills/scenario-scan/SKILL.md`
- `.claude/skills/scenario-add/SKILL.md`
- `.claude/skills/scenario-generate/SKILL.md`
- `.claude/skills/scenario-validate/SKILL.md`
- `.claude/skills/scenario-full/SKILL.md`

## Codex-style skills

- `.codex/skills/scenario-scan/SKILL.md`
- `.codex/skills/scenario-add/SKILL.md`
- `.codex/skills/scenario-generate/SKILL.md`
- `.codex/skills/scenario-validate/SKILL.md`
- `.codex/skills/scenario-full/SKILL.md`

## Scope

These skills are for Track A:

- scenario scan
- scenario authoring
- code generation from scenario specs
- validation
- end-to-end scenario workflow

They do not replace Track B’s extractor/schema/renderer pipeline for repo-to-Figma visual generation.

## Recommended Split

- Deterministic tooling first:
  - `scenario-core`
  - `scenario-cli`
  - VS Code extension outputs
- Model-orchestrated skill layer second:
  - fill gaps in parsing
  - author scenarios conversationally
  - generate conservative code changes

## Suggested Invocation Pattern

- Use `scenario-scan` to create or refresh sidecars
- Use `scenario-add` to create draft variants
- Use `scenario-generate` to update component code
- Use `scenario-validate` before or after edits
- Use `scenario-full` only for the happy path on one component
