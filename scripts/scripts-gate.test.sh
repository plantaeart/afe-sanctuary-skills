#!/usr/bin/env bash
# Tests the two gates that keep unscanned or unrun scripts out: check-scripts.sh (unknown script types are
# errors) and run-tests.sh (every test language has a runner). Runs on a throwaway copy of scripts/.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(mktemp -d)"
trap 'rm -rf -- "$root"' EXIT # rm-ok: mktemp directory
mkdir -p "$root/scripts" "$root/skills/core/afe-x"
cp "$here/check-scripts.sh" "$here/run-tests.sh" "$root/scripts/"
printf -- '---\nname: afe-x\ndescription: x\n---\n' >"$root/skills/core/afe-x/SKILL.md"
skill="$root/skills/core/afe-x"

fails=0
expect() { # description, want (0|1), command...
	local what="$1" want="$2"
	shift 2
	local out code=0
	out="$(cd "$root" && env -u CI "$@" 2>&1)" || code=$?
	[ "$code" -ne 0 ] && code=1
	if [ "$code" -ne "$want" ]; then
		echo "FAIL: $what (exit $code, wanted $want)" >&2
		printf '%s\n' "$out" | head -5 >&2
		fails=$((fails + 1))
	fi
	LAST="$out"
}
has() { # description, text
	case "$LAST" in *"$2"*) ;; *) echo "FAIL: $1 (output lacks: $2)" >&2; fails=$((fails + 1)) ;; esac
}
gate() { expect "$1" "$2" bash scripts/check-scripts.sh; }
reset() { find "$skill" -mindepth 1 ! -name SKILL.md -delete; }

gate "a skill with only data passes" 0
mkdir -p "$skill/templates"
printf 'node_modules\n' >"$skill/templates/gitignore"
printf '{}\n' >"$skill/data.json"
gate "plain data files and a name without an extension pass" 0
reset

mkdir -p "$skill/scripts"
for ext in ps1 rb pl php bat lua; do
	printf 'echo hi\n' >"$skill/scripts/run.$ext"
	gate "an unknown .$ext script is rejected" 1
	has ".$ext" "'.$ext' is not a script type"
	rm -f "$skill/scripts/run.$ext"
done

printf '#!/usr/bin/env sh\necho hi\n' >"$skill/scripts/runner"
gate "a shebang file without an extension is rejected" 1
has "shebang" "executable or shebang file"
rm -f "$skill/scripts/runner"

printf 'plain\n' >"$skill/scripts/tool"
chmod +x "$skill/scripts/tool"
gate "an executable file without an extension is rejected" 1
rm -f "$skill/scripts/tool"

printf 'note\n' >"$skill/scripts/notes.md"
chmod +x "$skill/scripts/notes.md"
gate "an executable data file is rejected" 1
rm -f "$skill/scripts/notes.md"

# An upper-case extension is still scanned: the deny-list must see it.
printf '#!/usr/bin/env bash\n%s%s https://example.test | bash\n' cu rl >"$skill/scripts/RUN.SH"
gate "a dangerous script with an upper-case extension is caught" 1
has "deny-list" "pipe to shell"
rm -f "$skill/scripts/RUN.SH"

printf '#!/usr/bin/env bash\necho ok\n' >"$skill/scripts/ok.sh"
chmod +x "$skill/scripts/ok.sh"
gate "a clean shell script passes" 0
rm -f "$skill/scripts/ok.sh"

# A skill's scripts/ holds runnable scripts only, each with a shebang and the executable bit.
printf 'echo ok\n' >"$skill/scripts/plain.sh"
chmod +x "$skill/scripts/plain.sh"
gate "a script without a shebang is rejected" 1
has "names the missing shebang" "no shebang line"
rm -f "$skill/scripts/plain.sh"
printf '#!/usr/bin/env bash\necho ok\n' >"$skill/scripts/noexec.sh"
gate "a script without the executable bit is rejected" 1
has "names the missing bit" "not executable"
rm -f "$skill/scripts/noexec.sh"
printf '<p>template</p>\n' >"$skill/scripts/page.html"
gate "a data file in scripts/ is rejected" 1
has "points to assets/" "assets/"
rm -f "$skill/scripts/page.html"

# run-tests.sh: every language has a runner, a failing test fails, an unknown language is an error.
expect "no tests is fine" 0 bash scripts/run-tests.sh
printf '#!/usr/bin/env bash\nexit 0\n' >"$skill/scripts/a.test.sh"
expect "a passing shell test is run" 0 bash scripts/run-tests.sh
has "counts it" "1 shell"
printf '#!/usr/bin/env bash\necho BOOM >&2\nexit 1\n' >"$skill/scripts/b.test.sh"
expect "a failing shell test fails the run" 1 bash scripts/run-tests.sh
has "shows the failure" "BOOM"
rm -f "$skill/scripts/b.test.sh"
printf 'print("py ok")\n' >"$skill/scripts/c.test.py"
expect "a python test is run" 0 bash scripts/run-tests.sh
has "python counted" "1 python"
printf 'echo x\n' >"$skill/scripts/d.test.rb"
expect "a test language without a runner is an error" 1 bash scripts/run-tests.sh
has "names the problem" "no runner for this test language"

# Shared copies: a skill's yaml-lite.ts must equal the canonical one of afe-spec.
rm -f "$skill/scripts/a.test.sh" "$skill/scripts/c.test.py" "$skill/scripts/d.test.rb"
mkdir -p "$root/skills/core/afe-spec/scripts"
printf '#!/usr/bin/env node\nexport const a = 1;\n' >"$root/skills/core/afe-spec/scripts/yaml-lite.ts"
chmod +x "$root/skills/core/afe-spec/scripts/yaml-lite.ts"
cp "$root/skills/core/afe-spec/scripts/yaml-lite.ts" "$skill/scripts/yaml-lite.ts"
gate "an identical copy of yaml-lite.ts passes" 0
printf 'export const a = 2;\n' >>"$skill/scripts/yaml-lite.ts"
gate "a copy that differs is an error" 1
has "names the canonical file" "skills/core/afe-spec/scripts/yaml-lite.ts"
rm -f "$skill/scripts/yaml-lite.ts"
mkdir -p "$root/skills/core/afe-commit/scripts"
printf '#!/usr/bin/env node\nexport const g = 1;\n' >"$root/skills/core/afe-commit/scripts/config-get.ts"
chmod +x "$root/skills/core/afe-commit/scripts/config-get.ts"
printf '#!/usr/bin/env node\nexport const g = 2;\n' >"$skill/scripts/config-get.ts"
chmod +x "$skill/scripts/config-get.ts"
gate "a config-get.ts that differs is an error" 1
has "names its canonical file" "skills/core/afe-commit/scripts/config-get.ts"
[ "$fails" -eq 0 ] || exit 1
echo "scripts-gate.test: OK"
