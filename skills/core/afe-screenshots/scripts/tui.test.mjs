#!/usr/bin/env node
// Tests of tui.sh with a fake tmux, a fake renderer and a fake ffmpeg (no terminal, no Pillow needed), and of
// render-ansi.py itself when Pillow is installed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'tui.sh');

const CONFIG = `
COLS=80 ROWS=24 GIF_COLS=60 GIF_ROWS=20 TITLE=demo
shot_home() { fresh; tmux_start "$S" myapp; snap home "Welcome" "Welcome"; }
shot_broken() { fresh; tmux_start "$S" myapp; snap broken "never shown" "x"; }
gif_tour() { fresh; tmux_start "$S" myapp; rec_start; frame 1; press Down; frame 0.5; rec_end tour; }
gif_lost() { fresh; tmux_start "$S" myapp; rec_start; frame 1; await "never shown"; rec_end lost; }
`;

// A fake tmux: logs every call; capture-pane prints $FAKE_SCREEN.
const TMUX = `#!/bin/sh
echo "tmux $*" >> "$SHIM_LOG"
echo "NO_COLOR=\${NO_COLOR-unset}" >> "$SHIM_LOG"
case "$1" in capture-pane) cat "$FAKE_SCREEN" ;; esac
exit 0
`;
const RENDER = `#!/bin/sh
echo "render $*" >> "$SHIM_LOG"
echo png > "$2"
`;
const FFMPEG = `#!/bin/sh
echo "ffmpeg $*" >> "$SHIM_LOG"
for last; do :; done
echo gif > "$last"
`;

function project(config = CONFIG) {
	const dir = mkdtempSync(join(tmpdir(), 'tui-test-'));
	const bin = join(dir, 'bin');
	mkdirSync(bin);
	for (const [name, body] of [['tmux', TMUX], ['render', RENDER], ['ffmpeg', FFMPEG]]) {
		writeFileSync(join(bin, name), body);
		chmodSync(join(bin, name), 0o755);
	}
	mkdirSync(join(dir, '.agents/screenshots'), { recursive: true });
	writeFileSync(join(dir, '.agents/screenshots/tui.sh'), config);
	writeFileSync(join(dir, 'screen.txt'), 'Welcome to the app\n');
	return { dir, bin, out: join(dir, 'out'), log: join(dir, 'log.txt') };
}
function run(p, args = [], env = {}) {
	const r = spawnSync('bash', [runner, ...args], {
		cwd: p.dir,
		encoding: 'utf8',
		env: {
			...process.env,
			PATH: `${p.bin}:${process.env.PATH}`,
			SHIM_LOG: p.log,
			FAKE_SCREEN: join(p.dir, 'screen.txt'),
			SHOTS_RENDERER: join(p.bin, 'render'),
			SHOTS_OUT: p.out,
			SHOTS_SANDBOX: `/tmp/tui-sandbox-${process.pid}`,
			SHOTS_AWAIT_TRIES: '1',
			...env
		}
	});
	return { code: r.status, out: r.stdout + r.stderr, log: existsSync(p.log) ? readFileSync(p.log, 'utf8') : '' };
}
const done = (p) => rmSync(p.dir, { recursive: true, force: true });

test('--list names the shots, or the GIFs with --gif, and needs no tool', () => {
	const p = project();
	assert.deepEqual(run(p, ['--list']).out.trim().split('\n'), ['broken', 'home']);
	assert.deepEqual(run(p, ['--gif', '--list']).out.trim().split('\n'), ['lost', 'tour']);
	assert.equal(run(p, ['--list']).log, '');
	done(p);
});

test('a shot starts the app in a pane of the configured size, renders the screen and cleans up', () => {
	const p = project();
	const r = run(p, ['home']);
	assert.equal(r.code, 0, r.out);
	assert.match(r.out, /ALL OK/);
	assert.ok(existsSync(join(p.out, 'home.png')));
	assert.match(r.log, /tmux new-session -d -s \S+ -x 80 -y 24 -c \S+ myapp/);
	assert.match(r.log, /render \S+ \S+home\.png --from Welcome --title demo/);
	assert.match(r.log, /tmux kill-session/);
	assert.ok(!existsSync(`/tmp/tui-sandbox-${process.pid}`));
	done(p);
});

test('NO_COLOR of the calling shell does not reach the pictured app', () => {
	const p = project();
	const r = run(p, ['home'], { NO_COLOR: '1' });
	assert.equal(r.code, 0, r.out);
	assert.match(r.log, /NO_COLOR=unset/);
	assert.doesNotMatch(r.log, /NO_COLOR=1/);
	done(p);
});

test('a screen that never matches fails the shot with the screen text and no file', () => {
	const p = project();
	const r = run(p, ['broken']);
	assert.equal(r.code, 1);
	assert.match(r.out, /FAIL waiting for: never shown/);
	assert.match(r.out, /Welcome to the app/);
	assert.ok(!existsSync(join(p.out, 'broken.png')));
	done(p);
});

test('an unknown shot fails, and so does a sandbox outside /tmp or a missing project file', () => {
	const p = project();
	const unknown = run(p, ['nope']);
	assert.equal(unknown.code, 1);
	assert.match(unknown.out, /unknown shot: nope/);
	const outside = run(p, ['home'], { SHOTS_SANDBOX: '/var/tmp-not-allowed/x' });
	assert.equal(outside.code, 2);
	assert.match(outside.out, /under \/tmp/);
	rmSync(join(p.dir, '.agents/screenshots/tui.sh'));
	assert.equal(run(p, ['home']).code, 2);
	done(p);
});

test('a GIF draws every frame on a fixed grid and joins them with ffmpeg', () => {
	const p = project();
	const r = run(p, ['--gif', 'tour']);
	assert.equal(r.code, 0, r.out);
	assert.ok(existsSync(join(p.out, 'tour.gif')));
	assert.equal((r.log.match(/render .* --fixed 60x20 --title demo/g) ?? []).length, 3);
	assert.match(r.log, /ffmpeg .*concat/);
	done(p);
});

test('a GIF whose step never reached its screen leaves the existing file as it was', () => {
	const p = project();
	mkdirSync(p.out, { recursive: true });
	writeFileSync(join(p.out, 'lost.gif'), 'old');
	const r = run(p, ['--gif', 'lost']);
	assert.equal(r.code, 1);
	assert.match(r.out, /file left as is/);
	assert.equal(readFileSync(join(p.out, 'lost.gif'), 'utf8'), 'old');
	assert.ok(!/ffmpeg/.test(r.log));
	done(p);
});

const pillow = spawnSync('python3', ['-c', 'import PIL'], { encoding: 'utf8' }).status === 0;

test('render-ansi.py draws colours, emoji and wide text to a PNG, even without the preferred fonts', { skip: !pillow }, () => {
	const dir = mkdtempSync(join(tmpdir(), 'render-test-'));
	const ansi = join(dir, 'in.ansi');
	writeFileSync(ansi, 'Title\n\x1b[31mred\x1b[0m \x1b[1mbold\x1b[0m 🎉 日本\nlast line\n');
	const env = { ...process.env, SHOTS_FONT_DIR: join(dir, 'no-fonts') };
	const crop = spawnSync('python3', [join(here, 'render-ansi.py'), ansi, join(dir, 'a.png'), '--from', 'red'], { env, encoding: 'utf8' });
	assert.equal(crop.status, 0, crop.stderr);
	const png = readFileSync(join(dir, 'a.png'));
	assert.equal(png.subarray(1, 4).toString(), 'PNG');
	const fixed = spawnSync('python3', [join(here, 'render-ansi.py'), ansi, join(dir, 'b.png'), '--fixed', '20x5'], { env, encoding: 'utf8' });
	assert.equal(fixed.status, 0, fixed.stderr);
	const lost = spawnSync('python3', [join(here, 'render-ansi.py'), ansi, join(dir, 'c.png'), '--from', 'nothing matches'], { env, encoding: 'utf8' });
	assert.notEqual(lost.status, 0);
	assert.match(lost.stderr, /matches no line/);
	rmSync(dir, { recursive: true, force: true });
});
