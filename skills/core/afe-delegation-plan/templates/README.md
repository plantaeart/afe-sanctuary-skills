# <Feature title>

Status: **planned** (analysis, grill and plan approved by the owner on <date>; specs are `draft`).

## Goal

<what the feature gives the user, numbered parts>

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

1. Read the project's agent instructions (AGENTS.md or equivalent) and the skills they route to.
2. Codes are reserved, not owned: before each phase check the spec codes are free and the test codes too; renumber the drafts and `04-spec-updates.md` if taken.
3. Before phase A: move **all** drafts into the project's specs folder at once, still `draft` (so every `related` code exists), regenerate the index, run the spec check. Per phase: apply its rows of `04-spec-updates.md`, then STOP and show that phase's specs to the owner. After acceptance: mark `approved`, write tests red, code, green, mark `implemented`, regenerate the index, run the full verification, review, hand over.
4. Never commit, tag or bump the version unless the owner asks.

## Specs (new)

| Phase | Code | Title |
| ----- | ---- | ----- |

Planned test codes: <ranges> (free on <date>). Check: <the command that validates the drafts>.
