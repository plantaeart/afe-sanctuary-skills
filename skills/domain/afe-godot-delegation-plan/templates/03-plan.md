# Plan

Phases in order; each ends at its gate: the full verify gate green (`afe-godot-verify`), a cleanup pass on the diff, a hand-over. Inside a phase, the gate with `--no-e2e` is the loop and the full gate the check. No phase starts its code before the owner accepted that phase's specs.

Conventions for every phase (the game's `AGENTS.md`): test first with the spec's test codes; GUT tests in `test/unit`, `test/scene`, `test/e2e`; scripts in `src/`, scenes in `scenes/`, assets in `assets/`; every player-visible change adds a CHANGELOG line under `## [Unreleased]`; the design brief in `docs/design/` is updated in the same phase.

---

## Phase A: <name>

Specs: <codes>. Updates (`04-spec-updates.md`): <codes>.

### Tests first

| Code               | File                       |
| ------------------ | -------------------------- |
| `T-GOD-UNIT-<nnn>` | `test/unit/test_<name>.gd` |

### Steps

1. <file, scene or asset: what changes>

### Smoke test (owner, in the editor)

<what to run and the expected result>

---

## Appendix: <numbers, data lists, asset lists>
