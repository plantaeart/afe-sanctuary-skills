#!/usr/bin/env bash
# Writes a CI workflow and the community files a public Graft repo needs. Only files that do not exist yet.
# Usage: ci-init.sh [--dry-run] [--dependabot] [dir]
# The commands come from the project: justfile recipes (lint, typecheck, test, else check) in a Nix shell,
# else package.json scripts, else ruff and pytest. Nothing is installed or run here.
set -euo pipefail

dry=0
dependabot=0
while [ "${1:-}" = "--dry-run" ] || [ "${1:-}" = "--dependabot" ]; do
	case "$1" in --dry-run) dry=1 ;; --dependabot) dependabot=1 ;; esac
	shift
done
cd "${1:-.}"

# Pinned by commit (the comment holds the release). Refresh them with Dependabot or by hand.
checkout='actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
nix='cachix/install-nix-action@75c75c31ebece974e48ebc36b4ad125bd97bd97b # v31.11.3'
node='actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0'
python='actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0'
bun='oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0'
skills_ref='git+https://github.com/agentskills/agentskills.git@69ef37e9424c0a7ea9dd2293b559e43ec8176379#subdirectory=skills-ref'

have() { [ -e "$1" ]; }
recipe() { have justfile && grep -qE "^$1([[:space:]][^:=]*)?:([^=]|\$)" justfile; }
script() { have package.json && grep -qE "\"$1\"[[:space:]]*:" package.json; }

# --- what to run -----------------------------------------------------------------------------
flake=0; have flake.nix && flake=1
pm=""
if have bun.lock || have bun.lockb; then pm=bun
elif have pnpm-lock.yaml; then pm=pnpm
elif have yarn.lock; then pm=yarn
elif have package-lock.json || have package.json; then pm=npm
fi
case "$pm" in
bun) install="bun install --frozen-lockfile" ;;
pnpm) install="pnpm install --frozen-lockfile" ;;
yarn) install="yarn install --frozen-lockfile" ;;
npm) if have package-lock.json; then install="npm ci"; else install="npm install"; fi ;; # guard-ok: writes a CI file
*) install="" ;;
esac

names=(); cmds=()
add() { names+=("$1"); cmds+=("$2"); }
if [ "$flake" -eq 1 ] && have justfile; then
	for r in lint typecheck test; do recipe "$r" && add "$r" "just $r"; done
	if [ "${#cmds[@]}" -eq 0 ] && recipe check; then add check "just check"; fi
fi
if [ "${#cmds[@]}" -eq 0 ] && [ -n "$pm" ]; then
	for r in lint typecheck test; do script "$r" && add "$r" "$pm run $r"; done
fi
if [ "${#cmds[@]}" -eq 0 ]; then
	if have ruff.toml || { have pyproject.toml && grep -q '^\[tool\.ruff' pyproject.toml; }; then add lint "ruff check ."; fi
	if have pytest.ini || have tests; then add test "pytest"; fi
	[ "${#cmds[@]}" -gt 0 ] && install=""
fi
if [ "${#cmds[@]}" -eq 0 ]; then
	echo "ERROR: no lint, typecheck or test command found (justfile recipe, package.json script, ruff, pytest)" >&2
	exit 3
fi

# --- the files -------------------------------------------------------------------------------
wrote=()
put() { # path, content on stdin; never overwrites
	if have "$1"; then echo "skip   $1 (exists)"; cat >/dev/null; return; fi
	if [ "$dry" -eq 1 ]; then echo "would write $1"; cat >/dev/null; return; fi
	mkdir -p "$(dirname "$1")"
	cat >"$1"
	wrote+=("$1")
	echo "wrote  $1"
}

# The skills job runs the validator of the afe-ci-check skill, so it needs that skill.
skills_job() { have .agents/skills/afe-ci-check/scripts/validate-skills.sh; }

workflow() {
	cat <<EOF
name: CI

on:
  push:
  pull_request:

permissions:
  contents: read

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    runs-on: ubuntu-24.04
    steps:
      - name: Check out repository
        uses: $checkout
        with:
          persist-credentials: false
EOF
	run=""
	if [ "$flake" -eq 1 ]; then
		run="nix develop -c "
		printf '\n      - name: Install Nix\n        uses: %s\n' "$nix"
	elif [ "$pm" = "bun" ]; then
		printf '\n      - name: Set up Bun\n        uses: %s\n' "$bun"
	elif [ -n "$pm" ]; then
		printf '\n      - name: Set up Node\n        uses: %s\n        with:\n          node-version: lts/*\n' "$node"
		[ "$pm" = "npm" ] || printf '\n      - name: Enable the package manager\n        run: corepack enable\n'
	else
		printf '\n      - name: Set up Python\n        uses: %s\n        with:\n          python-version: "3.x"\n' "$python"
		have requirements.txt && printf '\n      - name: Install dependencies\n        run: pip install -r requirements.txt\n' # guard-ok: writes a CI file
	fi
	[ -z "$install" ] || printf '\n      - name: Install dependencies\n        run: %s%s\n' "$run" "$install"
	for i in "${!cmds[@]}"; do
		printf '\n      - name: %s\n        run: %s%s\n' "${names[$i]}" "$run" "${cmds[$i]}"
	done
	if skills_job; then
		cat <<EOF

  lint-skills:
    runs-on: ubuntu-24.04
    steps:
      - name: Check out repository
        uses: $checkout
        with:
          persist-credentials: false

      # skills-ref is installed by commit; pipx and npx are on the runner.
      - name: Validate skills
        run: |
          pipx install "$skills_ref"
          bash .agents/skills/afe-ci-check/scripts/validate-skills.sh
EOF
	fi
}
put .github/workflows/ci.yml < <(workflow)

repo=$(basename "$PWD")
put LICENSE <<EOF
MIT License

Copyright (c) $(date +%Y) $repo contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
EOF

put CONTRIBUTING.md <<'EOF'
# Contributing

1. Branch from `main`; one change per pull request.
2. Run the project's own checks before pushing (see the README); CI runs the same ones.
3. Commit message: one line, `type: summary` (`feat`, `fix`, `refactor`, `chore`, `docs`).
4. Fill the pull request template (WHAT / HOW). `main` takes squash or rebase merges once the checks are green and every review thread is resolved.
EOF

put CODE_OF_CONDUCT.md <<'EOF'
# Code of Conduct

Be respectful and constructive. Harassment, personal attacks and discrimination are not accepted in issues, pull requests or discussions.

Maintainers may edit or remove contributions that break this rule and may block repeat offenders. To report a problem, open an issue or use GitHub's private vulnerability reporting if it is sensitive.
EOF

put SECURITY.md <<'EOF'
# Security

Report a vulnerability privately: Security tab, "Report a vulnerability" (GitHub private vulnerability reporting). Do not open a public issue for it. Expect an answer within a few days.
EOF

put .github/pull_request_template.md <<'EOF'
## WHAT

The problem, the feature or the refactor, in one or two plain sentences.

## HOW

- One bullet per element changed, in the order a reader would follow it.
- Readable, not too technical: say what each piece now does; name a file or function only when it helps.
EOF

if [ "$dependabot" -eq 1 ]; then
	put .github/dependabot.yml <<'EOF'
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
EOF
fi

if [ -d .agents/skills ] && ! skills_job; then
	echo "note   no lint-skills job: install the afe-ci-check skill to validate the skills in CI"
fi
extra=""
if skills_job; then extra=", lint-skills"; fi
echo "ci-init: ${#wrote[@]} file(s) written; required check names: check$extra"
