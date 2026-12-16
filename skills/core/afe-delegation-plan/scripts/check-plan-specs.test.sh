#!/usr/bin/env bash
# Self-check for check-plan-specs.sh on a throwaway project: a good draft passes as if approved, a bad one fails with the
# checker's lines, a taken code is refused, and the drafts never stay in specs/. Prints PASS or exits non-zero.
set -uo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
script=$here/check-plan-specs.sh
template=$here/../../afe-spec/templates/spec-template.yaml
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
project=$dir/project
mkdir -p "$project/specs" "$project/src" "$project/plans/feat/specs/core"
cp "$template" "$project/specs/spec-template.yaml"
printf 'export const a = 1;\n' >"$project/src/a.ts"

spec() { # code, rules text (the second rule is optional), status
	cat <<EOF
---
code: $1
title: "A capability"
type: CORE
status: ${3:-draft}
summary: One line.
refs:
  - src/a.ts
related:
tests:
  - T-UNIT-001
---

## Intent

Why.

## Rules

- R1 When x, the system shall y.
${2:-}

## Acceptance

- A1 (R1) Given a, When b, Then c. [T-UNIT-001]
EOF
}

fails=0
out=""
code=0
run() {
	code=0
	out=$(cd "$project" && bash "$script" "$@" 2>&1) || code=$?
}
expect() { [ "$code" -eq "$2" ] || { echo "FAIL: $1 (exit $code, wanted $2)" >&2; printf '%s\n' "$out" | head -6 >&2; fails=$((fails + 1)); }; }
has() { case "$out" in *"$2"*) ;; *) echo "FAIL: $1 (output lacks: $2)" >&2; printf '%s\n' "$out" | head -6 >&2; fails=$((fails + 1)) ;; esac; }
snapshot() { (cd "$project" && find specs -type f | sort); }

# a good draft: checked as approved, then gone from specs/
spec S-CORE-001 >"$project/plans/feat/specs/core/S-CORE-001.md"
before=$(snapshot)
run plans/feat
expect "a good draft passes" 0
has "counted" "checking 1 draft specs as approved"
has "verdict" "PASS"
[ "$(snapshot)" = "$before" ] || { echo "FAIL: the drafts stayed in specs/" >&2; fails=$((fails + 1)); }

# the same from outside the project, with --root
code=0
out=$(cd "$dir" && bash "$script" "$project/plans/feat" --root "$project" 2>&1) || code=$?
expect "--root and an absolute plan path" 0

# a rule that no acceptance item covers: a draft would pass as a draft, but must hold as approved
spec S-CORE-001 '- R2 When q, the system shall r.' >"$project/plans/feat/specs/core/S-CORE-001.md"
run plans/feat
expect "an uncovered rule fails" 1
has "the checker's line" "uncovered"
has "verdict" "FAIL"
[ "$(snapshot)" = "$before" ] || { echo "FAIL: a failed check left drafts in specs/" >&2; fails=$((fails + 1)); }

# a code that is taken
spec S-CORE-001 >"$project/plans/feat/specs/core/S-CORE-001.md"
mkdir -p "$project/specs/core"
spec S-CORE-001 '' implemented >"$project/specs/core/S-CORE-001.md"
printf 'it("T-UNIT-001 a", () => {});\n' >"$project/src/a.test.ts"
run plans/feat
expect "a taken code is refused" 1
has "names it" "taken: specs/core/S-CORE-001.md exists"
rm -f "$project/specs/core/S-CORE-001.md" "$project/src/a.test.ts"

# usage and crashes are never a PASS
run plans/nope
expect "a plan without specs is refused" 2
mv "$project/specs/spec-template.yaml" "$dir/t.yaml"
spec S-CORE-001 >"$project/plans/feat/specs/core/S-CORE-001.md"
run plans/feat
expect "a checker that cannot start is a failure, not a pass" 1
has "says so" "checker did not finish"
mv "$dir/t.yaml" "$project/specs/spec-template.yaml"
run
expect "no argument is a usage error" 2

[ "$fails" -eq 0 ] || { echo "check-plan-specs.test.sh: $fails failure(s)" >&2; exit 1; }
echo "PASS check-plan-specs.sh"
