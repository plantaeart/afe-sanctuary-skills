# {{TITLE}}

A Godot 4 game developed spec-first: the specs are the source of truth of what the game does, and every change starts with its spec.

- Read `specs/INDEX.md` first: it is the map of the game. The spec tool's `show <code>` gives a spec in full (skill `afe-godot-spec`).
- Every change follows: analysis, grill, **spec first, then stop until the user accepts it**, tests red, code green, the verify gate (skill `afe-godot-verify`), hand-over. Never commit unless the user asks (skill `afe-godot-commit`).
- **Look at what you built.** After any change a player can see, take pictures (`just shot <this folder> --overview`, or `shot.sh` of the skill `afe-godot-testing`; the gate's `look` step takes them too), open each PNG with your file tool, list what looks wrong against what was asked (starting view, sky or background, lighting, scale, empty areas, text cut off or oversized, overlaps), fix it and look again. The hand-over names the pictures you opened. Say the look was not checked only when the tool reports no display (exit 3). The user judges feel and performance.
- The gate covers import, scripts, art, lint, unit, scene, e2e and look. Godot exits with code 0 on script errors: trust the gate, which reads the output, not a bare `godot` run.
- GUT tests live in `test/unit`, `test/scene` and `test/e2e`, named after the test codes of their spec: `func test_t_god_unit_001_...` (skill `afe-godot-testing`).
- Every player-visible change adds a line under `## [Unreleased]` of `CHANGELOG.md` (skill `afe-godot-version`).
