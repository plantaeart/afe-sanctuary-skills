---
name: afe-screenshots
description: "Use when a change touches what a user sees in a web, terminal or Linux desktop app (feature, bug fix, refactor that touches the UI) to look at the result, and when README images or demo GIFs are out of date. Drives the real UI through named scenes the project owns: web apps with Playwright (one PNG per state, theme and screen size), terminal apps in tmux (PNG screens and GIFs), desktop windows on an invisible screen (PNG), on fake data. Tests do not look at pixels; this does."
license: MIT
---

# Look at the real UI

Pictures of the running app, so a change is checked by eye and not only by tests. The skill ships the runners; **the project owns its scenes and how its app starts**, so updating the skill never touches them. Scripts: `S` = this skill's `scripts/` folder, run from the project root.

## Set up once per project

1. Choose the driver: **web** (a browser app, needs `@playwright/test` as a dev dependency), **terminal** (needs `tmux`, `python3` with Pillow, `ffmpeg` for GIFs) or **desktop** (a Linux window of any toolkit; tools in `references/desktop.md`).
2. Create the project files from `references/web.md`, `references/terminal.md` or `references/desktop.md` (config, one scene, a justfile or package script that calls the runner).
3. Add the output folder to `.gitignore`. Pictures go to the temp folder by default and are never committed; README images are a separate, explicit request (`--readme`, or `SHOTS_OUT=assets/imgs`).

## Web

```bash
node $S/web.ts --list                         # scene names and what they show
node $S/web.ts                                # every scene, six variants: dark|light x desktop|tablet|mobile
node $S/web.ts tour --variants dark-desktop,light-desktop
node $S/web.ts --readme                       # one flat dark desktop picture per shot, nothing deleted
node $S/web.ts --out /tmp/try                 # other folder (a folder under the temp dir is emptied first)
```

Output: `<out>/<scene>/<shot>.<theme>-<size>.png` and `index.md`. The runner loops, the project's `.agents/screenshots/config.ts` starts the app on fake data and the scenes in `.agents/screenshots/scenes/` drive it:

- A **scene** is a file exporting a default `{ name, about, run(page, snap) }`: click like an e2e test (roles and names, `waitFor` the state), call `snap('<shot>')` for every state worth a picture. One feature per scene. A file without a default scene is a helper and is not run.
- A scene that cannot reach its state fails with the page's visible text and the console errors: fix the cause, not the scene.
- The runner waits before each picture so popovers and animations finish (`settleMs`); a state that needs longer gets its own `waitFor` in the scene.

## Terminal

```bash
bash $S/tui.sh --list                         # shot names
bash $S/tui.sh                                # every shot -> PNG
bash $S/tui.sh banner modal                   # only these
bash $S/tui.sh --gif                          # every demo GIF
```

The app runs in tmux inside a sandbox under `/tmp` (the only place the runner empties), the project's `.agents/screenshots/tui.sh` scripts the keys, and `render-ansi.py` draws each captured screen. Fonts are configurable (`SHOTS_FONT_DIR`, `SHOTS_TEXT_FONTS`, `SHOTS_BOLD_FONT`, `SHOTS_EMOJI_FONT`); without them Pillow's own font is used.

## Linux desktop

```bash
bash $S/desktop.sh --list                     # shot names
bash $S/desktop.sh                            # every shot, dark and light, every window size
bash $S/desktop.sh forms --variants dark-desktop
```

Output: `<out>/<shot>/<picture>.<theme>-<size>.png`. The real app runs on an invisible screen in a sandbox: an empty home, the project read-only, and the real home, network, desktop session and running programs out of sight. The project's `.agents/screenshots/desktop.sh` drives it by what is written on screen (`click_text "New app"`, `await_text "Folder"`, `key ctrl+3`, `say "notes"`, `snap form`).

- **Picture every state, not every page**: each menu, dialog and question, and **every choice that changes a form** (each type, each tab). Two choices that look the same are a finding.
- A step that fails stops its shot and prints the text on screen, or what the app printed.

## The rule (a gate, not an extra)

A change that can alter what the user sees (a feature, a fix or a refactor touching a screen, a component, a style, a text) is **not done** until its pictures were taken and looked at: green tests, typecheck and lint do not replace it, and "the tests cover it" is not a reason to skip. Do not wait to be asked, and do not hand over first and offer the pictures later. Add or update the scene that shows it, run it, and **open the pictures yourself** (read each PNG, never judge from the file list). Look for clipped or overflowing content, horizontal scrollbars, unreadable text on dark or light, wrong state, content below the fold (scroll in the scene and snap that too), missing glyphs.

- **Default: every desktop picture of the changed scenes, dark and light** (`--variants dark-desktop,light-desktop`). Open all of them, not a sample.
- **Any layout change, or when the user says responsiveness matters or "check all formats"**: all six variants, every one opened.
- A fix for a layout bug: also the variant where the user saw it.
- If the pictures show something wrong or noisy, fix it and take them again; report what you changed because of them.
- A state the default start cannot reach (another login mode, seeded users, a feature flag) gets its own start option in the project's config and a scene flagged for it. Never skip the scene, and never judge that state from a test alone.
- In the hand-over say which pictures you opened and what you saw, and name any you generated but did not open. Never write "checked with screenshots" for pictures you did not look at.

## Safety

- Fake data only: the app starts in a temp data folder with the developer's own keys and tokens blanked, so no personal path, name or secret ends up in a picture. Check the pictures for them anyway before publishing any.
- Never point a scene at the developer's real profile or data.
- The runners never delete outside the temp folders they create.
- The desktop sandbox hides the real home. Open a path of it (`EXPOSE`) only when the app cannot start without it, never to show real data.
