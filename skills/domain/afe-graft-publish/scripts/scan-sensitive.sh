#!/usr/bin/env bash
# Read-only scan of a git repo before it goes public: tracked files and the full history.
# Usage: scan-sensitive.sh [--strict] [dir]
# Output: one line per finding, BLOCK / WARN / INFO, never the secret itself.
# Exit: 1 when anything blocks (with --strict, also on WARN), else 0. No network; gitleaks runs only if installed.
set -uo pipefail

strict=0
if [ "${1:-}" = "--strict" ]; then strict=1; shift; fi
dir="${1:-.}"
cd "$dir" || { echo "ERROR: cannot enter $dir" >&2; exit 2; }
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "ERROR: $dir is not a git repository" >&2; exit 2; }

blocks=0
warns=0
note() { # level, text
	case "$1" in BLOCK) blocks=$((blocks + 1)) ;; WARN) warns=$((warns + 1)) ;; esac
	printf '%-5s %s\n' "$1" "$2"
}

# Secrets: one extended regex, usable by grep -E and git -G.
secret_re='gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(password|passwd|secret|token|api_?key)[[:space:]]*[:=][[:space:]]*["'"'"'][A-Za-z0-9_./+=-]{12,}["'"'"']'
# File names that hold secrets or data that must not be published (an .env.example is fine).
name_re='(^|/)(\.env(\.[^/]*)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.[a-z]+)?|[^/]*\.(pem|key|p12|pfx|kdbx|sqlite3?|db))$'
# Not content worth scanning: lock files hold hashes that look like keys.
skip=(':!*.lock' ':!*lock.json' ':!*.lockb' ':!*.map' ':!*.svg')

# 1. tracked file names
while IFS= read -r f; do
	case "$f" in *.example | *.sample | *.template) continue ;; esac
	note BLOCK "tracked file that usually holds secrets or data: $f"
done < <(git ls-files | grep -E "$name_re" || true)

# 2. tracked content
while IFS= read -r hit; do
	note BLOCK "secret-shaped text at ${hit} (content not shown)"
done < <(git grep -InE "$secret_re" -- . "${skip[@]}" | cut -d: -f1,2 || true)

# 3. history: the same names and patterns in any commit, including deleted files
while IFS= read -r f; do
	[ -n "$f" ] || continue
	case "$f" in *.example | *.sample | *.template) continue ;; esac
	if ! git ls-files --error-unmatch -- "$f" >/dev/null 2>&1; then
		note BLOCK "in history, no longer tracked: $f (rewrite history and rotate what it held)"
	fi
done < <(git log --all --name-only --format= | sort -u | grep -E "$name_re" || true)

mapfile -t commits < <(git log --all -G"$secret_re" --format='%h' -- . "${skip[@]}" 2>/dev/null || true)
if [ "${#commits[@]}" -gt 0 ] && [ -n "${commits[0]}" ]; then
	note BLOCK "secret-shaped text added or removed in ${#commits[@]} commit(s), first: ${commits[0]} (check: git show ${commits[0]}); rewrite history and rotate it"
fi

# 4. softer signals
while IFS= read -r hit; do
	note WARN "absolute local path at ${hit%%:*}"
done < <(git grep -InE '/home/[A-Za-z0-9_.-]+|/Users/[A-Za-z0-9_.-]+|[A-Za-z]:[\]Users' -- . "${skip[@]}" | cut -d: -f1,2 || true)

while IFS= read -r f; do
	[ -f "$f" ] || continue
	size=$(wc -c <"$f")
	[ "$size" -gt 1048576 ] && note WARN "tracked file over 1 MB: $f"
done < <(git ls-files)
while IFS= read -r f; do
	note WARN "tracked media or archive (client data?): $f"
done < <(git ls-files | grep -iE '\.(mp4|mov|mkv|avi|zip|tar|gz|7z|psd|xlsx|docx|pptx|pdf)$' | head -20 || true)

if [ -f .gitignore ]; then
	grep -qE '^\.env' .gitignore || note WARN ".gitignore does not ignore .env"
else
	note WARN "no .gitignore"
fi

mapfile -t emails < <(git log --all --format='%ae%n%ce' | sort -u)
note INFO "author and committer addresses are public once the repo is: ${#emails[@]} distinct (list: git log --all --format=%ae | sort -u)"

# 5. gitleaks, when present
if command -v gitleaks >/dev/null 2>&1; then
	gitleaks detect --no-banner --redact >/dev/null 2>&1 || note BLOCK "gitleaks reports leaks (run: gitleaks detect --redact)"
else
	note INFO "gitleaks not installed; this scan is pattern-based and can miss secrets without a known shape"
fi

echo "scan: ${blocks} blocking, ${warns} warning(s)"
[ "$blocks" -eq 0 ] || exit 1
[ "$strict" -eq 0 ] || [ "$warns" -eq 0 ] || exit 1
exit 0
