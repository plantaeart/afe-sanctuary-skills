<p align="center"><img src="assets/logo/badge.png" alt="afe-sanctuary-skills logo" width="128"></p>

# afe-sanctuary-skills

Project-agnostic agent skills, authored for [AFE](https://github.com/plantaeart/agent-for-everyone) and usable in any repo or agent that reads `SKILL.md` files.

Every skill we write starts with **`afe-`**, so you can tell it is ours. Skills we use but do not own (from `mattpocock/skills`, `antfu/skills`, ...) are listed in [INDEX.md](INDEX.md) with their upstream; they are not copied here.

## Install

```bash
# list what is available
npx skills add plantaeart/afe-sanctuary-skills --list

# one skill
npx skills add plantaeart/afe-sanctuary-skills --skill afe-commit

# everything
npx skills add plantaeart/afe-sanctuary-skills
```

AFE and its Grafts install the same way, so a skill has one home.

## Layout

```
skills/
  core/      workflow and hygiene, any language
  domain/    a field (game dev, music), still project-agnostic
```

Language, framework and tool skills we do not own (Python, Vue, Svelte, Playwright, ...) are listed in [INDEX.md](INDEX.md). A skill of ours for one of those goes in `skills/lang/<language>/`, `skills/framework/<name>/` or `skills/tool/<name>/`.

The full list with one-line descriptions: [INDEX.md](INDEX.md).

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md). Every change runs the same checks locally and in CI.

## License

[MIT](LICENSE)
