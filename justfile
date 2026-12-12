# Same checks as CI. Without just: bash scripts/ci.sh
default:
    @just --list

# Install skills-ref (pinned, same commit as CI)
setup:
    uv tool install 'git+https://github.com/agentskills/agentskills.git@69ef37e9424c0a7ea9dd2293b559e43ec8176379#subdirectory=skills-ref'

# Everything CI runs
ci:
    bash scripts/ci.sh

# Rebuild the skill list in README.md after adding or changing a skill
readme:
    bash scripts/gen-readme.sh
