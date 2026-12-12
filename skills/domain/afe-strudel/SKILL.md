---
name: afe-strudel
description: Use when the user wants music, a beat, a melody or a track made, changed or remixed with Strudel (live-coding patterns written as JavaScript). Writes the code, checks it evaluates and produces notes, saves it as a track file, and tells the user how to play it and which sounds it needs.
license: MIT
compatibility: The check script needs node and the @strudel/core, @strudel/mini, @strudel/tonal and @strudel/transpiler npm packages installed in the current folder. Playback needs a Strudel REPL or player.
---

# Strudel music

Strudel is a pattern language for music written as JavaScript text (strudel.cc). You cannot hear the result: say so, and let the user judge by ear.

## Workflow

1. Write the track as Strudel code (see [Syntax](#syntax)). Keep it under 20000 characters, one top-level `stack`.
2. Save it as a text file `<slug>.strudel.txt` (lowercase, words joined by `-`) in the folder the user works in, or the one the project uses for tracks.
3. Check it: `node <this skill>/scripts/strudel-check.mjs <file>` from a folder where the packages are installed (`npm install @strudel/core @strudel/mini @strudel/tonal @strudel/transpiler`). The last stdout line is JSON; it must say `"ok":true`. On `"ok":false` read `error`, fix the code, check again. Never hand over a track that did not pass. The check evaluates the code: only check code you wrote or read.
4. Say in one line what the track is and which sounds it needs (see [Sounds](#sounds)), and how to play it: paste the file's content into the Strudel REPL (strudel.cc) or the project's player.

## Remix

A request to remix a track carries its path and code. Change something interesting, keep its character, save as a **new** file (`<slug>-remix.strudel.txt`), check, hand over. Never overwrite the original.

## Sounds

| Source                 | Works                                                                  |
| ---------------------- | ---------------------------------------------------------------------- |
| Built-in synths        | `sine`, `sawtooth`, `square`, `triangle`, `supersaw`, noise. No drums. Works offline |
| Drum kit and samples   | `bd`, `sd`, `cp`, `hh`, `oh`; dirt-samples; drum machines (`.bank("RolandTR909")`), `piano`. Loaded from the network by the REPL |

When a track uses drums or samples, tell the user they need a sample-capable player. A sound the player does not have is silent or an error. If the user needs to work offline, write synth-only tracks.

## Syntax

```js
s("bd*4, ~ cp ~ cp, hh*8")            // sounds: * repeat, ~ rest, , layers
note("c3 e3 g3 <c4 b3>")              // notes; <a b> alternates each cycle
n("0 2 4 7").scale("g:minor").s("sawtooth")   // scale degrees
stack(a, b, c)                        // play together;  cat(a, b)  one after another
note("c2*8").s("sawtooth").lpf(sine.range(300, 2000).slow(4))  // effects follow the sound
.gain(.8).pan(sine).delay(.4).room(.5).attack(.01).release(.2)
.cpm(130 / 4)                         // tempo: beats per minute / 4 for 4/4 music
n("0 [2 4]*2 <5 7>(3,8)").every(4, x => x.rev())   // [ ] groups, (3,8) euclidean rhythm
```

Structure a song with `cat`/`<>` or by `.slow(n)` layers.

## Rules

- Never use `setcps` and `.cpm` together; pick `.cpm(...)`.
- No `hush()` and no visualizers (`.scope()`, `.pianoroll()`, `.punchcard()`) unless the user's player expects them: the file is a track, not a session.
- No network, files or browser APIs in the code: it only builds patterns.
