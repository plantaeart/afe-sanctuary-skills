#!/usr/bin/env bash
# Mirrors .github/workflows/ci.yml locally. Strict when CI is set.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
status=0
for step in validate-skills validate-repo scan-private check-scripts run-tests; do
	echo "=== $step ==="
	bash "scripts/$step.sh" || status=1
done
echo "=== check-guard ==="
node scripts/check-guard.ts || status=1
if command -v gitleaks >/dev/null 2>&1; then
	echo "=== gitleaks ==="
	gitleaks detect --no-git --no-banner --redact || status=1
else
	echo "gitleaks not installed. Skipping (CI runs it)."
fi
exit "$status"
