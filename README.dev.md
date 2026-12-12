# afe-sanctuary-skills: dev guide

## Layout

```
skills/<class>/<afe-name>/SKILL.md   the skills (+ optional scripts/, references/)
third-party.tsv                      skills we use but do not own: name, source, class
INDEX.md                             generated, do not edit
scripts/                             validators (same code locally and in CI)
.github/workflows/ci.yml             CI
flake.nix, .envrc, justfile          dev shell and entry points
```

## Checks (`just ci`)

| Script | Does |
| --- | --- |
| `validate-skills.sh` | `skills-ref validate` and `skill-check` on every skill (skill-check runs on a flat copy; its vendor security scan needs a paid token, so `check-content.sh` replaces it) |
| `validate-repo.sh` | layout, `afe-` naming, name = folder, size, no binaries or symlinks, exec bit, third-party list, `INDEX.md` in sync |
| `check-content.sh` | skill text: hidden unicode, prompt-injection phrases, remote-exec, exfiltration, encoded blobs, HTML comments |
| `scan-private.sh` | patterns in `private-patterns.txt` (local paths, emails, tokens, private project names) |
| `check-scripts.sh` | `bash -n`, shellcheck, py_compile, node --check, deny-list on shipped scripts and HTML (CSP required, no external URLs) |
| `run-tests.sh` | `node --test` on every `*.test.ts` in skills/ |
| gitleaks | secrets in the full git history (CI) |
| zizmor | workflow security (CI) |

Strict when `CI` is set: a missing tool is a failure there and a skip locally, so CI cannot pass a check that never ran.

## Changing a check

Change the script, never the workflow: CI only installs tools and calls the same scripts.

## Workflows

Actions are pinned by commit SHA with the version in a comment, permissions are `contents: read`, checkouts do not persist credentials, and nothing uses `pull_request_target`. Dependabot keeps the pins current.

## Branch protection (maintainer)

`main` requires the CI jobs `lint-skills`, `validate-repo`, `scripts`, `secrets`, `workflows` and one review; no force-push.
