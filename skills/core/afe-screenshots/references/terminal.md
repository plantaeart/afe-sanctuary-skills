# Terminal driver: the project file

One file, `.agents/screenshots/tui.sh`, sourced by `scripts/tui.sh`. It defines the sandbox, the shots and the GIFs.

```bash
COLS=110 ROWS=40            # pane size of the shots
GIF_COLS=100 GIF_ROWS=30    # pane size of the GIFs (every frame is exactly this grid)
TITLE=myapp                 # window title drawn on the picture

# A clean sandbox with fake data. $S is under /tmp; reset_sandbox empties it.
fresh() {
	reset_sandbox
	mkdir -p "$S/project"
	printf 'fake note\n' > "$S/project/note.txt"
}

# One function per picture: shot_<name> (underscores are dashes on the command line).
# snap <name> <regex to wait for> <regex of the first line to keep>
shot_start() { fresh; tmux_start "$S/project" env HOME="$S/home" myapp; snap start "Welcome" "Welcome"; }
shot_menu()  { fresh; tmux_start "$S/project" env HOME="$S/home" myapp; await "Welcome"; key Down Enter; snap menu "Settings" "Settings"; }

# One function per GIF: gif_<name>. frame <seconds> grabs the pane; press <keys> sends then grabs; typed <text>
# types one character at a time; rec_end <name> draws and joins the frames.
gif_tour() {
	fresh; tmux_start "$S/project" env HOME="$S/home" myapp; rec_start; await "Welcome"; frame 1
	press Down; press Enter; await "Settings"; frame 1.5
	rec_end tour
}

# Optional: print "x,y" when the real cursor should be drawn on the picture (read the ANSI file given as $1).
# cursor_arg() { ... }
```

Helpers: `tmux_start <dir> <command...>`, `await <regex>` (fails the shot with the screen text), `key <tmux keys>`, `say <text>`, `snap`, `rec_start`, `frame`, `press`, `typed`, `rec_end`, `reset_sandbox`. A step that never reached its screen fails the shot, and an existing GIF is left as it was.

Always set `HOME` (and any config folder variable of the app) to a folder under `$S`, so the app never reads or writes the developer's real profile.

Needs `tmux`, `python3` with Pillow, and `ffmpeg` for GIFs. Output goes to `SHOTS_OUT` (default under the temp folder); README images are written by pointing it at the project's image folder on purpose.

After a run, open every PNG. For a GIF, look at several frames: `ffmpeg -i x.gif -vf "fps=1/2,scale=450:-1,tile=3x3" -frames:v 1 sheet.png`.
