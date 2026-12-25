#!/usr/bin/env bash
# PRINTS, never runs, the gh commands that make a Graft repo public and protect main
# (or, with --back-to-private, make it private again). The agent shows each block, asks, then runs it.
# Usage: publish-plan.sh [--back-to-private] [--repo owner/name] [dir]
# The required check names are the job names found in .github/workflows.
set -euo pipefail

back=0
repo=""
while [ $# -gt 0 ]; do
	case "$1" in
	--back-to-private) back=1; shift ;;
	--repo) repo="${2:?--repo needs owner/name}"; shift 2 ;;
	*) break ;;
	esac
done
cd "${1:-.}"

if [ -z "$repo" ]; then
	url=$(git remote get-url origin 2>/dev/null || true)
	repo=$(printf '%s' "$url" | sed -E 's#^(https://github\.com/|git@github\.com:)##; s#\.git$##')
fi
case "$repo" in */*) ;; *) echo "ERROR: no GitHub origin; pass --repo owner/name" >&2; exit 2 ;; esac

if [ "$back" -eq 1 ]; then
	cat <<EOF
# Back to private. Forks, clones and anything cached stay public, and stars and watchers are lost.
gh repo edit $repo --visibility private --accept-visibility-change-consequences
EOF
	exit 0
fi

# Job names become the status check names (a job with a matrix has names GitHub builds per value).
checks=()
for wf in .github/workflows/*.yml .github/workflows/*.yaml; do
	[ -f "$wf" ] || continue
	while IFS= read -r name; do
		if [[ "$name" == *'$'*'{{'* ]]; then
			echo "# WARNING: job '$name' in $wf uses a matrix; list its real check names by hand" >&2
		else
			checks+=("$name")
		fi
	done < <(awk '
		/^jobs:/ { in_jobs = 1; next }
		/^[^ #]/ { in_jobs = 0 }
		in_jobs && /^  [A-Za-z0-9_-]+:[[:space:]]*$/ { id = $1; sub(":", "", id); n++; order[n] = id; shown[id] = id }
		in_jobs && /^    name:/ { nm = $0; sub(/^    name:[[:space:]]*/, "", nm); gsub(/["\047]/, "", nm); shown[order[n]] = nm }
		END { for (i = 1; i <= n; i++) print shown[order[i]] }' "$wf")
done
[ "${#checks[@]}" -gt 0 ] || { echo "ERROR: no CI job found in .github/workflows; run ci-init.sh first" >&2; exit 3; }

list=""
for c in "${checks[@]}"; do list="${list}{\"context\": \"$c\"}, "; done
list="[${list%, }]"

cat <<EOF
# 1. Make it public. Irreversible in effect: history, issues and the code become readable by anyone.
#    Run scan-sensitive.sh first; it must report no blocking finding.
gh repo edit $repo --visibility public --accept-visibility-change-consequences

# 2. Repo settings: squash and rebase only, branches deleted after merge, no wiki or discussions.
gh repo edit $repo --delete-branch-on-merge --enable-merge-commit=false --enable-squash-merge --enable-rebase-merge --enable-wiki=false --enable-discussions=false --enable-issues
gh repo edit $repo --add-topic afe-graft --add-topic afe

# 3. Actions: a read-only token, and workflows cannot approve pull requests.
gh api -X PUT repos/$repo/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false

# 4. Security features (free on public repos): secret scanning, push protection, alerts, private reports.
gh api -X PATCH repos/$repo --input - <<'JSON'
{"security_and_analysis": {"secret_scanning": {"status": "enabled"}, "secret_scanning_push_protection": {"status": "enabled"}}}
JSON
gh api -X PUT repos/$repo/vulnerability-alerts
gh api -X PUT repos/$repo/private-vulnerability-reporting

# 5. Protect main. Run it after the first green CI run on main, so GitHub knows the check names.
#    GitHub may answer "Repository has been locked" for a few seconds after step 1: retry.
gh api -X POST repos/$repo/rulesets --input - <<'JSON'
{
  "name": "Main protection",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["refs/heads/main"], "exclude": []}},
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {"type": "pull_request", "parameters": {
      "required_approving_review_count": 0,
      "dismiss_stale_reviews_on_push": false,
      "required_reviewers": [],
      "require_code_owner_review": false,
      "require_last_push_approval": false,
      "required_review_thread_resolution": true,
      "require_extra_approval_for_unattributed_changes": true,
      "allowed_merge_methods": ["squash", "rebase"]
    }},
    {"type": "required_status_checks", "parameters": {
      "strict_required_status_checks_policy": true,
      "do_not_enforce_on_create": false,
      "required_status_checks": $list
    }}
  ]
}
JSON

# 6. Check, from a clean checkout: a direct push to main must be rejected.
git commit --allow-empty -m "test: rejected" && git push origin main; git reset --hard origin/main # guard-ok: printed for the owner to try, a rejected push is expected
EOF
