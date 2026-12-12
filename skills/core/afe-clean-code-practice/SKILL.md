---
name: afe-clean-code-practice
description: Compact clean-code field guide with a review grid, applied while implementing and again as a self-review before hand-off. Covers naming, magic values, single responsibility, type safety, error handling, dead code, comments, duplication, and hot-path and browser/server safety. Use when writing or reviewing code in any language, or when asked for a clean-code pass.
license: MIT
---

# Clean code practice

What to actually do, not a textbook. Project conventions (folder layout, lint rules, naming schemes in AGENTS.md or contributing docs) always win over the generic rules below; read them first and match the surrounding code.

## Rules

### 1. Names reveal intent
- Name what a thing represents, not its type: `userCount`, not `n` (tight loop indexes excepted).
- Booleans read as questions: `isLoading`, `hasAccess`, `canSubmit`; never `flag` or `status` for a boolean.
- No abbreviations that hide meaning (`btn`, `tmp`, `mgr`). Files are named after what they export.

### 2. No magic values
- Beyond `0`, `1`, `-1`, a number or string used in logic becomes a named constant, config entry or design token.
- Repeated identifiers (endpoints, keys, event names, status strings) live once; use a constant, enum or string-literal union.

### 3. Single responsibility
- One function, module or component = one job; if its description needs "and", split it.
- One endpoint or command = one verb on one resource.
- Depend on abstractions at boundaries (interfaces, injected clients), not on concrete implementations, when it keeps tests simple.

### 4. Type safety and input
- Strict typing on; no `any` / untyped escape hatch without a one-line reason.
- Prefer narrow types (literal unions, enums) over `string` / `number` when the domain is known.
- Validate untrusted input (request bodies, query params, files, env, third-party JSON) with a schema before reading fields from it.

### 5. Error handling
- A function returns a value or throws; no empty `catch` that swallows.
- Surface failures to the user or caller with a real message and correct status (400 with the why, 401/403/404, not a generic 500).
- Handle errors where you can act on them; do not catch only to log and rethrow.

### 6. Dead code
- Delete unused imports, parameters (or prefix `_` when the signature is imposed), commented-out blocks and unreachable branches. Version control remembers.

### 7. Comments
- Say why (the decision, constraint, trap), not what. No banners, no narration (`// now fetch the user`).
- Short doc comment on exported symbols that form a stable contract.

### 8. DRY, within reason
- The same 5+ lines in two places: extract. Two similar-looking uses with different reasons to change: leave them.
- Extract a shared component/helper at the third use, unless the project says otherwise.

### 9. Environment safety
- Code that runs both server- and client-side: no browser globals (`window`, `document`, `localStorage`) at module scope; guard with the framework's client check.
- Read config and secrets from the environment; never hardcode them.

### 10. Hot paths
- No allocation or recomputation inside frequently re-run code (render loops, reactive computations, per-request handlers, inner loops): hoist static objects, memoize, build lookup maps once.
- Optimise only code you can show is hot; otherwise keep it simple.

## Self-review grid

Fill one line per rule before hand-off. Any "issues": fix it, or flag it with a reason.

| # | Rule | OK | Issues |
| --- | --- | --- | --- |
| 1 | Names reveal intent | | |
| 2 | No magic values | | |
| 3 | Single responsibility | | |
| 4 | Type safety, validated input | | |
| 5 | Error handling | | |
| 6 | No dead code | | |
| 7 | Comments explain why | | |
| 8 | No harmful duplication | | |
| 9 | Environment safety | | |
| 10 | Hot paths | | |

Verdict: all OK = approve; any issue left = request changes, list each with file and line.
