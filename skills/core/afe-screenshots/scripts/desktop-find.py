#!/usr/bin/env python3
"""Finds text on a picture of a window. Reads Tesseract's TSV on standard input, except for --clean.

  desktop-find.py <text> [--nth N] [--scale S]   prints "x y", the middle of the text, divided by the scale
  desktop-find.py --lines                        prints the text, line by line
  desktop-find.py --clean <in.png> <out.png> [--scale S]   makes a picture Tesseract can read (needs Pillow)
"""
import argparse
import csv
import difflib
import re
import sys


def words(line):
    return [word for word in (raw.strip(".,:;!?…|\"'()[]").lower() for raw in line.split()) if word]


def clean(source, target, scale):
    """Dark text on white, whatever the colors were, without the outlines of buttons and cards: Tesseract takes an
    outlined button for a picture and skips the text in it."""
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

    picture = Image.open(source).convert("L")
    width, height = picture.size
    small = picture.resize((max(width // 4, 1), max(height // 4, 1)), Image.Resampling.BOX)
    background = small.filter(ImageFilter.MedianFilter(15)).resize(picture.size, Image.Resampling.NEAREST)
    contrast = ImageChops.difference(picture, background)
    ink = contrast.point([255 if value > 40 else 0 for value in range(256)]).tobytes()

    # Joins touching runs of ink into shapes, each with its box.
    parent, box, runs, above = [], [], [], []

    def root(run):
        while parent[run] != run:
            parent[run] = parent[parent[run]]
            run = parent[run]
        return run

    for y in range(height):
        row, first = [], 0
        for match in re.finditer(b"\xff+", ink[y * width : (y + 1) * width]):
            left, right = match.span()
            run = len(parent)
            parent.append(run)
            box.append((left, y, right, y))
            runs.append((y, left, right))
            row.append((left, right, run))
            while first < len(above) and above[first][1] < left:
                first += 1
            for other_left, _, other in above[first:]:
                if other_left > right:
                    break
                one, two = root(other), root(run)
                if one != two:
                    parent[one] = two
                    a, b = box[one], box[two]
                    box[two] = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
        above = row

    page = ImageOps.invert(contrast.point([min(255, int(value * 2.2)) for value in range(256)]))
    draw = ImageDraw.Draw(page)
    largest = 45 * scale  # larger than a letter of a title, smaller than a button
    for run, (y, left, right) in enumerate(runs):
        x0, y0, x1, y1 = box[root(run)]
        if x1 - x0 > largest or y1 - y0 > largest:
            draw.rectangle((left - 2, y - 2, right + 1, y + 2), fill=255)
    page.save(target)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("text", nargs="?")
    parser.add_argument("--nth", type=int, default=1)
    parser.add_argument("--scale", type=float, default=1)
    parser.add_argument("--lines", action="store_true")
    parser.add_argument("--clean", nargs=2, metavar=("IN", "OUT"))
    args = parser.parse_args()
    if args.clean:
        source, target = args.clean
        clean(source, target, args.scale)
        return 0

    lines = {}
    for row in csv.DictReader(sys.stdin, delimiter="\t", quoting=csv.QUOTE_NONE):
        if row["level"] == "5" and (row["text"] or "").strip():
            key = tuple(int(row[name]) for name in ("block_num", "par_num", "line_num"))
            lines.setdefault(key, []).append(row)
    shown = "\n".join(" ".join(row["text"] for row in line) for line in lines.values())
    if args.lines:
        print(shown)
        return 0

    wanted = words(args.text or "")
    if not wanted:
        parser.error("say which text")
    found = []
    for line in lines.values():
        for start in range(len(line) - len(wanted) + 1):
            part = line[start : start + len(wanted)]
            seen = [" ".join(words(row["text"])) for row in part]
            # A letter or two misread must not hide a button.
            scores = [difflib.SequenceMatcher(None, a, b).ratio() for a, b in zip(seen, wanted)]
            if min(scores) >= 0.8:
                found.append((min(scores), part))
    # The best match first, then from top to bottom.
    found.sort(key=lambda match: (-match[0], int(match[1][0]["top"]), int(match[1][0]["left"])))
    if len(found) < args.nth:
        print(f'"{args.text}" is on screen {len(found)} times, not {args.nth}. On screen:\n{shown}', file=sys.stderr)
        return 1
    part = found[args.nth - 1][1]
    left = min(int(row["left"]) for row in part)
    right = max(int(row["left"]) + int(row["width"]) for row in part)
    top = min(int(row["top"]) for row in part)
    bottom = max(int(row["top"]) + int(row["height"]) for row in part)
    print(int((left + right) / 2 / args.scale), int((top + bottom) / 2 / args.scale))
    return 0


if __name__ == "__main__":
    sys.exit(main())
