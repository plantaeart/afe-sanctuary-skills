# afe-sanctuary-skills: dev guide

## Layout

```
skills/<class>/<afe-name>/SKILL.md   the skills (+ optional scripts/, references/)
third-party.tsv                      skills we use but do not own: name, source, class
README.md                            the skill list between the skills:start / skills:end markers is generated (`just readme`)
scripts/                             validators (same code locally and in CI)
.github/workflows/ci.yml             CI
flake.nix, .envrc, justfile          dev shell and entry points
```

## Checks (`just ci`)

| Script | Does |
| --- | --- |
| `validate-skills.sh` | `skills-ref validate` and `skill-check` on every skill (skill-check runs on a flat copy; its vendor security scan needs a paid token, so `check-guard.ts` replaces it) |
| `validate-repo.sh` | layout, `afe-` naming, name = folder, size, no binaries or symlinks, exec bit, third-party list, README skill list in sync |
| `check-guard.ts` | the guard-rails of `guard.ts` on skill text, scripts and files: hidden unicode, prompt injection, remote exec, exfiltration, encoded blobs, HTML comments, access tokens, network access, inline code, credential paths, runtime downloads and publishing, destructive `rm`, `sudo`, unsafe calls, HTML that loads anything, links, binaries, unscanned code |
| `scan-private.sh` | patterns in `private-patterns.txt` (local paths, emails, tokens, private project names) |
| `check-scripts.sh` | shebang and executable bit on every file of a skill's `scripts/`, `bash -n`, shellcheck, py_compile, node --check; a file of an unknown script type, or an executable or shebang file of one, is an error |
| `run-tests.sh` | runs every `*.test.sh` (bash), `*.test.py` (python3) and `*.test.ts\|mjs\|js\|cjs` (node) in skills/ and scripts/; a test in another language is an error |
| `scripts-gate.test.sh` | tests the two gates above on a throwaway copy |
| gitleaks | secrets in the full git history (CI) |
| zizmor | workflow security (CI) |

Strict when `CI` is set: a missing tool is a failure there and a skip locally, so CI cannot pass a check that never ran.

## Changing a check

Change the script, never the workflow: CI only installs tools and calls the same scripts.

## Workflows

Actions are pinned by commit SHA with the version in a comment, permissions are `contents: read`, checkouts do not persist credentials, and nothing uses `pull_request_target`. Dependabot keeps the pins current.

## Branch protection

A ruleset "Main protection" on `main` (same as the other repos of the owner): no deletion, no force-push, every change through a pull request (squash or rebase merge, review threads resolved, branch up to date) and the CI jobs `lint-skills`, `validate-repo`, `scripts`, `secrets` and `workflows` green. No bypass, so the owner follows the same path. Merged branches are deleted.
