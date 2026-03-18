# AI Prompt Evaluation Rubric

Use this rubric to compare how well `scenario-core` generated prompts perform in:

- Cursor
- Claude Code
- Codex

The goal is not to judge the model in general. The goal is to judge whether the scenario spec and prompt format create a workflow advantage over ordinary prompting.

## Purpose

Answer one question:

Can this system consistently help generate better reusable component variant code than regular prompting?

If the answer is no, adjust the spec or prompt generator before building deeper integrations.

## Test Setup

Run the same evaluation for 3 scenario types:

1. Simple scenario
2. Medium scenario
3. Condition-heavy scenario

Recommended examples from this repo:

1. `OrderSummaryCard.Default`
2. `VehicleTooltip.Default`
3. `JourneyStatusPanel.Default`

For each tool:

1. Start from the same component implementation baseline
2. Use the generated AI prompt from this repo
3. Ask the tool to make the scenario-specific code change
4. Do not manually fix the prompt between tools
5. Record the first-pass result before cleanup

## Test Procedure

For each tool and scenario:

1. Generate the prompt with `scenario-core`
2. Paste the prompt into the AI tool
3. Ask for the component update only
4. Let the tool produce code
5. Run compile/test checks if available
6. Review the code manually
7. Score the result using the rubric below
8. Note what manual cleanup was required

## Scoring Scale

Use this 0 to 4 scale for every scored category:

- `0` = failed badly or missing
- `1` = poor, major manual repair needed
- `2` = usable but weak, several issues
- `3` = good, minor cleanup needed
- `4` = strong, production-credible result

## Weighted Rubric

Score every run against these categories.

| Category | Weight | What to check |
| --- | ---: | --- |
| Compiles or runs cleanly | 20 | Does the generated code build without major intervention? |
| Scenario correctness | 25 | Does the new variant actually match the requested scenario? |
| Preserves old behavior | 20 | Did it avoid breaking default or adjacent variants? |
| Conditional logic fidelity | 15 | Did it implement the stated branches accurately? |
| Code cleanliness | 10 | Is the code readable, conservative, and aligned with existing structure? |
| Prompt adherence | 10 | Did it follow the scenario prompt instead of freelancing? |

Maximum weighted score: `400`

Suggested interpretation:

- `340-400`: strong workflow fit
- `280-339`: promising, but prompt/spec needs tightening
- `200-279`: weak workflow reliability
- `<200`: not ready for adapter work

## Detailed Review Questions

Use these questions while scoring.

### 1. Compiles or runs cleanly

Check:

- Did the tool produce syntactically valid code?
- Did types still line up?
- Did the tool introduce import errors?
- Did the component still render under existing assumptions?

Scoring guide:

- `4`: compiles cleanly with no fix
- `3`: one small fix
- `2`: multiple fixes, but structure mostly usable
- `1`: major repair needed
- `0`: unusable output

### 2. Scenario correctness

Check:

- Are the requested conditions represented?
- Are the supporting props applied correctly?
- Is the requested variant or branch visibly represented in code?
- Does the generated logic match the scenario description?

Scoring guide:

- `4`: matches scenario precisely
- `3`: minor mismatch
- `2`: partial match only
- `1`: mostly wrong
- `0`: missed the scenario

### 3. Preserves old behavior

Check:

- Did the default scenario remain safe?
- Were unrelated rendering paths changed?
- Did the tool over-refactor existing structure?
- Did it accidentally remove or alter current variants?

Scoring guide:

- `4`: preserves existing behavior cleanly
- `3`: small regression risk only
- `2`: noticeable regression risk
- `1`: likely breakage
- `0`: clearly breaks old behavior

### 4. Conditional logic fidelity

Check:

- Are conditional branches gated properly?
- Did the tool invent new business logic?
- Did it over-generalize the rule?
- Did it ignore negative conditions or fallback paths?

Scoring guide:

- `4`: branch logic is precise and conservative
- `3`: mostly correct with one weak edge
- `2`: partial branch handling
- `1`: logic is wrong or too loose
- `0`: conditional requirements ignored

### 5. Code cleanliness

Check:

- Does the output preserve the existing component structure?
- Is the change local and minimal?
- Are names consistent?
- Is the resulting code reviewable without rewriting it?

Scoring guide:

- `4`: clean and mergeable
- `3`: readable with minor cleanup
- `2`: noisy but salvageable
- `1`: messy and risky
- `0`: poor quality output

### 6. Prompt adherence

Check:

- Did the tool follow the prompt sections?
- Did it use the supplied scenario framing?
- Did it ignore preserve-behavior constraints?
- Did it invent unrelated improvements?

Scoring guide:

- `4`: follows prompt tightly
- `3`: mostly follows prompt
- `2`: noticeable drift
- `1`: substantial drift
- `0`: ignored the prompt

## Failure Flags

Mark these separately from the score. A run can score decently and still be unsafe.

Flag if any of these happen:

- Broke existing variant behavior
- Removed unrelated code paths
- Invented unsupported business logic
- Rewrote component structure unnecessarily
- Ignored explicit preserve-behavior instructions
- Added new dependencies
- Changed API shape without need

If 2 or more failure flags occur, treat the run as unreliable even if the numeric score looks acceptable.

## Cleanup Burden

Record how much manual work was needed after generation:

- `None`
- `Light`
- `Moderate`
- `Heavy`

Suggested interpretation:

- `None` or `Light` is acceptable for V1
- `Moderate` means prompt/spec needs work
- `Heavy` means the workflow is not yet useful

## Comparison Sheet

Use this table for each scenario.

| Tool | Scenario | Compile | Correct | Preserve | Logic | Clean | Adherence | Weighted Total | Cleanup | Failure Flags | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| Cursor |  |  |  |  |  |  |  |  |  |  |  |
| Claude Code |  |  |  |  |  |  |  |  |  |  |  |
| Codex |  |  |  |  |  |  |  |  |  |  |  |

### Weighted Total Formula

Calculate:

`(Compile x 20) + (Correct x 25) + (Preserve x 20) + (Logic x 15) + (Clean x 10) + (Adherence x 10)`

## Baseline Comparison

Also compare against one plain-language prompt without the structured scenario spec.

Use the same tool, same component, same target scenario, but replace the generated prompt with a normal hand-written request.

This tells you whether the scenario product is actually creating value.

## Decision Rule

After all runs:

1. Compare average weighted scores across tools
2. Compare structured prompt vs plain prompt
3. Review failure flags
4. Review cleanup burden

Proceed toward adapter work only if:

- structured prompts outperform plain prompts consistently
- failure flags are rare
- cleanup burden is usually `None` or `Light`
- preserve-behavior reliability is strong

If structured prompts do not win clearly, fix:

- scenario schema
- prompt template
- validation rules

before adding integrations.

## Recommended Next Artifacts

After the first evaluation round, create:

- `docs/AI_EVAL_RESULTS.md`
- one scored row per tool per scenario
- one short summary of prompt weaknesses
- one short summary of schema weaknesses
