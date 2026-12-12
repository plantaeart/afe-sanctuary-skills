# {{TITLE}}

A Godot 4 game developed spec-first: the specs are the source of truth of what the game does, and every change starts with its spec.

- Read `specs/INDEX.md` first: it is the map of the game. The spec tool's `show <code>` gives a spec in full (skill `afe-godot-spec`).
- Every change follows: analysis, grill, **spec first, then stop until the user accepts it**, tests red, code green, the verify gate (skill `afe-godot-verify`), hand-over. Never commit unless the user asks (skill `afe-godot-commit`).
- The gate covers import, scripts, lint, unit, scene and e2e. Godot exits with code 0 on script errors: trust the gate, which reads the output, not a bare `godot` run.
- GUT tests live in `test/unit`, `test/scene` and `test/e2e`, named after the test codes of their spec: `func test_t_god_unit_001_...` (skill `afe-godot-testing`). Leave `tests/` alone: it is the folder the Godot AI plugin scans with its own runner.
- Every player-visible change adds a line under `## [Unreleased]` of `CHANGELOG.md` (skill `afe-godot-version`).
