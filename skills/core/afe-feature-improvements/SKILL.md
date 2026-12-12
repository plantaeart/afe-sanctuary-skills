---
name: afe-feature-improvements
description: Per-feature folder with a contract (feature.md) and a short wrap-up reflection (improvements.md) on intent capture, scope creep, wasted cycles and missing skills or rules. Use when starting a feature-sized work session (create the folder) and at its wrap-up (fill the reflection).
license: MIT
---

# Feature improvements

A feature-sized task gets a folder holding two small files:

- `feature.md`: the contract: goal, acceptance, out of scope. Written (or seeded) by the user, read by the agent first.
- `improvements.md`: the reflection the agent fills at wrap-up. Small and concrete; it feeds the next session with what to do differently.

Templates are in `templates/`. Optionally keep a `session.md` log beside them if the project does (see afe-date-in-reports for timestamps).

## Start

1. Find where the project keeps feature work (AGENTS.md / README / existing folders such as `features/`, `docs/features/`, `plans/`). Use its location and numbering scheme; if there is none, ask once or use `features/<NN>-<slug>/`.
2. Create `<feature-folder>/` and copy both templates into it. Never overwrite an existing file.
3. Fill or confirm `feature.md` with the user before coding; a missing contract is the most common source of scope creep.

## Wrap-up

Before declaring done, fill `improvements.md` with one short bullet per observation; delete sections with nothing useful.

- **Intent**: was what you built what was asked? Any scope creep? Was ambiguity settled upfront?
- **Speed**: the most expensive cycle (what happened, root cause, fix) and the shortest path you skipped past.
- **Token or effort waste**: repeated context, over-long reads, avoidable reruns.
- **Skill gaps**: a skill that would have helped, with a one-line benefit.
- **Rule gaps**: a rule that would have prevented a mistake, with the constraint.

## Rules

- Reflect on facts from this session, not generic advice; each bullet must name something that happened.
- Keep it under ~40 lines. A long reflection is not read.
- Proposing a new skill or rule is a suggestion in this file; do not create it unasked.
- Dates come from the clock, not memory.
