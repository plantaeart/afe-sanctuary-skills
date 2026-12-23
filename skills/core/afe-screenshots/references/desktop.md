# Linux desktop driver: the project file

One file, `.agents/screenshots/desktop.sh`, sourced by `scripts/desktop.sh`. It seeds fake data and drives the window.

```bash
SIZES="desktop=1100x760 narrow=560x760"   # window sizes; THEMES="dark light" is the default
PASS_ENV="APP"                            # variables the app or this file needs
# EXPOSE="$HOME/.toolchain"               # read-only paths of the real home, only when the app cannot start without them

# $HOME is empty before each shot. $THEME (dark or light) and $SIZE are set; $ROOT is the project, read-only.
fresh() {
	mkdir -p "$HOME/.config/myapp"
	printf '{"theme":"%s","items":["Fake item"]}' "$THEME" >"$HOME/.config/myapp/settings.json"
}
home() { app_start "$ROOT/target/release/myapp"; await_text "Welcome"; }

# One function per scene: shot_<name> (underscores are dashes on the command line).
shot_home() { home; snap page; click_text "Add"; await_text "New group"; snap add-menu; }
shot_form() {
	home
	click_text "New item"
	await_text "Name"
	snap note
	click_text "Picture"      # the other type: its form must differ
	snap picture
}
```

| Helper | Does |
| --- | --- |
| `app_start <command...>` | starts the app in `$HOME` and waits for its window |
| `await_text <regex>` | waits until a line on screen matches |
| `click_text <text> [nth]` | clicks the middle of a text; best match first, then from top to bottom |
| `click <x> <y> [right]`, `move`, `drag <x> <y> <x> <y>`, `scroll <x> <y> <steps>` | positions in the window, whatever the scale |
| `key <ctrl+3, Escape, Return, Down...>`, `say <text>` | types |
| `snap <name>` | the picture |

## Tools

`bwrap` (bubblewrap), `sway`, `grim`, `wtype`, `tesseract` with English, `python3` with Pillow, and `libwayland-client`. Add them to the project's dev environment. With Nix:

```nix
pkgs.bubblewrap pkgs.sway pkgs.grim pkgs.wtype (pkgs.tesseract.override { enableLanguages = [ "eng" ]; })
(pkgs.python3.withPackages (py: [ py.pillow ]))
# and in the shell's environment:
SHOTS_LIBWAYLAND = "${pkgs.wayland}/lib/libwayland-client.so.0";
```

The sandbox needs unprivileged user namespaces, which some CI machines switch off.

## Good to know

- The window is drawn at twice its size (`SHOTS_SCALE`), so small text stays sharp and readable for the finder.
- Text is found by reading the picture. An icon has no text: use `click`, with a position from the last picture (divide by the scale).
- After a click the mouse stays there, and its tooltip or hover color is in the next picture. `move` it away when that hides something.
- Build the app first; the project is read-only inside the sandbox.
- No desktop session in there: file pickers, notifications and the system tray do not appear. The screen has no minimise or maximise button. Check those on a real desktop.
- The app must follow `$THEME` through its own settings, written in `fresh`.
