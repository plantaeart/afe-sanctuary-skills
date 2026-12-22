---
name: afe-godot-art
description: Use when making or importing art or sound for a Godot 4 game - pixel-art sprites and frame animations, tilesets, low-poly 3D models with animation clips, sound effects and chiptune music loops written as code (no paid service, same input gives the same file).
license: MIT
compatibility: Needs python3 with Pillow and NumPy, node (sfx with jsfxr, 3D models with three.js and glTF-Transform, and the record of what was made), ffmpeg for OGG output, and godot on the PATH.
---

# Art and sound

Sprites, animations and sound are **written as code** by the agent: a spec file in, a PNG or WAV out, deterministic. `S` below is this skill's `scripts/` folder; `art.sh` is `bash S/art.sh <sprite|tileset|model|sfx|music> <game> ...` (`<game>` = the folder with `project.godot`). If the project wraps it in its own command (justfile, Makefile), use that.

| Job                                         | Tool                      | How                                                         |
| ------------------------------------------- | ------------------------- | ----------------------------------------------------------- |
| Pixel-art sprites and frame animations      | `art.sh sprite`           | a JSON spec of character grids, one sheet per animation     |
| Tilesets (atlas PNG and Godot `TileSet`)    | `art.sh tileset`          | a JSON spec of character grids, one per tile                |
| Low-poly 3D models and their animations     | `art.sh model`            | a JSON spec of primitives, materials and clips, to a `.glb` |
| Sound effects                               | `art.sh sfx`              | sfxr presets (jsfxr), seeded                                |
| Music loops                                 | `art.sh music`            | a JSON score rendered by a chiptune synth                   |
| Every asset whose spec was edited           | `art.sh --outdated`       | makes them again from `assets/source/` (see Edited specs)   |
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
6. **Look at it in a running scene**: `shot.sh <game> <scene> --overview` (skill `afe-godot-testing`), then open the PNGs. Art nobody looked at in a running scene is not done.
7. **Specs**: an art spec states what a test can prove (frame count, size, animation list of a resource). The look is the user's call.

Each `art.sh` run keeps its source in `assets/source/` (`<name>.json` sprite spec, `<name>.tileset.json`, `<name>.model.json`, `<name>.music.json` score, `<name>.sfx.json` preset and seed): commit them. `afe-godot-verify`'s `art` step fails when a spec no longer renders to its file, or a `.glb` has no mesh.

## Edited specs

**After editing anything in `assets/source/`, run `art.sh --outdated <game>`** (`just art --outdated <game>`), then import. It makes again, with no model involved, every asset whose spec changed or whose file is missing, and prints one line per asset that was not up to date. It compares contents with `assets/source/art.lock`, the record each `art.sh` run updates: dates mean nothing. Commit `art.lock` with the specs; never edit it by hand. `--dry-run` only says what would happen.

| Line     | Means                                                                                                    | You                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `made`   | made again from its edited spec                                                                          | import, look at it                                                  |
| `left`   | the file was changed by hand, or there is no record and it is not what the spec renders to; not touched | **ask the user**: keep the file, or run the command the line gives, which overwrites it. Never force it on your own |
| `failed` | the spec is wrong; the others were still made                                                            | fix the spec, run it again                                          |
| `old`    | a sheet the spec has no animation for                                                                    | check that nothing uses it, ask before deleting it                  |
| `record` | `art.lock` is damaged (a merge conflict): nothing is recorded until it is repaired                       | take it back from git, or delete it and run the command again       |

Exit 0: nothing is left to do; 1: something was left alone or failed (with `--dry-run`, also when something is to be made again); 2: usage. A sound effect is made with the preset and seed its spec says; for a new seed, run `art.sh sfx` with `--seed`.

## Tilesets

`art.sh tileset <game> <name>.tileset.json` writes `assets/tiles/<name>.png` (the atlas) and `<name>.tres`, a `TileSet` with one atlas source and one tile per spec tile: use it as the `tile_set` of a `TileMapLayer`. Tiles fill the atlas in spec order, left to right (`columns` per row); the tile at column c, row r is `Vector2i(c, r)`. Palette and characters as in a sprite spec; every tile is `tile_size` rows of `tile_size` characters.

```json
{
  "tile_size": 4,
  "columns": 2,
  "palette": { "g": "#38b764", "d": "#566c86" },
  "tiles": {
    "grass": ["gggg", "gggg", "gggg", "gggg"],
    "dirt": ["dddd", "d..d", "d..d", "dddd"]
  }
}
```

`art.sh tileset <game> <spec> --check` renders in memory and fails when the files differ (the gate runs it). Collision, terrain rules and physics layers are not in the spec: add them in a script or the editor. Read the atlas PNG to see it (scale it up first for 8 px tiles).

## 3D models

`art.sh model <game> <name>.model.json` writes `assets/models/<name>.glb` (three.js, then glTF-Transform dedup, weld and prune) and keeps the spec. Deterministic: same spec, same bytes. Lengths are metres, angles degrees. Needs `three`, `@gltf-transform/core` and `@gltf-transform/functions`: in `.cache/model/node_modules` of the folder that holds `.agents/` (where a project's setup recipe installs them), in the current folder's `node_modules`, or `MODEL_NODE_MODULES=/path/to/node_modules`.

- `parts`: a tree (`children`); each has a unique `name` (letters, digits, `_`, `-`), optional `shape` (no shape = an empty group), `position`, `rotation`, `scale`, `material`. Shapes: `box {size [x,y,z]}`, `sphere {radius}`, `cylinder {radius, height}`, `cone {radius, height}`, `plane {size [x,z]}` (flat, facing up), `torus {radius, tube}`; `segments` (default 16) sets the smoothness.
- `materials`: name to `{color, roughness, metalness, emissive}` (`#rrggbb`; roughness and metalness 0 to 1). A part with none gets a light grey.
- `clips`: name to `{loop, tracks}`; a track is `{part, property: position|rotation|scale, times, values}`, one `[x, y, z]` per time (rotation in degrees). A looping clip imports into Godot as an `AnimationPlayer` animation with loop on.
- `budget`: `{maxTriangles, maxBytes}`, default 10000 and 500000. Over it, the tool stops with the numbers: use fewer segments or parts.

```json
{
  "materials": { "wood": { "color": "#8b5a2b", "roughness": 0.8 }, "gold": { "color": "#d4af37", "metalness": 1 } },
  "parts": [
    { "name": "Crate", "children": [
      { "name": "Body", "shape": "box", "material": "wood", "position": [0, 0.5, 0] },
      { "name": "Knob", "shape": "sphere", "radius": 0.15, "segments": 12, "material": "gold", "position": [0, 1.1, 0] }
    ] }
  ],
  "clips": {
    "spin": { "loop": true, "tracks": [{ "part": "Crate", "property": "rotation", "times": [0, 1], "values": [[0, 0, 0], [0, 360, 0]] }] }
  }
}
```

Look at it: open the `.glb` in a 3D viewer, or in Godot (`godot --headless --path <game> --import` first); then put it in a scene and take its picture with `shot.sh` (skill `afe-godot-testing`). `art.sh model <game> <spec> --check` fails when the `.glb` differs from its spec. Not supported: skinned or rigged models, textures, imported meshes; the look is the user's call.

## Sound effects

`art.sh sfx <game> <preset> <name>.wav [--seed N]` writes `assets/audio/sfx/<name>.wav` (`.ogg` converts with ffmpeg). Needs jsfxr: in `.cache/jsfxr/node_modules` of the folder that holds `.agents/` (where a project's setup recipe installs it), else `npm install jsfxr` in the current folder, or `JSFXR_MJS=/path/to/sfxr.mjs`. Presets: `pickupCoin laserShoot explosion powerUp hitHurt jump blipSelect synth tone click random`. A seed is a sound: same preset and seed, same bytes. Try seeds 1, 2, 3... and keep the one the user likes; write the seed in the spec or file name. Nothing to hear in headless mode: the user listens.

## Music

`art.sh music <game> <score>.json <name>.wav` writes `assets/audio/music/<name>.wav`. Score: `tempo`, `beats_per_bar`, `bars`, optional `seed` (noise), and `tracks`, each `{"wave": "square|triangle|saw|noise", "duty": 0.25, "volume": 0.3, "notes": [["C4", 1], ["R", 1]]}`. A note is `[name, beats]` (`C4`, `F#3`, `Bb2`; `R` is a rest). Every track adds up to exactly `bars * beats_per_bar` beats so the loop closes; the tool refuses a track that does not. Usual layout: lead on a square (duty 0.25 or 0.5), bass on a triangle two octaves lower, drums on short noise. Prefer `.wav` for loops (Godot loops it with `loop_mode` on import); `.ogg` pads the end slightly.

## Never

- Ship art nobody looked at in a running scene.
- Commit generated sheets, atlases or models without their source files in `assets/source/`.
