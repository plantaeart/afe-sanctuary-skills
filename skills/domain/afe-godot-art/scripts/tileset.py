#!/usr/bin/env python3
"""A tile atlas and a Godot TileSet from a text spec: the agent draws each tile as rows of characters.

Usage: tileset.py <spec.json> <game> [--check]

Spec (JSON), the palette as in sprite.py:
  {
    "tile_size": 8,
    "columns": 4,
    "palette": {"g": "#38b764", "d": "#566c86"},
    "tiles": {"grass": ["gggggggg", ...8 rows...], "dirt": [...]}
  }
"tile_size" is the pixel size of a square tile, "columns" (default 8, at most the tile count) is the atlas width in tiles.
Every tile is tile_size rows of tile_size characters. Tiles go into the atlas in spec order, left to right, top to bottom.
Writes <game>/assets/tiles/<name>.png and <name>.tres (a TileSet with one atlas source, one tile per spec tile, in that
order; the tile at column c, row r is Vector2i(c, r)); <name> is the spec file name without .tileset.json or .json.
--check writes nothing: it exits 1 when the atlas or the .tres is missing or is not what the spec renders to.
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sprite import SpecError, parse_color, render_frame  # noqa: E402


def render(spec, name):
    """Returns (atlas image, .tres text); raises SpecError naming the tile and row that is wrong."""
    if not isinstance(spec, dict) or not isinstance(spec.get("palette"), dict) or not isinstance(spec.get("tiles"), dict):
        raise SpecError('the spec needs "tile_size", a "palette" and a "tiles" object')
    size = spec.get("tile_size")
    if not isinstance(size, int) or isinstance(size, bool) or size < 1:
        raise SpecError('"tile_size" is the pixel size of a square tile, like 16')
    tiles = spec["tiles"]
    if not tiles:
        raise SpecError("no tiles")
    columns = spec.get("columns", min(8, len(tiles)))
    if not isinstance(columns, int) or isinstance(columns, bool) or not 1 <= columns <= len(tiles):
        raise SpecError(f'"columns" is a whole number from 1 to the tile count ({len(tiles)})')
    palette = {".": (0, 0, 0, 0)}
    for key, value in spec["palette"].items():
        if len(key) != 1:
            raise SpecError(f"palette key '{key}' must be one character")
        palette[key] = parse_color(key, value)
    rows = -(-len(tiles) // columns)
    atlas = Image.new("RGBA", (columns * size, rows * size))
    cells = []
    for i, (tile, art) in enumerate(tiles.items()):
        image = render_frame(palette, f"tile '{tile}'", art)
        if image.size != (size, size):
            raise SpecError(f"tile '{tile}' is {image.width}x{image.height}, tile_size is {size}")
        atlas.paste(image, (i % columns * size, i // columns * size))
        cells.append(f"{i % columns}:{i // columns}/0 = 0")
    tres = "\n".join(
        [
            "[gd_resource type=\"TileSet\" load_steps=3 format=3]",
            "",
            f'[ext_resource type="Texture2D" path="res://assets/tiles/{name}.png" id="1_atlas"]',
            "",
            '[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_1"]',
            'texture = ExtResource("1_atlas")',
            f"texture_region_size = Vector2i({size}, {size})",
            *cells,
            "",
            "[resource]",
            f"tile_size = Vector2i({size}, {size})",
            'sources/0 = SubResource("TileSetAtlasSource_1")',
            "",
        ]
    )
    return atlas, tres


def main(argv):
    parser = argparse.ArgumentParser(description="A tile atlas and a Godot TileSet from a text spec")
    parser.add_argument("spec")
    parser.add_argument("game")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    spec_path = Path(args.spec)
    name = spec_path.name.removesuffix(".json").removesuffix(".tileset")
    try:
        atlas, tres = render(json.loads(spec_path.read_text()), name)
    except (SpecError, OSError, json.JSONDecodeError) as error:
        print(f"tileset: {error}", file=sys.stderr)
        return 1
    out = Path(args.game) / "assets" / "tiles"
    png, res = out / f"{name}.png", out / f"{name}.tres"
    if args.check:
        stale = []
        if not png.exists():
            stale.append(f"{png.name} is missing")
        else:
            found = Image.open(png).convert("RGBA")
            if found.size != atlas.size or found.tobytes() != atlas.tobytes():
                stale.append(f"{png.name} is not what {spec_path.name} renders to")
        if not res.exists():
            stale.append(f"{res.name} is missing")
        elif res.read_text() != tres:
            stale.append(f"{res.name} is not what {spec_path.name} renders to")
        for line in stale:
            print(f"tileset: {line}", file=sys.stderr)
        return 1 if stale else 0
    out.mkdir(parents=True, exist_ok=True)
    atlas.save(png)
    res.write_text(tres)
    print(f"{png}: {atlas.width}x{atlas.height}, {len(json.loads(spec_path.read_text())['tiles'])} tiles; {res}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
