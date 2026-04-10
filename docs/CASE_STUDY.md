# Case Study: Building Scenario Product — Bridging Design and Code with AI

## The Role: Designer + AI Builder

This case study documents the end-to-end journey of designing and building **Scenario Product** — a developer tooling platform that turns implemented React components into structured, explorable design surfaces. The work was done from a dual role: **design leadership** (defining the product vision, UX, and information architecture) and **AI-augmented builder** (using AI coding tools as a force multiplier to ship a sophisticated monorepo at prototype speed).

---

## 1. The Problem Space

### The Gap Nobody Owns

In most product teams, there is a persistent disconnect between what designers think exists in code and what developers have actually built. Designers maintain Figma files that drift from implementation. Developers build component variants that designers never see. Neither side has a reliable, shared view of the truth.

This gap shows up as:

- **Designers redraw components that already exist** in the codebase with slightly different specs
- **Developers implement variants the designer never intended**, because they extrapolate from incomplete specs
- **Nobody can answer "what states does this component actually support?"** without reading source code
- **Design systems documentation is always stale** — it describes what was shipped months ago, not what exists now

### Why Existing Tools Fall Short

- **Storybook** documents components, but it is developer-maintained and often incomplete. Designers rarely use it.
- **Figma** is the design source of truth, but it has no connection to what is actually implemented.
- **Code Connect** (Figma's mapping tool) links components but doesn't extract or visualize real component states.
- **Design tokens** sync colors and spacing, but not component structure, variant logic, or conditional behavior.

The core insight was: **the source code already contains the complete truth about every component variant, prop combination, and conditional branch**. The problem is that this truth is locked inside TypeScript types, JSX conditionals, and runtime behavior — invisible to anyone who doesn't read code.

---

## 2. The Vision

### Make Implemented UI Explorable Like Design

The product thesis was simple: **if we can deterministically extract component metadata from source code and render it as a visual, inspectable surface, we can eliminate the gap between design intent and implementation reality.**

Not a design tool. Not a documentation tool. A **truth layer** — one that reads the code and presents what actually exists, with honest confidence signals about what it knows for certain versus what it inferred.

### Design Principles

1. **Code is the source of truth.** Everything flows from parsing real TypeScript/TSX files. No manual annotation required.
2. **Honest over impressive.** If the system can't confidently extract something, it says so. Confidence badges (exact / inferred / placeholder) are first-class UI.
3. **Designer-facing, developer-powered.** The surfaces should feel like design tools (canvases, variant matrices, property panels) but be driven entirely by code data.
4. **Artifacts over magic.** Every intermediate step produces a readable, debuggable file (`.scenario.json`, `render-schema.json`, `component-registry.json`). No black boxes.

---

## 3. Architecture Decisions

### Decision 1: Monorepo with Clear Package Boundaries

The project was structured as a **pnpm monorepo with 6 packages**, each owning a specific concern:

| Package | Responsibility |
|---------|---------------|
| `scenario-core` | Shared types, validators, operations, prompt primitives |
| `scenario-extractor` | TypeScript AST parsing and component metadata extraction |
| `ui-schema` | UI schema types and design-surface normalization |
| `scenario-vscode` | VS Code extension: scanning, explorer, canvases, diagnostics |
| `scenario-cli` | CLI entry points for scan/validate workflows |
| `figma-plugin` | Figma plugin for scenario editing and spec preview |

**Why this structure:**

- **Separation of parsing from rendering.** The extractor should never know about VS Code APIs. The VS Code extension should never implement parsing logic. This boundary was non-negotiable because the extraction pipeline needs to work identically in CLI, extension, and future CI contexts.
- **Shared types as a stable foundation.** `scenario-core` holds the canonical data model. Every other package imports from it. This prevents type drift between tools.
- **Artifacts as the integration layer.** Packages communicate through generated JSON files (`.scenario.json`, `render-schema.json`), not function calls. This makes the pipeline inspectable and debuggable at every stage.

**Challenge:** The VS Code extension (`scenario-vscode`) naturally accumulates the most complexity — it orchestrates scanning, generation, preview, canvas rendering, and writeback. Keeping it from becoming a monolith required constant discipline: pushing reusable logic down into `scenario-core` or `ui-schema`, and splitting internal concerns into subdirectories (`explorer/`, `canvas/`, `commands/`, `preview/`, `onboarding/`).

### Decision 2: TypeScript Compiler API for Extraction

Rather than using regex, JSDoc comments, or requiring manual annotations, the extractor uses the **TypeScript compiler API directly** to parse component files. This means:

- It resolves type aliases, interfaces, and generics
- It understands `React.FC`, `memo()`, `forwardRef()`, and HOC patterns
- It can extract enum values from union types (`"small" | "medium" | "large"`)
- It classifies props as discriminants, callbacks, nodes, scalars, or collections based on type and naming patterns

**Why this matters:** Most component documentation tools require developers to write metadata (Storybook stories, JSDoc, prop tables). By using the TypeScript type system directly, Scenario Product can extract prop schemas from any typed React component with zero manual setup.

**Challenge:** The TypeScript compiler API is powerful but unforgiving. Expression patterns like derived strings, conditional types, and complex generics can produce extraction results that are technically correct but semantically useless. This led to a key design decision: **the extraction confidence system.** Every extracted value carries a confidence level (`exact`, `inferred`, `unsupported`), and downstream consumers display this honestly rather than pretending everything is certain.

### Decision 3: Two-Track Architecture

The project was split into two explicit tracks:

- **Track A: Scenario Authoring + AI Code Generation** — the structured scenario model, validation, and prompt generation pipeline. This is about defining component states and using them to guide AI-assisted code changes.
- **Track B: Repo Extraction + Design Surface Rendering** — the parser, schema normalization, and visual canvas pipeline. This is about reading code and rendering it as a designable surface.

**Why the split:** These tracks have different maturity curves and different risk profiles. Track A could deliver value quickly (structured scenarios improve AI code generation even without visual rendering). Track B required solving harder problems (faithful visual rendering from extracted metadata). Splitting them allowed shipping Track A features while Track B was still experimental.

**How this shaped development:** Track A reached usability first. The scenario scan/add/generate/validate workflow was functional before the canvas renderer existed. This meant the product had an audience (developers using AI tools) before the full vision (designer-facing visual surfaces) was complete.

### Decision 4: Artifact-Based Pipeline (Not Live Transforms)

Instead of parsing source code and rendering a canvas in one pass, the system generates **intermediate artifacts at every stage**:

```
Source Code → ParsedComponent → ComponentRegistry → ScenarioSidecar
    → RenderSchema → UISchemaDocument → DesignSchemaDocument → Canvas
```

Each arrow produces a file that can be inspected, diffed, and debugged independently.

**Why:** Early prototypes that tried to do everything in-memory were impossible to debug when rendering went wrong. Was the problem in parsing? Schema generation? Normalization? Canvas rendering? With artifact files, every stage is independently verifiable.

**Tradeoff:** More files to manage, more lifecycle complexity. This was worth it — the ability to open a `render-schema.json` and see exactly what the canvas is working with has been invaluable for diagnosing visual fidelity issues.

### Decision 5: Confidence and Trust as First-Class UX

The most important UX decision was making **honesty a visible design element**. Every piece of data in the system carries metadata about how it was derived:

- **Extraction confidence:** exact (from type system), inferred (from naming patterns), placeholder (fallback data)
- **Schema source:** runtime (captured from live render), hybrid, extracted (from static analysis), source-fallback
- **Fidelity scores:** numerical confidence that the rendered output matches the real component
- **Color-coded badges:** green (exact), yellow (inferred), gray (placeholder) throughout the UI

**Why this was critical:** The product's entire value proposition depends on trust. A design surface that shows component variants is useless — worse than useless, actively harmful — if the variants don't match reality. By making confidence visible at every layer, the system tells users exactly where they can trust it and where they should verify.

This decision influenced everything downstream: the canvas shows fidelity warnings, the property panel marks inferred values, the variant matrix badges data sources, and the writeback system assigns confidence levels to every proposed change.

---

## 4. The AI Builder Workflow

### How AI Tools Were Used

This project was built using AI coding tools (Claude Code, Cursor, Codex) not as occasional assistants but as **primary implementation partners**. The workflow was:

1. **Design the architecture and data model manually.** The package structure, type definitions, and data flow were human decisions. AI tools are good at implementing structure but unreliable at inventing it.

2. **Use AI for implementation velocity.** Once the types and interfaces were defined, AI tools could generate validators, parsers, renderers, and UI code that conformed to those types. The structured scenario model (`ComponentScenario`, `PropSchema`, `UISchemaDocument`) served as a contract that kept AI-generated code consistent.

3. **Build AI evaluation into the product itself.** The `AI_EVALUATION_RUBRIC.md` is a formal scoring system for measuring whether the scenario-driven prompts actually outperform plain-language prompting. This wasn't an afterthought — it was built to validate the product's core hypothesis.

4. **Create repo-local AI skills.** The `.claude/skills/` directory contains structured workflows (`scenario-scan`, `scenario-add`, `scenario-generate`, `scenario-validate`, `scenario-full`) that guide AI tools through the correct sequence of operations. These skills encode domain knowledge about the project's conventions and constraints.

### The Meta Layer: AI Building a Tool for AI

There's a recursive quality to this project: **it's an AI-augmented tool for improving AI-augmented development.** The scenario model structures component knowledge in a way that makes AI code generation more reliable. The prompt primitives in `scenario-core` generate structured prompts that outperform ad-hoc requests. The evaluation rubric measures whether this structure actually helps.

This created a feedback loop: using AI tools to build the product revealed gaps in how AI tools understand component structure, which informed the scenario model, which improved the prompts generated for AI tools.

### Challenges with AI-Augmented Building

- **AI tools drift from architecture.** Without strong type contracts and clear package boundaries, AI-generated code tends to put logic wherever is convenient rather than where it architecturally belongs. The monorepo structure with explicit responsibilities was essential for keeping AI contributions aligned.

- **AI is better at filling structure than inventing it.** The most productive pattern was: human designs the type, the data flow, and the UX intent; AI implements the functions, renderers, and validators. When AI was asked to invent structure, the results were generic and needed heavy revision.

- **Evaluation is non-negotiable.** The evaluation rubric exists because AI-generated code can look correct while being subtly wrong. The weighted scoring system (compile correctness, scenario adherence, behavior preservation, logic fidelity, code cleanliness, prompt adherence) catches issues that manual review might miss.

- **Guardrails must be explicit.** The `CLAUDE.md`, `AGENTS.md`, and skill files all contain explicit constraints: "preserve existing scenarios when refreshing sidecars," "treat generated starters as drafts," "don't use the Figma plugin as the render-schema engine." These guardrails prevent AI tools from making well-intentioned but destructive decisions.

---

## 5. Design Challenges

### Challenge 1: Making Code Data Feel Like Design Data

The hardest design problem was presenting TypeScript type information as something designers would recognize and use. A prop schema like `{ status: { type: "enum", values: ["active", "delayed", "completed"] } }` is meaningful to a developer but opaque to a designer.

**Solution:** The design schema normalization layer (`ui-schema`) translates technical metadata into designer-facing language:

- Technical prop names become semantic labels
- Type classifications become visual role badges (layout / content / control / decoration)
- Enum values become variant options in a visual matrix
- Nested structures become collapsible layer trees

### Challenge 2: The Variant Matrix UX

Displaying all variants of a component is the core UX challenge. A component with 3 status values, 2 sizes, and 4 interaction states has 24 possible variants. Showing them all simultaneously is overwhelming; showing them one at a time loses the comparative value.

**Solution:** Three complementary view modes:

- **Matrix view:** 2D grid with configurable axes (e.g., status on X, size on Y). Best for comparison.
- **Strip view:** Horizontal scroll of variants. Best for browsing.
- **Detail view:** Single variant with full property panel. Best for inspection and editing.

Users switch between views based on their task. The axis configuration is persistent and context-aware.

### Challenge 3: Writeback — From Canvas Edits to Code Changes

Allowing designers to edit values in the canvas and push those changes back to code is the product's most ambitious feature. The challenge is mapping a visual change (e.g., changing a text color) back to the correct code target (a CSS variable? A component prop? A mock data value?).

**Solution:** The writeback system classifies every change by:

- **Change kind:** text, style, layout, token, asset, variant-meta, data
- **Target:** sidecar-scenario, storybook-args, component-props, token-reference, className-style-literal, mock-data
- **Strategy:** deterministic (safe to auto-apply), llm-recommended (needs AI assistance), manual-review (too ambiguous)
- **Confidence:** high, medium, low

Token-backed changes (e.g., a color that maps to `var(--brand-primary)`) can be applied deterministically with high confidence. Text changes on dynamic content need AI judgment. Layout changes almost always need manual review. The system is transparent about what it can and can't do.

### Challenge 4: The Trust Problem

The product's 90-day improvement plan identified trust as the core issue: **"the app loses credibility when one layer says 'pass' but the visible result feels wrong."**

This manifests when:
- The extractor parses a component successfully but misses a conditional branch
- The renderer shows a variant that looks different from the real component
- The mock data fills props with reasonable-looking but incorrect values

**Solution:** The 10-layer improvement framework, prioritized as:

1. Make extracted output more truthful on dynamic React code
2. Make the renderer faithful enough that visual mismatches become rare
3. Make the UI honest about what is exact, inferred, stubbed, or degraded

Every layer of the stack was evaluated against a truth criterion: "Does this layer accurately represent what the code actually does?" Layers that introduced false confidence (showing clean renders of incorrectly extracted data) were treated as higher priority than missing features.

---

## 6. Key Technical Innovations

### Prop Classification Engine

The mock inference system (`mock-inference.ts`) uses naming conventions and type patterns to classify every prop into a semantic category:

- Props named `variant`, `status`, `mode`, `type`, `kind`, `theme`, `color` are classified as **discriminants** — the primary axes of component variation
- Props starting with `on` or `handle` are **callbacks**
- Props named `items`, `data`, `options`, `rows` are **collections**
- Props named `children`, `icon`, `label`, `header`, `footer` are **nodes**

This classification drives smart defaults: discriminants get the first enum value, callbacks get no-ops, collections get small sample arrays, and nodes get placeholder text. The result is that a component can be rendered with zero manual configuration.

### Runtime Capture Bridge

The capture bridge (`capture-bridge.js`) is injected into live preview iframes and instruments React components during render. It captures:

- Component names (normalized: strips `Memo()`, `ForwardRef()`, HOC wrappers)
- Props passed to components at render time
- DOM tree structure with computed styles
- Element semantics (tag name, ARIA attributes, class names)

This produces a `RuntimeCaptureArtifact` — a snapshot of the actual rendered DOM that serves as ground truth for comparing against extracted schemas. The delta between extracted and captured data is the fidelity score.

### Design Schema Normalization

The `ui-schema` package implements a normalization pipeline that transforms raw extracted UI data into a designer-facing representation:

- **Semantic naming:** `div.flex.gap-4.p-6` becomes "Content Container"
- **Role classification:** Every node is tagged as layout, content, control, decoration, or placeholder
- **Wrapper collapse:** Deep nesting of layout divs is flattened into logical groups
- **Repeated structure detection:** Lists and grids are identified and grouped

This normalization is what makes the difference between "looking at a DOM tree" and "exploring a design."

### Processing Pipeline with Progress Tracking

The workspace scanning pipeline (`processing-pipeline.ts`) manages the multi-phase extraction process with real-time progress updates:

```
scanning → generating → capturing → ready / partial / error
```

Each component has its own processing state, and subscribers receive granular updates. This allows the VS Code UI to show meaningful progress ("Scanning 47/120 components...") rather than a generic spinner.

---

## 7. What Shaped the Product

### The Logistics Domain

The example components (`JourneyStatusPanel`, `OrderSummaryCard`, `VehicleTooltip`) reveal the product's origin in a logistics/transport domain. This shaped several decisions:

- **Complex conditional logic is the norm.** A journey status panel has states for active, delayed, completed, with substates for alerts, milestones, and ETAs. The scenario model was designed to express these branching conditions naturally.
- **Mock data needs domain intelligence.** Fallback values include vehicle IDs, journey timestamps, delivery locations, and order statuses — not generic "Lorem ipsum" placeholders.
- **Real-world components have many variants.** The variant matrix UX was driven by components that genuinely have 10-20 meaningful states, not toy examples with 2-3.

### The "Deterministic First" Principle

A recurring design decision was: **use deterministic tooling first, use AI to fill gaps second.** The TypeScript parser extracts what it can with certainty. The mock inference engine uses pattern matching for smart defaults. AI is only invoked when deterministic approaches fail — for authoring scenarios conversationally, generating complex conditional code, or recommending writeback strategies.

This principle kept the product reliable. AI-generated content is always marked as a "draft" or "suggestion," never presented as ground truth.

### The Evaluation-Driven Approach

The AI evaluation rubric wasn't added after building the product — it was part of the design process. Before investing in deeper integrations, the rubric provides a formal answer to: "Do structured scenario prompts actually produce better AI-generated code than ad-hoc prompting?"

The decision rule is explicit: proceed with adapter work only if structured prompts consistently outperform plain prompts, failure flags are rare, cleanup burden is usually "None" or "Light," and behavior preservation is strong. If the answer is no, fix the schema and prompt template before building more features.

---

## 8. Current State and Forward Direction

### What Works Today

- **Component extraction** from TypeScript/TSX files with prop schemas, variant drivers, and confidence signals
- **Scenario authoring** with structured metadata (conditions, props, mock data, visual changes, behavior preservation)
- **VS Code extension** with explorer tree, component canvas (matrix/strip/detail views), property panels, and diagnostics
- **Writeback infrastructure** for mapping canvas edits back to code targets with confidence scoring
- **AI skill workflows** for scan, add, generate, validate, and end-to-end operations
- **Figma plugin** for scenario editing and spec preview

### What's Next (90-Day Roadmap)

**Phase 1 — Reliability Core:** Extractor fixtures, preview inference improvements, renderer layout support, truthful reporting

**Phase 2 — Trust & UX:** Normalization improvements, header/canvas hierarchy, removing misleading controls, save/edit behavior polish

**Phase 3 — Product Hardening:** File splitting for large modules, end-to-end tests, onboarding flow, broader component coverage

### The Bigger Picture

Scenario Product exists because the gap between design and code is a systemic problem, not a tooling problem. Designers and developers will always work in different tools with different mental models. The question is whether there can be a **truth layer** between them — one that reads the code, presents it honestly, and allows both sides to see the same reality.

That's what this project is building.

---

## 9. Lessons Learned

1. **Type systems are underused as metadata.** TypeScript types contain enormous amounts of information about component behavior. Most tools ignore this and ask developers to re-describe their components in configuration files.

2. **Confidence signals are more valuable than polish.** A rough render with an honest "inferred" badge is more useful than a polished render that might be wrong. Trust is the product.

3. **AI amplifies architecture decisions.** Good package boundaries make AI-generated code consistent. Bad boundaries let AI create sprawl. The monorepo structure wasn't just for human developers — it was essential for keeping AI contributions architecturally sound.

4. **Artifacts beat abstractions for debugging.** Every intermediate JSON file is a debugging tool. When the canvas renders something wrong, you can check each artifact in the pipeline to find exactly where the problem occurred.

5. **Evaluation frameworks should come before features.** The AI evaluation rubric prevented building deeper integrations on top of unreliable prompt generation. Measuring before investing is more productive than building and hoping.

6. **Design for the domain, not the demo.** The logistics-domain example components forced the product to handle real complexity — 20+ variant states, nested conditionals, domain-specific mock data. A simpler demo domain would have hidden problems that appeared immediately in real use.

7. **The dual role (design + AI builder) creates a feedback loop.** Designing the product revealed what AI tools need to work well. Using AI tools to build the product revealed what the design was missing. This loop accelerated both sides.

---

*Built with TypeScript, VS Code Extension API, Figma Plugin API, and AI coding tools (Claude Code, Cursor, Codex). Alpha stage, active development.*
