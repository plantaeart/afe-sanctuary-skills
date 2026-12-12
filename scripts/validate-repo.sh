#!/usr/bin/env bash
# Repo rules the generic validators do not know about.
# Layout skills/<class>/<skill>/SKILL.md, naming, size, no binaries, no symlinks,
# executable bit only on scripts, README skill list in sync, third-party list consistent.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}" || exit 1
MAX_FILE_BYTES=204800
ALLOWED_KEYS='^(name|description|license|compatibility|metadata|allowed-tools)$'
status=0
fail() { echo "ERROR: $*" >&2; status=1; }

[ -d skills ] || { echo "ERROR: no skills/ directory" >&2; exit 1; }

# Layout: only class directories at depth 1, only skill directories at depth 2.
for f in skills/*; do
	[ -d "$f" ] || fail "$f: only class directories are allowed in skills/"
done
for f in skills/*/*; do
	[ -d "$f" ] || fail "$f: only skill directories are allowed in a class directory"
done

for dir in skills/*/*/; do
	dir="${dir%/}"
	folder="$(basename "$dir")"
	file="$dir/SKILL.md"
	[ -f "$file" ] || { fail "$dir: missing SKILL.md"; continue; }

	fm="$(awk 'NR==1 && $0!="---"{exit} NR>1 && $0=="---"{exit} NR>1{print}' "$file")"
	[ -n "$fm" ] || { fail "$file: missing frontmatter"; continue; }

	name="$(printf '%s\n' "$fm" | sed -n 's/^name:[[:space:]]*//p' | tr -d "\"'")"
	desc="$(printf '%s\n' "$fm" | sed -n 's/^description:[[:space:]]*//p')"
	[ "$name" = "$folder" ] || fail "$file: name '$name' must equal folder '$folder'"
	case "$folder" in afe-*) ;; *) fail "$dir: skills we author must start with 'afe-'" ;; esac
	[ -n "$desc" ] || fail "$file: description is empty"
	[ "${#desc}" -le 1024 ] || fail "$file: description over 1024 characters"

	while IFS= read -r key; do
		[[ "$key" =~ $ALLOWED_KEYS ]] || fail "$file: frontmatter key '$key' is not allowed"
	done < <(printf '%s\n' "$fm" | grep -oE '^[A-Za-z][A-Za-z0-9_-]*:' | tr -d ':')
done

# Files: no symlinks, no oversized files, no binaries, exec bit only in scripts/.
while IFS= read -r -d '' f; do
	if [ -L "$f" ]; then fail "$f: symlinks are not allowed"; continue; fi
	size="$(wc -c <"$f")"
	[ "$size" -le "$MAX_FILE_BYTES" ] || fail "$f: ${size} bytes, over ${MAX_FILE_BYTES}"
	if ! LC_ALL=C grep -Iq . "$f" && [ "$size" -gt 0 ]; then fail "$f: binary files are not allowed"; fi
	if [ -x "$f" ]; then
		case "$f" in */scripts/*) ;; *) fail "$f: executable bit only allowed inside scripts/" ;; esac
	fi
done < <(find skills -mindepth 1 \( -type f -o -type l \) -print0)

# Third-party list: never a copy, never an own name.
while IFS=$'\t' read -r tp_name tp_source _; do
	case "$tp_name" in ''|'#'*) continue ;; esac
	case "$tp_name" in afe-*) fail "third-party.tsv: '$tp_name' must not start with afe-" ;; esac
	case "$tp_source" in */*) ;; *) fail "third-party.tsv: '$tp_name' source must be owner/repo" ;; esac
	for copy in skills/*/"$tp_name"; do
		[ -e "$copy" ] && fail "third-party skill '$tp_name' is also copied in skills/"
	done
done <third-party.tsv

bash scripts/gen-readme.sh --check || status=1

[ "$status" -eq 0 ] && echo "validate-repo: OK"
exit "$status"
