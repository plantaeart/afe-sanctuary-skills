---
name: afe-design-board
description: 'Use for a UX or UI research or grilling round where the user must see and pick: several live HTML variants of a screen or interaction, a checkbox on every element worth keeping, questions, notes, and a fixed button that copies the answers back into the chat. You write the variants, a script checks them and serves one local page. For logos and icons use afe-logo-creator instead.'
license: MIT
compatibility: scripts/board.ts needs node 22.18 or later (type stripping), no dependency, and a modern browser to show the board.
---

# afe-design-board

You draw, a script packages, the user chooses on a page. One round per board; iterate until the design is settled.

## Flow

1. **Brief.** Read what exists (screens, tokens, data the app really has). Do not grill in prose what the board can ask.
2. **Write 2 to 5 variants that differ in idea**, not in colour, into a work folder outside the repo or git-ignored.
3. **Serve it** (`--open` shows it in the browser) and give the link, alone on its own line.
4. **The user ticks elements, answers, writes notes, then clicks Send** (served board) **or Copy and pastes the block in the chat:**

   ```
   Design board: <title> · round 1
   Keep (2):
   - a-panels "": whole direction
   - b-shelf/timer "Turn timer": bigger
   Notes on what is not kept:
   - a-panels/plan "Plan": too noisy
   Answers:
   - focus: Grow
   General: ...
   ```

5. **Next round:** new folder (`round-2`), `"round": 2`. Keep the ids of what was kept, drop what was rejected, add what the notes ask for.

## Work folder

```
round-1/
  board.json          title, round, questions
  variants/a-x.html   one file per direction (lowercase, digits, dashes)
```

```json
{
	"title": "Session view",
	"round": 1,
	"questions": [
		{
			"id": "focus",
			"text": "What does a click do?",
			"type": "one",
			"options": ["Grow", "Overlay"]
		}
	]
}
```

`type` is `one`, `many` or `text`. Give each question a `"recommended"` answer (an option, a list for `many`, or the text): it is preselected, so the user only changes what they disagree with.

If your harness has a question tool, you may ask the questions there instead (recommended first) and keep the board for looking and ticking. Never ask the same question in both.

## A variant

An HTML fragment: `<title>`, `<style>`, markup, `<script>`. It runs in its own sandboxed frame, so its CSS and ids never clash with another's.

- Mark every part the user may keep: `data-board-id="timer" data-board-label="Turn timer"`, **written in the markup** (an element created by script gets no tick).
- Put the id on a container, not on a `<button>` or `<input>`: the tick is added inside it. Script that rewrites content must target a child, or the tick is lost.
- Make it behave: clicks, focus, a fake running task. A still picture gets weak answers.
- Colours and fonts only through the tokens: `--bg --surface --surface-2 --border --fg --muted --accent --accent-fg --success --warning --danger --info --font --font-display --mono`.
- Offline: no external URL; images and fonts as `data:`.
- Show honestly what is real: label anything the product cannot do today.

## Commands

The script is `scripts/board.ts` of this skill, run with plain node (type stripping, no dependency). `<dir>` is the round's work folder.

```bash
node scripts/board.ts serve <dir> --open --once   # http://127.0.0.1:4747/, rebuilt on every reload
node scripts/board.ts build <dir>     # one offline index.html, when no server can run
```

`--theme theme.css` is optional, on both commands: the project's palette, a CSS file that overrides the tokens in `:root` (use `light-dark()` for both modes; `@font-face` with `data:` sources for its fonts). Without it the board is neutral.

Run `serve` in the background and leave it up for the round. **Send** prints the block in that job's output and writes `<dir>/answers.md`; with `--once` the job then ends, so a harness that reports finished jobs hands you the answers without any copying. `--open` only opens the page. Give the `http://127.0.0.1` link: many terminals and multiplexers open it with Ctrl+click and do not open `file://`. If the script says the port was busy, say that ticks made on the old address do not show there.

## Rules

- Never claim the user chose: only the sent or pasted block says what they ticked. A preselected recommendation is not a choice until they send it.
- Ticks are kept in the browser for that address and round; the block is the only record. Send saves it; save a pasted one in the round's folder.
- The board is research. Product work starts from the kept elements, through the project's usual spec and plan.
