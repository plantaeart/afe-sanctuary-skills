## What changes

<!-- New skill, fix to a skill, tooling. One line. -->

## Checklist

- [ ] `just ci` (or `bash scripts/ci.sh`) is green locally
- [ ] Skill folder and `name` are `afe-<short-name>`, inside `skills/<class>/`
- [ ] `description` says what it does and when to use it
- [ ] Project-agnostic: no project names, absolute paths, emails or tokens
- [ ] Scripts: no network, no remote exec, no destructive `rm`, shellcheck-clean
- [ ] README skill list regenerated (`just readme`)
