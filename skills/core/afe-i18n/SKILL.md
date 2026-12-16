---
name: afe-i18n
description: Use when adding or changing user-visible text, adding a language, or reviewing a UI or server that speaks more than one language. Rules for message catalogues (one source language, every other locale checked against it, one key per sentence, ICU plurals and arguments, locale-aware dates and numbers, translate at use time, the server follows the request's user), what is never translated, a checklist for a new language, and a script that finds missing, extra and empty keys and dropped message arguments in JSON catalogues.
license: MIT
compatibility: The optional checker (scripts/check-locales.ts) runs on node 22.18+ (type stripping), no dependency, and reads one JSON file per locale.
---

# Languages (i18n)

If the project already has an i18n library, catalogue layout or rules (AGENTS.md, a docs page), follow those; this is what to look for and what to hold to when it has none, or a weak one.

## Rules

- **No raw UI text.** Every visible string (labels, placeholders, aria-labels, toasts, errors shown to users, messages the server sends to the UI) is a key in a catalogue, used through the project's translate function. Never concatenate a sentence from translated pieces: one key per sentence, with arguments.
- **One source language, the others checked against it.** The source (usually English) is the truth; every other locale must have exactly its keys and the same arguments. Prefer typed catalogues so the compiler enforces it; else run `scripts/check-locales.ts` in the project's lint or test step.
- **ICU messages** for arguments and plurals: `{count, plural, one {# file} other {# files}}`, `{gender, select, ...}`. Never build a plural with `count + ' file(s)'` or an `if`.
- **Dates, numbers, currencies** go through the locale-aware formatters with the user's locale; never a fixed locale, never string formatting by hand.
- **Translate when the text is produced**, never at module top level (it freezes the language at load). A text computed once and cached per language is a bug waiting for the second language.
- **The server speaks the language of the user each request is for**, not a process-wide setting: two users with two languages can be served by one process. Resolve the locale per request (saved preference, then `Accept-Language`, then the source language).
- **First paint in the right language**: render `<html lang>` (and `dir` for right-to-left languages) from the saved choice on the server, so a reload does not flash the wrong one.
- **Not translated**: brand and product names, file names and paths, identifiers, anything that comes from users, plugins or an external engine (their data, model names, chat titles), and text meant for a model or a log (keep it in one language, usually English).
- **A key says where it lives** (`area.component.purpose`), is never reused for a different sentence that happens to read the same, and is deleted from every locale when its text goes.
- Plugins or modules with their own components carry their own catalogues, merged under a prefix so their keys never collide with the app's.

## The checker

`node scripts/check-locales.ts <folder> [--source en]` reads `<folder>/<locale>.json` (nested objects or flat dotted keys) and prints `<locale>.json  <rule>  <key>  <message>` per problem, then `check-locales: ok` or the count. Rules: `missing` (the source has the key, the locale does not), `extra` (the reverse: a deleted or misspelled key), `empty`, `arguments` (`{name}` dropped or renamed, plural variable changed). Exit 0 clean, 1 problems, 2 usage or a catalogue that is not JSON. It reads, never writes.

## Adding a language

1. Add the locale to the project's list of locales and its display name (shown in its own language).
2. Copy the source catalogue, translate every value, keep every argument and ICU structure (a plural of a language with more forms needs those forms: `few`, `many`, ...).
3. Run the checker (or the typecheck) until clean; open the app in the new language and look at the longest strings (labels grow 30% or more in some languages) and at dates and numbers.
4. Check right-to-left and fonts only if the language needs them.
5. Add the language to the settings picker and to the first-paint path.

## Review checklist

- [ ] Every new visible string is a key in the source catalogue and in every locale.
- [ ] No sentence is built from two keys; no plural built by hand; no fixed-locale formatting.
- [ ] Nothing translated at module load; nothing from a user or an external engine translated.
- [ ] The checker or the typecheck passes.
