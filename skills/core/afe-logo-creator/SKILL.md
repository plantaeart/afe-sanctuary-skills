---
name: afe-logo-creator
description: "Use when the user wants a logo, an icon or favicon, a cover or social banner, or a wordmark for a project, or wants to pick between several designs and iterate. You draw several SVG variants, a script checks them and builds a throwaway index.html gallery where the user ticks the ones they like and copies the selection into the chat; you iterate and rebuild, and always give the link to open the page."
---

# afe-logo-creator

You draw, a script packages. The user chooses in a browser, not in prose.

## Flow

1. **Brief, short.** Name, what it is, mood, colors, anything to stay close to (an existing logo, a brand file). If the project already has a mark, start from it. Do not grill: draw first, the gallery is the question.
2. **Draw 4 to 8 different SVG variants** into a work folder (outside the repo, or git-ignored). Different ideas, not one idea in 8 colors.
3. **Build and hand over the link** (below). Say in one line what each kind of variant is.
4. **The user ticks logos, writes notes, clicks the floating "Copy selection" button and pastes the block in the chat.** It looks like:

   ```
   Logo gallery: <title>
   Selected (2):
   - logo/03-arch: keep, but warmer red
   - icon/01-hat: simpler at 16px
   ```
5. **Iterate.** Edit or replace the SVGs the notes talk about, keep the ones that were not touched, rebuild, give the link again. Repeat until the user is happy. Keep a rejected idea out of the next round; keep old rounds in a `round-N` folder if the user may want to go back.
6. **Export** the chosen ones when the user says it is final (below), then put them where the project wants them (README, favicon, repo social image).

## Work folder

```
logos/
  01-hat.svg              a file in the root is a "logo"
  icon/01-hat-small.svg   a sub-folder name is the kind
  cover/01-wide.svg
  wordmark/01-mono.svg
```

Kinds are free: `logo`, `icon`, `cover`, `wordmark` are the usual ones; any other lowercase folder name (`avatar`, `sticker`) works and gets its own tab. File names: letters, digits, `.`, `_`, `-`. The id the user copies is `<kind>/<file name without .svg>`.

## Commands

The script is `scripts/logo.ts` of this skill, run with plain node (type stripping, no dependency).

```bash
node scripts/logo.ts build logos --title "Round 1: first ideas" --open
node scripts/logo.ts build logos --out /tmp/my-logo-gallery        # same folder every round: same link, the user just refreshes
node scripts/logo.ts check logos                                   # validation only
node scripts/logo.ts export logos logo/03-arch icon/01-hat --to assets/logo
```

`build` validates every SVG first and refuses the whole set when one fails, then prints the page link.

### Always give the link

After every `build`, give the user the gallery link in your reply, and run `build` with `--open` so their default browser opens the page too (Ctrl+click on a `file://` link does not work in every terminal).

- Put the bare `file://` URL **alone on its own line**, not inside markdown brackets or parentheses, so a terminal can detect it, and the plain file path on the line below it.
- If the page did not open, say the file path and that they can drag it into a browser.
- Say the page is a throwaway: nothing is saved until they copy the selection. On a later round with `--out` the link is the same, so say "refresh the page" (a new `--open` is not needed).

## Drawing rules

- Plain SVG: `xmlns`, a `viewBox` (square for logos and icons, 2:1 for covers). No `<script>`, no event attributes, no external file, no `<image>`, no `<a>`, no `@import`, no `url()` except `#fragments`. The script rejects them.
- Few shapes, bold strokes, 2 to 4 colors. A logo must still read at 32 px, an icon at 16 px: check the icon tab, which shows 16, 32 and 64 px on light and dark.
- Text in an SVG depends on the viewer's fonts. For a wordmark or a cover, say so, or draw the letters as paths. Do not ship a font name that is not on the user's machine as final.
- Provide a variant that works on both light and dark backgrounds (the gallery has a light / dark / checker switch).
- Reuse the brand colors and shapes of the project when they exist; ask before breaking them.

## Export

`export` copies each chosen SVG to `--to`. When `rsvg-convert` or ImageMagick (`magick`) is installed it also writes PNGs (logo 512 px, cover 1280 px wide, icon 16 to 256 px) and a `.ico` for icons (ImageMagick only); when neither is installed it says so and writes SVG only. Never invent a converter or download one.

## Rules

- Never claim the user chose: only the pasted block says what they ticked.
- Do not edit or delete files outside the work folder and the export folder.
- The gallery works offline: no network, no external assets. Keep it that way.
