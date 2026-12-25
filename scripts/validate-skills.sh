#!/usr/bin/env bash
# Skill validation, shared by CI and local runs.
#
# Runs two validators over every skills/<class>/<skill>/ directory:
#   1. skills-ref validate   (agentskills spec, pinned by commit, installed with uv)
#   2. skill-check check     (npx, on a flat copy; no vendor security scan)
#
# Locally a missing tool is reported and skipped. In CI (CI is set) a missing tool
# is a hard failure, so a validator that never ran cannot pass unnoticed.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILLS_DIR="${ROOT_DIR}/skills"
STRICT="${CI:-}"
status=0

missing_tool() {
	echo "ERROR: $1 is required in CI but not on PATH." >&2
	status=1
}

echo "--- skills-ref validate ---"
if command -v skills-ref >/dev/null 2>&1; then
	for dir in "${SKILLS_DIR}"/*/*/; do
		skills-ref validate "${dir}" || status=1
	done
elif [ -n "${STRICT}" ]; then
	missing_tool "skills-ref (uv tool install 'git+https://github.com/agentskills/agentskills.git#subdirectory=skills-ref')"
else
	echo "skills-ref not installed. Skipping."
fi

echo ""
echo "--- skill-check ---"
# skill-check takes the folder after skills/ for the skill directory, so the
# skills/<class>/<skill>/ layout would fail its name rule. Validate a flat copy.
# The vendor security scan needs a paid token, so it is off; scripts/check-guard.ts
# and scripts/check-scripts.sh are the offline security guard-rails.
if command -v npx >/dev/null 2>&1; then
	flat="$(mktemp -d)"
	trap 'rm -rf "${flat}"' EXIT # rm-ok: mktemp dir
	for dir in "${SKILLS_DIR}"/*/*/; do
		cp -R "${dir%/}" "${flat}/"
	done
	npx -y skill-check@1.2.0 check --no-security-scan "${flat}" || status=1 # guard-ok: runs the pinned skill checker
elif [ -n "${STRICT}" ]; then
	missing_tool "npx (CI sets up Node.js)"
else
	echo "npx not available. Skipping."
fi

exit "${status}"
