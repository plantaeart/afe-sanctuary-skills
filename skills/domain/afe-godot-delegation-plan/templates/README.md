# <Feature title>

Status: **planned** (analysis, grill and plan approved by the owner on <date>; specs are `draft`).

## Goal

<what the feature gives the player or the team, numbered parts>

## Glossary

| Term | Means |
| ---- | ----- |

## Reading order

1. `01-analysis.md`: what exists today, patterns to reuse, risks.
2. `02-decisions.md`: every decision of the grill and the derived ones. Do not reopen them without the owner.
3. `03-plan.md`: phases, each with files, tests first, steps, gate, smoke test.
4. `04-spec-updates.md`: the existing specs to change, and how.
5. `specs/`: the new specs, as drafts, with their planned test codes.

## How to start (the implementing agent)

1. Read the game's `AGENTS.md` and the skills it names (`afe-godot-spec`, `afe-godot-testing`, `afe-godot-verify`).
2. Codes are reserved, not owned: before each phase check that the spec codes are free (`ls specs/<type>/`) and the test codes too (spec tool: `next-test <KIND>`); renumber the drafts and `04-spec-updates.md` if taken.
3. Before phase A: move **all** drafts to `specs/<type dir>/` at once, still `draft`, then spec tool `index` and `check`. Per phase: apply its rows of `04-spec-updates.md`, then STOP and show that phase's specs to the owner through the question tool. After acceptance: `status <code> approved`, tests red, code green, `status <code> implemented`, `index`, the verify gate, hand-over.
4. Never commit, tag or bump the version unless the owner asks.

## Specs (new)

| Phase | Code | Title |
| ----- | ---- | ----- |

Planned test codes: <ranges> (free on <date>). Check: `bash <afe-godot-delegation-plan>/scripts/check-plan-specs.sh . plans/<feature>`.
