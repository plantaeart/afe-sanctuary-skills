---
name: afe-gpui-testing
description: "Use when writing or fixing tests of a Rust app built on GPUI (or a component kit over it), or checking how its screens look: headless behaviour tests with test-support, clicking and typing through screens on a fake backend, design checks (contrast, sizes, layering), offscreen screenshots without a window, and translation completeness."
license: MIT
compatibility: Needs cargo and the project's GPUI crates with their test-support feature. Offscreen pictures need a headless renderer (a GPU or a software one).
---

# GPUI testing

Red, green, one slice at a time: skill `afe-testing`. Code for each kind below: `references/patterns.md`. GPUI's API changes between releases: **read the pinned version's source** before trusting a name here, and never bump the version to get a test helper.

## Set up

- Enable `test-support` on the GPUI crates in `[dev-dependencies]` only.
- Put the screens in a library crate, generic over a **backend trait** (storage, clock, network, platform). The app passes the real one, tests and pictures a fake with made-up data. Test doubles go only at that seam.

## Which test proves what

| Kind | Proves | Where |
| --- | --- | --- |
| behaviour | one component: what a user can and cannot do (disabled, focus, keys) | `tests/behaviour.rs` |
| screen flow | clicks and typing through real screens change the model | `tests/screens.rs` |
| design | contrast, control sizes, breakpoints, motion, layering: pure functions and source scans | `tests/design.rs` |
| words | every language has every key with the same placeholders | `tests/words.rs` |
| pictures | how it looks: offscreen PNGs that you open | `examples/shots.rs` |

Most logic needs none of these: a pure function tested in the core crate is cheaper.

## Behaviour and screen flows

- `debug_selector` on what a test must find; `debug_bounds` then `simulate_click` at its center, so a covered or missing control fails like it would for a user. Assert on the model or on what is shown, never on view internals.
- `run_until_parked` after every action; time passes with `executor().advance_clock`, never `sleep`.
- Initialise the kit (`init`, theme) as `main` does, and turn reduced motion on.
- The test window starts behind: activate it if focus or timers depend on it. Size it tall enough for the whole page (what is not painted has no bounds), and repeat key flows at phone width.
- A button often acts on **key up**: dispatch the key down and the key up.
- Fix language, clock and data in the fake, so no test depends on the machine.

## Design checks

Test the tokens, not the pixels: every theme in light and dark keeps text at 4.5:1 and marks at 3:1, touch targets are at least 44, each state has a word or icon besides its colour, motion is zero when reduced. A source scan keeps layers honest (only the base module imports the component library). Collect all failures, then assert the list is empty.

## Pictures

Draw every screen and state on the fake backend with a headless context, dark and light, at the narrowest and a normal width, then **open each PNG**: clipped or overflowing text, unreadable colours, wrong state. A list of `(name, scenario, height)` kept in the fake feeds this, and any on-device screenshot scenes. Made-up data only; write outside the repo.

## Words

Load the locale tables; assert every language has exactly the base language's keys, none empty, same `%{name}` placeholders, and that every key named in the sources exists.

## Do not

- Assert wording, colours or layout numbers that the design is free to change.
- Call a screen done from green tests alone.
- Give tests the user's real data folder, network or clock.
