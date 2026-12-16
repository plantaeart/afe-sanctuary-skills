---
name: afe-release
description: Use when the user asks to ship a version, open a branch + commit + PR, tag a release or publish a package. The ordered procedure (verify, bump, branch, commit, PR, merge, tag after merge, publish, verify the registry) with an ask-before-run step for every push, tag and publish. Never releases on its own.
license: MIT
compatibility: scripts/release-image.sh needs bash, node 22.18 or later and docker with buildx (for a container image only).
---

# Release

A release makes three things agree: the version in the manifest, the git tag, and what the registry or release page serves. Do the steps in this order and ask before every command that leaves the machine (push, PR, tag, publish). Tagging and publishing are irreversible in practice; the user pulls those triggers or says "run it".

Run a release only when the user asks for one. Finishing a task is not that request.

## 1. Pre-flight

```bash
git status --short            # clean except this release's changes
git branch --show-current     # a feature/release branch, not the base, for the PR flow
git fetch origin && git status -sb   # not behind the base
```

- The project's gate is green: `afe-verify`, and `afe-ci-check` if CI runs more than the local gate.
- CHANGELOG `## [Unreleased]` lists the changes (`afe-version`).
- Publishing? Check the target account and name now (`npm whoami`, `npm view <name> version`, `cargo login`, `twine`… whatever the ecosystem uses), and that the new version is not already published.

## 2. Bump

Use `afe-version`: choose the level with the user, bump the manifest, release the changelog notes. The bump rides in the same commit as the feature, or in one `release: vX.Y.Z (<highlights>)` commit; never a separate "bump" PR for a change that is already merged.

## 3. Branch, commit, PR

Commit through `afe-commit` (message, ask-before-run). Then:

```bash
git switch -c release/vX.Y.Z                 # or <type>/<slug>; before the commit
git push -u origin release/vX.Y.Z
gh pr create --base <base> --head release/vX.Y.Z --title '<commit message>' --body-file <file>
```

Use the project's forge CLI if it is not GitHub. Write the body to a temp file outside the repo and show title, body, base and draft-or-ready to the user before anything runs. Keep the body short:

```markdown
## What
One or two sentences: the feature or bug, and why.

## What was made
- 3 to 6 concrete bullets (what a user sees, not file lists)

**Version:** vX.Y.Z (tagged after the merge)
```

Anything a reviewer must know before merging (an expected red check, a follow-up PR) goes as a last bullet. Wait for CI (`gh pr checks --watch`); the human merges.

## 4. Tag after the merge

Squash and rebase merges rewrite commits, so a tag made on the branch points at a commit that no longer exists on the base. Tag the merged commit:

```bash
git switch <base> && git pull --ff-only
git tag -a vX.Y.Z -m 'Release vX.Y.Z'    # annotated: releases are built from annotated tags
git push origin vX.Y.Z
```

- Direct commit on the base (no PR): commit, then tag that commit; push the branch first, then the tag alone, so CI that starts on the tag sees the commit.
- The tag must equal the manifest version. If the tag already exists, stop: that version is taken; bump again.
- Pushing the branch without its tag leaves the version untagged on origin; `git push --tags` also pushes every old local tag, so name the tag instead.

## 5. Publish (only if this project publishes)

```bash
<package manager> publish --dry-run     # inspect the file list and version first
<package manager> publish               # ask the user to run it, or confirm "run it for me"
```

Read the last output line: it names the version that went out; anything else means it did not publish. Publishing reads the manifest, not the tag. Common failures: not logged in as the owning account, token expired, version already exists (bump again).

**A container image** is published from the tagged release commit with `bash scripts/release-image.sh` (this skill): `<image>:<version>`, plus `:latest` when this is the newest release tag. It refuses before it builds unless the tree is clean, the version's tag is on `HEAD`, the newest tags are fetched and docker is logged in to the registry; `DRY_RUN=1` prints the two docker commands instead. The project says what to push in the `release:` section of `.agents/skills.config.yaml` (the manifest, tag prefix and tag variants come from the `project:` section `afe-commit` reads; an unknown key is refused). Ask the user to run it: it pushes.

```yaml
release:
  image: ghcr.io/owner/app          # registry/name, no tag. Required
  platforms: [linux/amd64, linux/arm64]   # default [linux/amd64]
  context: .                        # default .
  file: Dockerfile                  # default: the one in the context
  builder: release-app              # default release-<name of the image>
  latest: true                      # false: never tag :latest
```

## 6. Verify

Ask the registry for the version and tarball (`npm view <name> version dist.tarball`, `cargo search`, the release page), install the published artifact into a clean place, and check it starts. Registries and galleries can lag minutes to hours; report "not visible yet" rather than "failed".

## Rollback

A published version is not deleted: registries block or discourage it. Ship a fixed patch. Unpublish only within the registry's window and only if nobody can have installed it. An unpushed local tag can be deleted (`git tag -d vX.Y.Z`); a pushed one stays, so bump instead.
