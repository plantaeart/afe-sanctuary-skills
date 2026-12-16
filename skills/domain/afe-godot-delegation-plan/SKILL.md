---
name: afe-godot-delegation-plan
description: Use when the user asks to delegate a feature of a Godot game to another agent, or to prepare or plan a feature "for another agent". Analysis and grilling, an approved plan, then a complete plans/<feature>/ folder of the game (analysis, decisions, phased plan, draft specs with reserved codes, the specs to update) that any agent can implement without the conversation.
license: MIT
compatibility: Needs bash, node (via the afe-spec tool) and the afe-spec and afe-godot-spec skills installed next to this one.
---

# Delegation plan

The output is a folder an implementing agent can work from **alone**: it never saw the conversation. Everything it needs (what exists, what was decided and why, what to build in which order, the specs with their tests) is in `plans/<feature>/` of the game. You write no game code, no test, nothing under `src/`, `scenes/`, `assets/`, `specs/` or `test/`. "Spec tool" below is `afe-godot-spec`'s `scripts/spec.ts`.

## Flow (in order; every gate is a stop)

1. **Context.** Read the game's `AGENTS.md`, `specs/INDEX.md`, then the spec tool's `show <code>` for every spec the feature touches (search the index for its nouns) and the design brief in `docs/design/`. In the plan, each phase's loop is the verify gate with `--no-e2e` and its gate the full gate (`afe-godot-verify`).
2. **Facts.** For each area you do not know, use read-only scout agents in one batch when the harness has them: they return file paths, symbols, line ranges, spec codes, scene structures, existing patterns, and what does _not_ exist. While they run, read the specs yourself. Facts are your job; never ask the user a fact.
3. **Grill** through the harness's question tool, in rounds: each round asks the whole frontier (decisions whose prerequisites are settled), 2 to 5 options each, recommended first and preselected, context (what exists today) at the top of the form. Always include in round 1: the plan layout (one folder, phased) and where the draft specs live (default `plans/<feature>/specs/`). Continue until no branch is open. Record the user's own words when they answer in "Other".
4. **Plan approval.** Show: the folder's file list, the phases with their new spec codes and titles, the existing specs to update, and the decisions you derived yourself (each vetoable). **STOP until approved.** Changes requested: revise, ask again.
5. **Write the folder** (templates in this skill's `templates/`; fill every section, no `<...>` left):
   - `README.md`: status, goal, glossary, reading order, "How to start" for the implementer, new specs table, planned test-code ranges, the check command.
   - `01-analysis.md`: what and why; what exists today with exact paths, symbols, scene nodes, spec codes; patterns to reuse; risks.
   - `02-decisions.md`: every grill question with the answer ("Owner: ..."), then the derived decisions with their why.
   - `03-plan.md`: conventions once; per phase: specs, spec updates, tests first (code and file), numbered steps naming files and scenes, the smoke test the owner runs in the editor.
   - `04-spec-updates.md`: table phase, spec, change, new tests; then the docs to update.
   - `specs/<type dir>/S-GOD-<TYPE>-NNN.md`: one per capability, `status: draft`, in the full shape of `specs/spec-template.json`.
6. **Self-check** (below), then **hand-over**: what was written, the check result, open risks. No commit unless the user asks.

## Codes

- Spec codes: the next free per type, in the order of the phases. Test codes: the spec tool's `next-test <KIND>`, then consecutive per kind across all specs, in phase order. Updates of existing specs that need new tests take codes after the new specs' ones.
- One test code is defined once, in one test file; several specs may name the same code.
- Write in the README that the codes are reserved, not owned, and the date they were free.
- A spec names only tests written in its own phase or an earlier one: a test of a later phase blocks `status <code> implemented` at its phase's gate.

## Writing the specs

Follow skill `afe-godot-spec` ("Writing rules") strictly: one capability per spec (3 to 10 rules); `R` = `When/If ..., the game shall ...`, observable by a player or a test; every rule and invariant covered by an Acceptance item naming its rules in `( )` and tests in `[ ]`; `tests:` equals the codes named; title at most 80 characters, summary at most 140; `refs` only paths that exist today (new files go in the plan, not in `refs`); `related` only live spec codes or the plan's new ones. A rule that names a number is asserted on that number.

## Self-check (all must hold before the hand-over)

- [ ] `bash <this skill>/scripts/check-plan-specs.sh <game> plans/<feature>` prints PASS (it checks the drafts as if approved; copies are removed after).
- [ ] Every grill answer is in `02-decisions.md`, and every decision shows up in a spec rule, a Decision or an Out of scope.
- [ ] Every spec of `04-spec-updates.md` exists (`show <code>`), and each change says which rule and why.
- [ ] No spec of phase N names a test that the plan writes in a later phase.
- [ ] Every test code is in one spec's Acceptance and one row of `03-plan.md` "Tests first", none twice in different files, none already used (`grep -rn <code> test`).
- [ ] Every path cited in the analysis and the plan exists, or is marked "(new)".
- [ ] No contradiction between README, decisions, plan and specs (names, folders, numbers).
- [ ] Nothing outside `plans/<feature>/` changed.

## Never

- Write game code, tests or files in `specs/`: the implementer moves all drafts there at once, still `draft`, so every `related` code exists, then accepts and implements them phase by phase.
- Leave a decision for the implementer to guess: either decided (in a spec) or explicitly out of scope.
- Copy the conversation: write what was decided.
