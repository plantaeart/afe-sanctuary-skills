---
name: afe-date-in-reports
description: Makes agents take today's date and time from the system clock instead of guessing from training data. Use when about to write a date or timestamp in a report, changelog entry, session log, status line, "created on", "verified on" or "last updated" field.
license: MIT
---

# Date in reports

A model's idea of "today" is its training cutoff or a plausible guess. The OS clock is ground truth, and one command reads it.

## Rule

Before writing any date or timestamp, run:

```bash
date '+%Y-%m-%d %H:%M:%S'
```

Example output: `2026-07-05 14:23:45` (local time, works with GNU and BSD `date`). Use that exact string; never invent or "round" a date.

- Full timestamp: use as printed (log rows, "delivered at").
- Date-only fields (`Created`, `Status updated`, changelog headings): keep the first 10 characters (`YYYY-MM-DD`).
- UTC needed (release notes, cross-timezone logs): `date -u '+%Y-%m-%dT%H:%M:%SZ'`.
- Check the project's convention first (AGENTS.md, changelog style); follow its format, but keep the value from the clock.

## Reuse

One run covers a whole report: reuse the same value for every row of that day. Run again only when the calendar day changes, or when a row needs a distinct end time.

## Also

- Dates quoted from the environment (system prompt "today", file mtimes) are acceptable only when they came from a tool this session; otherwise run the command.
- Never backdate or forward-date an entry to look consistent.
