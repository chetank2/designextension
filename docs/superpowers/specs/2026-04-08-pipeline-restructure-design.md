# Scenario Product Roadmap: From Prototype Bridge to Trustworthy Design-Dev Platform

## Purpose

This roadmap defines the work required to move Scenario Product from a strong code-to-design prototype into a dependable bridge between development and design. The current system already turns implemented UI into structured artifacts and design-facing surfaces, but it does not yet provide a sufficiently reliable, performant, and cohesive loop between source code, generated artifacts, design inspection, and writeback.

The roadmap is organized to address the foundational problems first. The intended order is deliberate: the system must become truthful before it becomes broader, faster before it becomes more ambitious, and explicit before it becomes more automated.

## Current Assessment

Scenario Product is already effective at:

- extracting component structure from source code
- generating intermediate artifacts for inspection and debugging
- rendering design-facing surfaces in VS Code
- supporting structured scenario authoring and AI-assisted workflows

However, it remains incomplete as a full design-development bridge because:

- incremental refresh is not truly incremental
- multiple subsystems duplicate file reads and AST creation
- `propSchema` ownership is split across artifacts, which creates drift risk
- orchestration is still effectively batch-oriented
- the design surface does not yet present trust and provenance strongly enough
- the Figma integration is adjacent rather than foundational

The roadmap below is intended to resolve those gaps in the correct sequence.

---

## Phase 1: Stabilize the Truth Layer

**Target window:** 2-3 weeks

### Objective

Create a single, coherent, trustworthy foundation for extraction, artifact generation, and incremental refresh. This phase is the highest priority because every later capability depends on it.

### 1.1 Source Cache

Introduce a single `SourceCache` that every consumer reads from. No subsystem should read component source directly or create its own AST independently.

#### Required interface

- `get(filePath) -> { source: string, ast: ts.SourceFile, mtime: number }`
- `invalidate(filePath)`
- `invalidateAll()`

#### Required rules

- The cache is keyed by `absolutePath + mtime`
- If `mtime` matches, `get()` returns the cached entry
- `get()` becomes the only supported path for reading component source in the codebase
- Mock inference, extraction, and schema generation all use `get()`
- The cache lives for the duration of a pipeline run; entries not touched during subsequent runs become eligible for eviction

#### What this replaces

This work replaces the current duplicate-read pattern where different parts of the pipeline read the same file and create separate ASTs. For example, processing-pipeline.ts and rich-extract.ts should no longer read and parse independently.

### 1.2 Real Incremental Invalidation

Replace the current "incremental refresh" behavior with true dirty-file processing.

#### Required changes

- Only changed files are reparsed
- Registry updates merge changes into the existing registry instead of rebuilding the full world
- Add, update, delete, rename, and move events are handled explicitly
- Full rebuild remains available as a manual or recovery path, not the normal refresh path

### 1.3 Single Schema Ownership

Make the registry the single owner of `propSchema`.

#### Required changes

- Sidecars stop acting as authoritative schema copies
- Sidecars reference schema identity, version, or hash instead
- Render schema generation resolves against canonical registry-owned schema
- Stale sidecars and stale render outputs become explicit states

### 1.4 Artifact Integrity

Strengthen artifact lifecycle guarantees.

#### Required changes

- Add schema hashes or version markers to dependent artifacts
- Introduce explicit stale detection and invalidation rules
- Fail visibly on incompatible or outdated artifact state instead of silently drifting

### Exit criteria

Phase 1 is complete when:

- no duplicate source reads occur across extraction, inference, and schema generation
- no duplicate AST creation occurs for the same file in a single pipeline run
- changed files only trigger updates for affected components
- schema drift is detectable and visible
- full rebuild is no longer the normal refresh strategy

---

## Phase 2: Rebuild the Pipeline as an Explicit DAG

**Target window:** 1-2 weeks after Phase 1

### Objective

Replace implicit, batch-oriented sequencing with a pipeline whose stages have declared dependencies, bounded responsibilities, and safe concurrency.

### Required changes

Define the pipeline as explicit stages, such as:

- source invalidation
- extraction
- registry update
- sidecar reconcile
- suggestion generation
- schema status refresh
- storybook enrichment
- artifact cleanup
- background warming

Each stage must declare:

- its inputs
- its outputs
- whether it is blocking or background
- which stages it depends on
- which stages may run in parallel

### Event handling model

The current "cancel and restart" behavior should be replaced with queued and coalesced file event handling.

#### Required behavior

- file changes are buffered briefly
- related changes are merged into one coherent refresh request
- in-flight work that is still valid is allowed to complete
- invalidated work is narrowly abandoned, not globally discarded

### Exit criteria

Phase 2 is complete when:

- every pipeline stage has explicit dependency rules
- independent stages run concurrently where valid
- file bursts coalesce into one refresh cycle
- background work never blocks interactive design inspection
- timing metrics identify slow stages clearly

---

## Phase 3: Make the Design Surface Trustworthy

**Target window:** 2-4 weeks

### Objective

Ensure the design-facing experience is honest about what the system knows, what it inferred, what is stale, and what is degraded. This is the credibility phase.

### Required changes

Define and enforce a fidelity contract across:

- extracted metadata
- sidecars
- render schemas
- runtime capture
- canvas rendering
- preview states
- writeback proposals

### Required UX model

All user-facing surfaces should consistently show provenance and trust state, including:

- exact
- inferred
- stubbed
- captured
- blocked
- stale
- degraded

### Comparison and validation

Introduce comparison tooling between extracted outputs and runtime-captured outputs so fidelity is measurable rather than subjective.

### Exit criteria

Phase 3 is complete when:

- every rendered state carries provenance
- fidelity gaps are visible and understandable
- the system does not silently replace missing truth with plausible-looking fallbacks
- fidelity regressions can be tested and tracked

---

## Phase 4: Turn Track B into a Real Product Loop

**Target window:** 3-5 weeks

### Objective

Move Track B from an experimental inspection surface into a coherent workflow for real design-development collaboration.

### Required changes

Clarify and enforce ownership boundaries between:

- source code
- registry entries
- sidecars
- render schemas
- runtime captures
- render edits
- implementation briefs

### Writeback contract

Define what can safely round-trip back to source, and under what conditions.

#### Required writeback classification

Each proposed change should identify:

- change kind
- target layer
- application strategy
- confidence level
- whether it is deterministic, reviewable, or advisory only

### Figma strategy decision

Make an explicit product decision about Figma:

- either promote Figma to a first-class consumer/editor of canonical artifacts
- or formally position VS Code as the primary bridge and keep Figma secondary

The current ambiguous middle ground should be resolved.

### Exit criteria

Phase 4 is complete when:

- there is one clearly defined authoring loop
- design-side edits map back to code with explicit confidence and strategy
- users can distinguish safe writeback from review-required suggestions
- Figma has a deliberate, not accidental, role in the system

---

## Phase 5: Productize the Bridge

**Target window:** ongoing

### Objective

Make the system usable, diagnosable, and measurable across real repositories and workflows.

### Required changes

#### Onboarding and repo health
- detect supported runtimes and frameworks early
- report extractability, previewability, and writeback readiness
- surface blockers during setup, not after failed workflows

#### Test coverage and benchmarks
- add benchmark coverage for full scan time
- add benchmark coverage for incremental refresh latency
- track schema generation timing
- track fidelity regression metrics

#### Golden fixtures and sample repos
- maintain representative fixture coverage for real component patterns
- keep sample repositories that validate the expected bridge behavior end to end

#### Documentation
- document artifact ownership and lifecycle clearly
- document trust states and fallback behavior
- document intended user workflows separately for developers and designers

### Success metrics

The bridge should be evaluated with concrete product metrics, including:

- time to first useful component surface
- median incremental refresh latency
- percentage of components with trustworthy preview states
- percentage of design edits with safe source mapping
- reduction in stale or conflicting artifacts
- user trust in preview fidelity and artifact consistency

---

## Sequencing Principles

The roadmap should be executed in this order:

1. source truth and cache discipline
2. incremental invalidation
3. pipeline dependency clarity
4. fidelity and trust UX
5. writeback contract
6. Figma role decision
7. onboarding and product hardening

This order should not be reversed. Expanding workflows or polishing interfaces before stabilizing truth and orchestration will increase visible capability without increasing reliability.

---

## Explicit Non-Goals for the Next Milestone

The following should not be prioritized before Phases 1 and 2 are complete:

- a full event-driven rewrite
- complex graph-based invalidation infrastructure
- major Figma workflow expansion
- UI polish that obscures uncertainty
- feature growth that increases artifact count without reducing drift

These may become appropriate later, but they are not the right next move.

---

## Recommended Milestone Focus

For the next milestone, Scenario Product should be treated primarily as a **truth infrastructure project**, not a feature expansion project.

The core objective is to make the bridge dependable:

- one source read path
- one schema owner
- one honest incremental model
- one explicit pipeline structure
- one visible trust contract

If those foundations are completed, the remaining work becomes product shaping. If they are skipped, the system will continue to behave like a sophisticated prototype rather than a dependable bridge between design and development.

## Summary

Scenario Product is pointed at the right problem and already solves an important portion of it. The gap is not product thesis but operational integrity. This roadmap addresses that gap by focusing first on shared truth, then on orchestration, then on trust, then on collaboration loops, and finally on product hardening.

That is the shortest path from "promising bridge" to "load-bearing bridge."
