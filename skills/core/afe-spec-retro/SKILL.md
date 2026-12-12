---
name: afe-spec-retro
description: "Use when you need to write specs for an area of a project that already exists and has none: read the code, docs and tests, write what the software really does today, tag the tests that prove it. Not for new features (that is afe-spec)."
license: MIT
---

# Spec an existing area (retro-spec)

Read `afe-spec` first (format, statuses, the project's own convention). A retro-spec describes **what the software does today**, proven by tests that already exist. It is not a wish list and not a refactor plan.

## Method, per capability

1. **Pick the area and the spec type** the project's convention uses. List what has no spec yet (the project's audit command if it has one; otherwise compare the code folders, docs and test files against the existing specs). List the capabilities from the docs, the routes or commands, the server code and the UI. One capability = one spec (3 to 10 rules). Set a risk level where the project uses one (security, data loss and trust boundaries are the highest).
2. **Read the code and the existing tests of the capability**, not only the docs: the docs can be stale. Where docs and code disagree, the code (and a passing test) is the behavior; report the gap in the hand-over and fix the doc only if the user asks.
3. **Write the rules from observed behavior**: status codes, message keys, state fields, limits (constants), refusals. Quote the real identifiers. A rule you cannot point to in code or a test is not written; list it in the hand-over.
4. **Link existing tests, tag them**: for each rule find the test that proves it and give it a test code at the start of its title, using the project's scheme and its "next free code" tool or the highest code plus one. A title change is the only edit to a test; never change its body to fit the spec. If the title is referenced by a doc or a name filter, update that reference.
5. **No test proves a rule?** Either write the test now (from the spec; it must pass against current behavior) or leave the spec at the status below "implemented" with the missing test codes planned in Acceptance, and list the gap in the hand-over. Never mark a spec implemented with an unproven rule, and never delete a rule only because nothing tests it.
6. **Bugs found**: a behavior that is clearly a bug is not blessed and not written. Report it in the hand-over; write the intended rule only if the user said so.
7. Move the spec to its final status and rebuild the index and run the project's spec check, if it has them.

## Rules for the work

- Parallel runs (subagents) split by **spec type** (each owns its folder) and by **test file** (a test file is retitled by exactly one agent). Test-code numbers are allocated from disjoint ranges given in the brief, so two agents never take the same code; run the check at the end.
- Only retitle tests that a rule really needs; do not tag everything. Untagged tests stay valid. A tagged title that names no spec is an orphan and fails the check. Run the project's formatter on each retitled test file: longer titles reflow.
- Specs say nothing about the version of a tool, engine or adapter; describe a limit by its behavior.
- Do not touch behavior, doc content or test bodies in a retro-spec pass. If the code needs a fix, report it.
- Hand over per area: specs written, tests tagged, behaviors left out because nothing proves them, bugs seen, anything not proven.
