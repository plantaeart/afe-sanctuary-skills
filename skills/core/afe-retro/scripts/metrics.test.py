#!/usr/bin/env python3
# Self-check for the bash command classifier of metrics.py. Prints PASS or raises.
import pathlib
import runpy

kind = runpy.run_path(str(pathlib.Path(__file__).with_name("metrics.py")))["_bash_kind"]

for command in (
    "bash .agents/skills/verify/scripts/verify.sh",
    "bash scripts/gate.sh",
    "just ci",
    "bash scripts/ci.sh",
    "make check",
):
    assert kind(command) == "verify", command

for command in (
    "cat skills/core/afe-verify/SKILL.md",
    "ls .agents/skills/verify/SKILL.md",
    "cat scripts/gate-parsers.ts",
):
    assert kind(command) != "verify", command

print("PASS metrics.py classifier")
