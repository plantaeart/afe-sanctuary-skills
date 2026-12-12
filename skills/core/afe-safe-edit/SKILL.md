---
name: afe-safe-edit
description: Guards edits of structurally fragile source files (long files, deep nesting, mixed template and script blocks, JSX, generics) against the bracket-mismatch loop where a tiny edit lands in the wrong place. Use when about to edit such a file, when an edit just broke the build or a brace, or when the same file needed two failed edits in a row.
license: MIT
---

# Safe edit

Failure pattern: a tiny edit in a nested file, the check reports one error, a second tiny edit fixes it and breaks another line, and so on, with the file re-read ten times. Cheap guards up front avoid it.

## When a file is fragile

Any of these:

- Over ~200 lines, or more than 3 levels of nesting (object in array in function in try/catch).
- Markup and code in one file (single-file components, JSX/TSX, templates with embedded script).
- Contains literal closing tags or delimiters that confuse parsers (`</script>`, heredocs, template strings with `${}`).
- A previous edit of this file already landed in the wrong place.

Skip this skill for: a one-line change to a plain constant, a brand-new file, or a mechanical rename across the file (use the project's refactor tool or a search/replace, then run the check).

## Before editing

1. Read the file once, fully. Note the nesting depth where the changed block starts and where it ends.
2. Choose the method:
   - **Rewrite the whole block or file** when the change is over ~5 lines, touches the first or last line of a block (function, component, template, class), or a previous edit missed.
   - **Anchored edit** for a small change: match 3+ lines of context before and after, make the replacement a self-contained, balanced snippet (same number of opening and closing delimiters as the text it replaces).
3. One logical change per edit. Do not chain several edits whose anchors overlap or shift each other.

## After every edit

1. Re-read the 5 lines around each change; confirm the depth matches what you noted.
2. Run the project's own fastest per-file or whole-project check right away, not after the next three edits: syntax parse, type check, linter, formatter `--check`, or the build. Look in AGENTS.md / README / the task runner (justfile, Makefile, package.json scripts) for the command; prefer one that checks a single file.
3. If it fails: fix before any other edit. If the fix needs a second attempt, stop patching: re-read the whole file and rewrite the block.

## Rules of thumb

- A syntax check costs about a second; a mismatch hunt costs minutes. Always run it.
- Never "fix" a brace error by adding a delimiter at the end of the file; find the unbalanced block.
- Do not reformat unrelated lines in the same edit; it hides the real change and breaks anchors.
- When the edit tool reports no match or several matches, widen the context; never guess.
