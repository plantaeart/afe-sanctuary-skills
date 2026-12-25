---
name: afe-go-public
description: Use when the user wants to make a private repository public, publish a package or image that has been private, or asks what changes when a repo goes public. A checklist of what to scan and fix while it is still private (history, secrets, private names, CI settings), what answers 404 until it is public and what must be flipped separately (release assets, raw URLs, updaters, installers, container packages), the order to do it in, and how to verify as an anonymous user. Never flips visibility without the owner's explicit yes.
license: MIT
---

# Going public

Making a repository public publishes everything that was ever committed to it, and starts several things that were quietly broken while it was private. Do the scans while it is still private, flip once, then publish and verify as a stranger would. Changing visibility, publishing a draft release or a package, and rewriting history are the owner's calls: show the step, ask, never run them on your own.

## 1. Scan while private

- **The whole history, not the tree.** A secret deleted in a later commit is still readable. Run a history scanner (`gitleaks detect` or the project's own) and the project's private-strings scan (local paths, emails, internal host names, customer or private-project names). A secret found is **rotated first**; removing it from history comes second and is only worth doing if the owner agrees to rewrite shared history.
- **What else becomes visible**: issues and their attachments, the wiki, releases and their assets, CI run logs and artifacts of past runs (delete the sensitive ones), packages linked to the repo, `.github` templates, commit author emails.
- **Files a public repo needs**: a licence (without one nobody may legally reuse it), a README that says what it is, how to install and run it, a `SECURITY.md` that says how to report a vulnerability, `CONTRIBUTING.md` if you want contributions.
- **CI on a public repo is attack surface**: actions pinned by commit SHA, `permissions` as small as possible per job, no `pull_request_target` or `workflow_run` that runs code from a pull request with secrets, secrets never printed, no self-hosted runner for pull requests from forks, checkout without persisted credentials. A workflow audit tool (`zizmor`) checks most of it.
- **Protect the default branch**: require pull requests and the CI jobs, block force-push and deletion.

## 2. What starts working only when it is public

Test each of these anonymously; they answer 404 or 401 today:

| What | Why |
| --- | --- |
| Raw file URLs (`raw.githubusercontent.com/...`), so any installer piped from `curl` into a shell | private repos do not serve them to anonymous users |
| Release assets (`releases/latest/download/...`), so auto-updaters and download links | anonymous access; and a **draft** release is never "latest": publish it |
| Container images and packages | a package has its own visibility, separate from the repo: set it public by hand |
| Pages and docs sites, badges, links in the README | they read the repo as a stranger |
| Packages that depend on it by git URL | they cannot clone a private repo |

Going public does not make a private **package** or **image** public, and going private again does not unpublish what was copied: treat the flip as one-way.

## 3. Order

1. Scans clean, history decided, licence and README in, CI hardened, branch protection on (all private).
2. Tell the owner exactly what will be exposed (the history, releases, issues) and get a yes.
3. Flip the repository; then publish drafts and set packages public; then turn on secret scanning with push protection, Dependabot alerts and private vulnerability reporting.
4. **Verify as a stranger** (a logged-out browser, or a clean machine and no token): the README renders, the installer URL answers, the release asset downloads, the image pulls with no login, the updater finds the new version, the package installs.
5. Record what is still waiting (a package not yet published, an update path not yet built) in a to-do, not in your head.

## Never

- Flip visibility, publish a release or package, or rewrite history without the owner's explicit yes for that step.
- Treat "deleted from the latest commit" as removed.
- Leave a found secret unrotated because it is "old".
