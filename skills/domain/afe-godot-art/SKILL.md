---
name: afe-godot-art
description: Use when making or importing art or sound for a Godot 4 game - pixel-art sprites and frame animations, sound effects and chiptune music loops written as code (no paid service, same input gives the same file), 3D models from Blender - and when driving the Godot editor or Blender through MCP servers.
license: MIT
compatibility: Needs python3 with Pillow and NumPy, node (sfx; `npm install jsfxr`), ffmpeg for OGG output, and godot on the PATH. Optional - Godot AI and Blender MCP servers.
---

# Art, sound and MCP servers

Sprites, animations and sound are **written as code** by the agent: a spec file in, a PNG or WAV out, deterministic. `S` below is this skill's `scripts/` folder; `art.sh` is `bash S/art.sh <sprite|sfx|music> <game> ...` (`<game>` = the folder with `project.godot`). If the project wraps it in its own command (justfile, Makefile), use that.

| Job                                         | Tool                      | How                                                         |
| ------------------------------------------- | ------------------------- | ----------------------------------------------------------- |
| Scenes, nodes, scripts in the open editor   | Godot AI (MCP)            | its MCP tools; the editor must be open on the game          |
| Pixel-art sprites and frame animations      | `art.sh sprite`           | a JSON spec of character grids, one sheet per animation     |
| Sound effects                               | `art.sh sfx`              | sfxr presets (jsfxr), seeded                                |
| Music loops                                 | `art.sh music`            | a JSON score rendered by a chiptune synth                   |
| 3D models and scenes                        | Blender MCP               | its MCP tools; Blender must be open with its addon          |
| Run the game, read errors, import assets    | the `godot` command line  | skills `afe-godot-testing`, `afe-godot-verify`              |

## Sprites and animations (2D)

1. **Take the numbers from the art spec or brief**: frame size (16 to 32 px suits 640x360), palette, animations and frame counts. One palette per game (8 to 16 colours) in every spec file.
2. **Write the spec** `<name>.json` (keep it in `assets/source/`): `palette` maps one character to a colour (`#rrggbb`, `#rrggbbaa`, `null` = transparent; `.` is transparent by default); each animation is a list of frames; each frame a list of rows, one character per pixel. All frames of an animation have the same size.

   ```json
   {
     "palette": { "k": "#1a1c2c", "g": "#38b764", "w": "#f4f4f4" },
     "animations": {
       "idle": [
         ["..kkkk..", ".kggggk.", ".kgwkgk.", ".kggggk.", "..kggk..", "..k..k.."],
         ["........", "..kkkk..", ".kggggk.", ".kgwkgk.", ".kggggk.", "..k..k.."]
       ]
     }
   }
   ```

   A walk cycle is 4 to 8 frames: draw contact and passing poses, shift the body one pixel up on passing frames, keep the head and palette identical. Copy the previous frame and change only what moves.
3. **Render and look**: `art.sh sprite <game> hero.json --preview /tmp/hero.png`, then read the preview PNG (8x on grey). It writes `assets/sprites/<name>_<animation>.png` and prints the frame count. A wrong row width, unknown character or frames of different sizes stop it, naming frame and row: fix the spec, rerun.
4. **Import**: `godot --headless --path <game> --import`. Pixel art needs the nearest texture filter (`rendering/textures/canvas_textures/default_texture_filter=0`).
5. **Animate**: build a `SpriteFrames` from the sheet, then give it to an `AnimatedSprite2D`:

   ```sh
   godot --headless --path <game> --script S/sheet2frames.gd -- --sheet res://assets/sprites/hero_idle.png --frames 2 --out res://assets/sprites/hero_idle.tres --fps 8
   ```

   `--name run` names the animation; `--no-loop` for a one-shot. It refuses a sheet whose width is not a multiple of the frame count.
6. **Look at it in a running scene**: with a display, `godot --path <game> --write-movie frame.png --quit-after 3` and read the PNG, or a Godot AI playtest screenshot. Art nobody looked at in a running scene is not done.
7. **Specs**: an art spec states what a test can prove (frame count, size, animation list of a resource). The look is the user's call.

Each `art.sh` run keeps its source in `assets/source/` (`<name>.json` sprite spec, `<name>.music.json` score, `<name>.sfx.json` preset and seed): commit them. `afe-godot-verify`'s `art` step fails when a spec no longer renders to its sheet: after changing a spec, run `art.sh sprite` again.

## Sound effects

`art.sh sfx <game> <preset> <name>.wav [--seed N]` writes `assets/audio/sfx/<name>.wav` (`.ogg` converts with ffmpeg). Needs jsfxr: `npm install jsfxr` in the current folder (or `JSFXR_MJS=/path/to/sfxr.mjs`). Presets: `pickupCoin laserShoot explosion powerUp hitHurt jump blipSelect synth tone click random`. A seed is a sound: same preset and seed, same bytes. Try seeds 1, 2, 3... and keep the one the user likes; write the seed in the spec or file name. Nothing to hear in headless mode: the user listens.

## Music

`art.sh music <game> <score>.json <name>.wav` writes `assets/audio/music/<name>.wav`. Score: `tempo`, `beats_per_bar`, `bars`, optional `seed` (noise), and `tracks`, each `{"wave": "square|triangle|saw|noise", "duty": 0.25, "volume": 0.3, "notes": [["C4", 1], ["R", 1]]}`. A note is `[name, beats]` (`C4`, `F#3`, `Bb2`; `R` is a rest). Every track adds up to exactly `bars * beats_per_bar` beats so the loop closes; the tool refuses a track that does not. Usual layout: lead on a square (duty 0.25 or 0.5), bass on a triangle two octaves lower, drums on short noise. Prefer `.wav` for loops (Godot loops it with `loop_mode` on import); `.ogg` pads the end slightly.

Tiles: put a tileset sheet in `assets/tiles/`; build the `TileSet` atlas source in the editor or with Godot AI, at the tile size of the brief.

## Blender to Godot (3D)

Blender open with its MCP addon. Model with `execute_blender_code` (you write the Python) and look at the result with the server's screenshot tool. Free assets via the server's search/import tools (Poly Haven, Sketchfab); AI generators spend money and need keys: ask first. Export a `.glb` into `assets/models/` (Godot imports glTF) and keep `.blend` sources in `assets/source/`.

## Driving Godot AI (editor MCP plugin)

- The editor must be open on the game with the plugin enabled; its MCP entry is written by its dock (Configure), never by hand. Check your harness's MCP list to see whether it answers.
- Scenes and nodes: ask for the tree first, change a little, look again. For precise, reviewable changes write `.tscn` and `.gd` by hand; use the plugin for the open scene and for playing.
- Playtests: run the game, press keys, read **state** (a position, a score), never timing: each key press is a round trip. When requests time out, stop the game and run it again.
- Its own test runner scans `tests/`: leave that folder to it. Spec tests are GUT, in `test/`.
- It does not edit `project.godot`: do that by hand.

## Never

- Ship art nobody looked at in a running scene.
- Commit generated sheets without their source files in `assets/source/`.
