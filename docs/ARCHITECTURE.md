# Architecture

## Overview

Scenario Product is organized as a layered monorepo that turns component source code into explorable design-surface data and editor tooling.

The intended flow is:

1. parse source components
2. derive structured metadata and sidecars
3. generate render-schema artifacts
4. normalize raw UI schema into design-facing schema
5. render explorers and canvases for inspection and editing

## Package Responsibilities

### `scenario-core`

Shared domain primitives:

- scenario file formats
- schema types
- validators
- operation/prompt helpers

This package should stay stable and reusable. If multiple packages need the same shape or rule, it probably belongs here.

### `scenario-extractor`

Source analysis layer:

- parses exported TS/TSX function components
- extracts prop schemas
- derives variant-driver metadata
- supports richer extraction flows beyond the base parser

This package should focus on deterministic extraction, not editor UX.

### `ui-schema`

Canonical UI and design-surface schema layer:

- raw UI schema types
- validation
- normalization into design-facing schema
- export helpers

This package is the right place for reusable design-surface transforms that should not live inside a specific editor integration.

### `scenario-vscode`

Editor integration and orchestration layer:

- workspace scanning
- registry building
- scenario sidecar generation
- render-schema generation
- explorer tree and filtering
- canvas webviews
- diagnostics and repo health commands

This is the most orchestration-heavy package in the repo. Keep it focused on composition and transport between subsystems, and push reusable rules down into shared packages where possible.

Current internal structure is intentionally split by concern:

- `src/explorer/*`: registry building, classification, watchers, and provider logic
- `src/canvas/*`: render-schema and component-canvas controllers
- `src/commands/*`: user-invoked command flows such as workspace generation, navigation, and capture review
- `src/onboarding/*`: setup and diagnostics flows
- thin entry files such as `src/explorer.ts`, `src/canvas.ts`, and `src/extension.ts` that re-export stable public entrypoints

### `scenario-cli`

Thin command-line entry points for scan/validate workflows.

### `figma-plugin`

Plugin-side integration built on shared scenario data. This is adjacent to the main VS Code pipeline rather than the current center of gravity.

## Runtime Flow

### 1. Extraction

`scenario-extractor` parses component files and returns component metadata such as:

- export name
- props type name
- extracted prop schema
- editable props
- variant drivers
- extraction warnings

### 2. Workspace Scan

`scenario-vscode` scans the workspace and builds a component registry. This registry is the bridge between source files and editor-facing features.

### 3. Sidecars And Render Schemas

Scenario sidecars are created or updated under `.scenario/sidecars/`.

Render schemas and related outputs are written under `.scenario/`, including:

- sidecars
- render schemas
- render edits
- implementation briefs
- registries and suggestions

### 4. Design-Surface Normalization

`ui-schema` converts raw `UISchemaDocument` data into a normalized design-facing form used by the design surface:

- semantic names
- role classification
- confidence signals
- grouped structures for designer-facing inspection

### 5. Explorer And Canvas Rendering

`scenario-vscode` webviews consume normalized and raw data to render:

- module/component explorer trees
- render-schema canvases
- component variant canvases
- diagnostics and properties panels

## Artifact Model

The repo uses generated artifacts as a working layer rather than making source parsing solve everything in one pass.

Benefits:

- easier inspection and debugging
- reproducible intermediate outputs
- cleaner separation between extraction, normalization, and rendering

Tradeoff:

- artifact lifecycle needs to stay well documented and well named

## Modularity Guidance

To keep the repo healthy as it grows:

- keep parsing logic in `scenario-extractor`
- keep shared types and validation in `scenario-core`
- keep normalization and design-facing transforms in `ui-schema`
- keep VS Code-specific IO, commands, and webview plumbing in `scenario-vscode`
- avoid reimplementing shared logic inside webview JavaScript when the extension can precompute and send structured data

## Current Risk Areas

The overall structure is solid, but there are still a few pressure points:

- `scenario-vscode` has the highest risk of becoming too broad
- artifact-producing flows need good naming and docs to remain discoverable
- root-level onboarding was previously weak, so docs must keep pace with feature growth

These are manageable, but they should be treated as active maintenance concerns rather than postponed indefinitely.
