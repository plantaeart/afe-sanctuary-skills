#!/usr/bin/env python3
"""Pixel-art sprite sheets from a text spec: the agent draws each frame as rows of characters.

Usage: sprite.py <spec.json> <out_dir> [--preview preview.png --scale N] [--check]

Spec (JSON):
  {
    "palette": {"k": "#1a1c2c", "r": "#b13e53ff", ".": null},
    "animations": {"idle": [["..kk..", ".krrk."], ["..kk..", ".krrk."]]}
  }
A palette key is one character; its colour is "#rrggbb", "#rrggbbaa" or null (transparent). "." is transparent unless
the palette says otherwise. Every frame of an animation has the same width and height.
Writes <out_dir>/<spec name>_<animation>.png: the frames side by side, which sheet2frames.gd turns into SpriteFrames
(--frames = the frame count printed here). --preview writes every animation as one row, scaled, on a grey background.
--check writes nothing: it exits 1 when a sheet in <out_dir> is missing or is not what the spec renders to.
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image


class SpecError(Exception):
    pass


def parse_color(key, value):
    if value is None:
        return (0, 0, 0, 0)
    text = value[1:] if isinstance(value, str) and value.startswith("#") else ""
    if len(text) not in (6, 8) or any(c not in "0123456789abcdefABCDEF" for c in text):
        raise SpecError(f"palette '{key}': '{value}' is not #rrggbb, #rrggbbaa or null")
    channels = [int(text[i : i + 2], 16) for i in range(0, len(text), 2)]
    red, green, blue, alpha = channels + [255] * (4 - len(channels))
    return (red, green, blue, alpha)


def render_frame(palette, where, rows):
    if not isinstance(rows, list) or not rows or not all(isinstance(r, str) and r for r in rows):
        raise SpecError(f"{where}: a frame is a non-empty list of non-empty rows")
    width = len(rows[0])
    image = Image.new("RGBA", (width, len(rows)))
    for y, row in enumerate(rows):
        if len(row) != width:
            raise SpecError(f"{where} row {y}: width {len(row)}, row 0 has {width}")
        for x, char in enumerate(row):
            if char not in palette:
                raise SpecError(f"{where} row {y} col {x}: '{char}' is not in the palette")
            image.putpixel((x, y), palette[char])
    return image


def render(spec):
    """Returns {animation: [frame images]}; raises SpecError naming the frame and row that is wrong."""
    if not isinstance(spec, dict) or not isinstance(spec.get("palette"), dict) or not isinstance(spec.get("animations"), dict):
        raise SpecError('the spec needs a "palette" and an "animations" object')
    palette = {"." : (0, 0, 0, 0)}
    for key, value in spec["palette"].items():
        if len(key) != 1:
            raise SpecError(f"palette key '{key}' must be one character")
        palette[key] = parse_color(key, value)
    if not spec["animations"]:
        raise SpecError("no animations")
    sheets = {}
    for name, frames in spec["animations"].items():
        if not isinstance(frames, list) or not frames:
            raise SpecError(f"animation '{name}' needs at least one frame")
        images = [render_frame(palette, f"{name} frame {i}", rows) for i, rows in enumerate(frames)]
        if any(image.size != images[0].size for image in images):
            sizes = ", ".join(f"{i}: {im.width}x{im.height}" for i, im in enumerate(images))
            raise SpecError(f"animation '{name}' frames differ in size ({sizes})")
        sheets[name] = images
    return sheets


def sheet(images):
    out = Image.new("RGBA", (images[0].width * len(images), images[0].height))
    for i, image in enumerate(images):
        out.paste(image, (i * image.width, 0))
    return out


def preview(sheets, scale):
    gap = scale * 2
    strips = [sheet(images).resize((images[0].width * len(images) * scale, images[0].height * scale), Image.Resampling.NEAREST) for images in sheets.values()]
    out = Image.new("RGBA", (max(s.width for s in strips) + gap * 2, sum(s.height + gap for s in strips) + gap), (90, 90, 90, 255))
    y = gap
    for strip in strips:
        out.alpha_composite(strip, (gap, y))
        y += strip.height + gap
    return out


def main(argv):
    parser = argparse.ArgumentParser(description="Pixel-art sprite sheets from a text spec")
    parser.add_argument("spec")
    parser.add_argument("out_dir")
    parser.add_argument("--preview")
    parser.add_argument("--scale", type=int, default=8)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    try:
        spec_path = Path(args.spec)
        sheets = render(json.loads(spec_path.read_text()))
    except (SpecError, OSError, json.JSONDecodeError) as error:
        print(f"sprite: {error}", file=sys.stderr)
        return 1
    out_dir = Path(args.out_dir)
    if args.check:
        stale = []
        for name, images in sheets.items():
            path = out_dir / f"{spec_path.stem}_{name}.png"
            if not path.exists():
                stale.append(f"{path.name} is missing")
                continue
            expected, found = sheet(images), Image.open(path).convert("RGBA")
            if found.size != expected.size or found.tobytes() != expected.tobytes():
                stale.append(f"{path.name} is not what {spec_path.name} renders to")
        for line in stale:
            print(f"sprite: {line}", file=sys.stderr)
        return 1 if stale else 0
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, images in sheets.items():
        path = out_dir / f"{spec_path.stem}_{name}.png"
        sheet(images).save(path)
        print(f"{path}: {len(images)} frames of {images[0].width}x{images[0].height}")
    if args.preview:
        preview(sheets, args.scale).save(args.preview)
        print(f"{args.preview}: preview")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
