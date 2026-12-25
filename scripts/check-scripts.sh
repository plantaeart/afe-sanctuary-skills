#!/usr/bin/env bash
# Safety checks on every script the repo ships (skills/**/scripts and scripts/).
#   - a skill's scripts/ holds runnable scripts only, each with a shebang and the executable bit
#   - bash -n and shellcheck on .sh, py_compile on .py
#   What a script may not do is check-guard.sh's (guard.ts).
# Strict in CI (a missing shellcheck fails), lenient locally.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}" || exit 1
status=0
fail() { echo "ERROR: $*" >&2; status=1; }

mapfile -d '' shells < <(find skills scripts -type f -iname '*.sh' -print0)
mapfile -d '' pys < <(find skills scripts -type f -iname '*.py' -print0)
mapfile -d '' jss < <(find skills scripts -type f \( -iname '*.js' -o -iname '*.mjs' -o -iname '*.cjs' -o -iname '*.ts' \) -print0)
mapfile -d '' gds < <(find skills scripts -type f -iname '*.gd' -print0)
mapfile -d '' htmls < <(find skills scripts -type f -iname '*.html' -print0)

# Every file must be either scanned below (a known script type) or plain data. A file in a language this
# checker does not know would ship unscanned, so it is an error until a scanner or an allowlist entry exists.
scanned_ext=' sh py js mjs cjs ts gd html '
data_ext=' md txt json tscn godot yml yaml csv tsv svg '
while IFS= read -r -d '' f; do
	base="${f##*/}"
	if [[ "$base" == *.* ]]; then
		ext="${base##*.}"; ext="${ext,,}"
		case "$scanned_ext" in *" $ext "*) continue ;; esac
		case "$data_ext" in *" $ext "*) is_data=1 ;; *) is_data=0 ;; esac
		[ "$is_data" -eq 1 ] || fail "$f: '.$ext' is not a script type this checker scans or a known data type; add a scanner or an allowlist entry in scripts/check-scripts.sh"
	fi
	# Whatever the name: a shebang or an executable bit marks code. Only scanned types may carry them.
	if [ -x "$f" ] || [ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ]; then
		fail "$f: executable or shebang file of a type this checker does not scan"
	fi
done < <(find skills scripts -type f -print0)

# A skill's scripts/ holds runnable scripts only: each one has a shebang and the executable bit. Projects that
# install the skill check the same rule (afe-ci-check validate-skills.sh); data goes in assets/ or references/.
for f in skills/*/*/scripts/*; do
	[ -f "$f" ] || continue
	[ -x "$f" ] || fail "$f: not executable (chmod +x); data files belong in the skill's assets/ or references/"
	[ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ] || fail "$f: no shebang line (#!/usr/bin/env <interpreter>)"
done

for f in "${shells[@]}"; do
	bash -n "$f" || fail "$f: syntax error"
done
if [ "${#shells[@]}" -gt 0 ]; then
	if command -v shellcheck >/dev/null 2>&1; then
		shellcheck "${shells[@]}" || status=1
	elif [ -n "${CI:-}" ]; then
		fail "shellcheck is required in CI but not on PATH"
	else
		echo "shellcheck not installed. Skipping."
	fi
fi
for f in "${pys[@]}"; do
	python3 -m py_compile "$f" || fail "$f: syntax error"
	rm -rf "$(dirname "$f")/__pycache__"
done

for f in "${jss[@]}"; do
	case "$f" in *.ts) continue ;; esac
	node --check "$f" || fail "$f: syntax error"
done

# A file several skills read is shipped as a copy in each (skills install separately). The copies must stay identical.
# Each entry: the file name, then the copy that is the source of truth.
shared=(
	"yaml-lite.ts skills/core/afe-spec/scripts/yaml-lite.ts"
	"config-get.ts skills/core/afe-commit/scripts/config-get.ts"
)
for entry in "${shared[@]}"; do
	name=${entry%% *}
	canonical=${entry#* }
	[ -f "$canonical" ] || continue
	while IFS= read -r -d '' f; do
		[ "$f" = "$canonical" ] || cmp -s "$canonical" "$f" || fail "$f: differs from $canonical (copy it over, byte for byte)"
	done < <(find skills -type f -name "$name" -print0)
done

[ "$status" -eq 0 ] && echo "check-scripts: OK (${#shells[@]} shell, ${#pys[@]} python, ${#jss[@]} js/ts, ${#gds[@]} gdscript, ${#htmls[@]} html)"
exit "$status"
