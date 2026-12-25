#!/usr/bin/env node
// Tests of desktop.sh: its checks without any tool, the text finder on recorded OCR output, and, where the tools are
// installed, one real window on the invisible screen (a terminal that reports what it is clicked and typed).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'desktop.sh');
const finder = join(here, 'desktop-find.py');

function project(config) {
	const dir = mkdtempSync(join(tmpdir(), 'desktop-test-'));
	mkdirSync(join(dir, '.agents/screenshots'), { recursive: true });
	writeFileSync(join(dir, '.agents/screenshots/desktop.sh'), config);
	return { dir, out: join(dir, 'out') };
}
function run(p, args = [], env = {}) {
	const r = spawnSync('bash', [runner, ...args], {
		cwd: p.dir,
		encoding: 'utf8',
		env: { ...process.env, SHOTS_OUT: p.out, SHOTS_SANDBOX: `/tmp/desktop-sandbox-${process.pid}`, SHOTS_AWAIT_TRIES: '4', ...env }
	});
	return { code: r.status, out: r.stdout + r.stderr };
}
const done = (p) => rmSync(p.dir, { recursive: true, force: true });

test('--list names the shots and needs no tool', () => {
	const p = project('shot_home() { :; }\nshot_new_app() { :; }\n');
	const r = run(p, ['--list']);
	assert.equal(r.code, 0, r.out);
	assert.deepEqual(r.out.trim().split('\n'), ['home', 'new-app']);
	done(p);
});

test('a sandbox outside /tmp, an unknown shot, variant or size and a missing project file are refused before anything starts', () => {
	const p = project('SIZES="desktop=800x600"\nshot_home() { :; }\n');
	assert.match(run(p, [], { SHOTS_SANDBOX: '/var/x' }).out, /under \/tmp/);
	assert.match(run(p, [], { SHOTS_SANDBOX: '/tmp/../var/x' }).out, /under \/tmp/);
	assert.match(run(p, ['nope']).out, /unknown shot: nope/);
	assert.match(run(p, ['--variants', 'dark-phone']).out, /unknown variant: dark-phone/);
	assert.equal(run(p, ['nope']).code, 2);
	rmSync(join(p.dir, '.agents/screenshots/desktop.sh'));
	assert.equal(run(p).code, 2);
	const bad = project('SIZES="desktop=big"\nshot_home() { :; }\n');
	assert.match(run(bad).out, /size must be <name>=<width>x<height>/);
	done(p);
	done(bad);
});

test('missing tools are named', () => {
	const p = project('shot_home() { :; }\n');
	const bin = join(p.dir, 'bin');
	mkdirSync(bin);
	const which = (name) => spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
	for (const name of ['bash', 'sed', 'tr', 'dirname', 'realpath', 'mkdir', 'rm', 'cat']) {
		writeFileSync(join(bin, name), `#!/bin/sh\nexec ${which(name)} "$@"\n`, { mode: 0o755 });
	}
	const r = spawnSync(which('bash'), [runner], { cwd: p.dir, encoding: 'utf8', env: { PATH: bin, SHOTS_OUT: p.out } });
	assert.equal(r.status, 2, r.stdout + r.stderr);
	assert.match(r.stderr, /missing:.*bwrap.*sway.*grim.*wtype.*tesseract/);
	done(p);
});

// Columns: level page block par line word left top width height conf text
const TSV = [
	'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
	'5\t1\t1\t1\t1\t1\t200\t40\t60\t20\t95\tStart',
	'5\t1\t1\t1\t1\t2\t270\t40\t40\t20\t95\tnow',
	'5\t1\t1\t1\t1\t3\t400\t40\t20\t20\t60\t+',
	'5\t1\t1\t1\t1\t4\t430\t40\t40\t20\t95\tAdd',
	'5\t1\t1\t1\t1\t5\t480\t40\t40\t20\t95\tapp',
	'5\t1\t2\t1\t1\t1\t100\t200\t80\t20\t90\tSettlngs',
	'5\t1\t3\t1\t1\t1\t100\t300\t80\t20\t90\tSettings'
].join('\n');
const find = (...args) => spawnSync('python3', [finder, ...args], { input: TSV, encoding: 'utf8' });

test('text is found by its words, in window coordinates, and the nth of several can be asked for', () => {
	assert.equal(find('Add app', '--scale', '2').stdout.trim(), '237 25');
	assert.equal(find('start now').stdout.trim(), '255 50');
	assert.equal(find('Settings').stdout.trim(), '140 310', 'an exact match wins over a misread one');
	assert.equal(find('Settings', '--nth', '2').stdout.trim(), '140 210', 'then the misread one');
	assert.match(find('--lines').stdout, /^Start now \+ Add app$/m);
});

test('text that is not there fails and says what is', () => {
	const r = find('Delete');
	assert.equal(r.status, 1);
	assert.match(r.stderr, /Start now/);
});

const has = (command) => spawnSync('sh', ['-c', command], { encoding: 'utf8' }).status === 0;
const readable = has('python3 -c "import PIL"') && has('command -v tesseract'); // guard-ok: checks that a module is installed

test('text on a coloured button and in an outlined one is read', { skip: readable ? false : 'needs tesseract and Pillow' }, () => {
	const dir = mkdtempSync(join(tmpdir(), 'desktop-read-'));
	const draw = `
import sys
from PIL import Image, ImageDraw, ImageFont
page = Image.new("RGB", (900, 300), "#1a1714")
draw = ImageDraw.Draw(page)
font = ImageFont.load_default(26)
draw.rounded_rectangle((60, 60, 260, 120), 16, fill="#ff6f59")
draw.text((100, 74), "Add app", font=font, fill="#1a1714")
draw.rounded_rectangle((320, 60, 520, 120), 16, outline="#8a8370", width=2)
draw.text((370, 74), "Remove", font=font, fill="#f5efe2")
page.save(sys.argv[1])
`;
	assert.equal(spawnSync('python3', ['-c', draw, join(dir, 'a.png')]).status, 0);
	assert.equal(spawnSync('python3', [finder, '--clean', join(dir, 'a.png'), join(dir, 'b.png'), '--scale', '2']).status, 0);
	const read = spawnSync('tesseract', [join(dir, 'b.png'), '-', '--psm', '11', 'tsv'], { encoding: 'utf8' }).stdout;
	const at = (text) => spawnSync('python3', [finder, text], { input: read, encoding: 'utf8' }).stdout.trim().split(' ').map(Number);
	assert.ok(at('Add app')[0] > 60 && at('Add app')[0] < 260, read);
	assert.ok(at('Remove')[0] > 320 && at('Remove')[0] < 520, read);
	rmSync(dir, { recursive: true, force: true });
});

const tools = ['bwrap', 'sway', 'grim', 'wtype', 'tesseract', 'foot', 'python3'];
const missing = tools.filter((tool) => !has(`command -v ${tool}`));
const sandboxes = has('bwrap --ro-bind / / --dev /dev --proc /proc --unshare-pid --unshare-net true');
const skip = missing.length ? `needs ${missing.join(', ')}` : sandboxes ? false : 'this computer does not allow a sandbox';

// A terminal as the app: it prints a button, reports clicks and shows what is typed.
const APP = `#!/usr/bin/env bash
printf '\\e[?1000h\\e[?1006h'
printf '\\n\\n    Press here\\n\\n    theme %s\\n' "$1"
[ -e "$REAL_HOME/desktop-test-secret" ] && echo "    home visible"
touch "$OUTSIDE/written" 2>/dev/null && echo "    can write"
stty -echo -icanon
IFS= read -r -d M click
printf '\\n    clicked once\\n'
printf '\\e[?1000l'
stty echo icanon
IFS= read -r line
printf '\\n    typed %s\\n' "$line"
sleep 30
`;

test('a real window is clicked by its text, typed into and pictured in each variant, away from the real home', { skip }, () => {
	const p = project(`
SIZES="wide=700x400 small=480x300"
PASS_ENV="REAL_HOME OUTSIDE"
app() { app_start foot --font=monospace:size=14 bash "$ROOT/app.sh" "$THEME"; await_text "Press here"; }
shot_click() {
	app
	click_text "Press here"
	await_text "clicked once"
	say "first letters kept"
	key Return
	await_text "typed first letters kept"
	snap typed
}
shot_wheel() {
	app_start env WAYLAND_DEBUG=1 foot --font=monospace:size=14 bash -c 'seq 100; sleep 30'
	scroll 100 100 2
	scroll 100 100 -3
	grep -oE 'axis_(value120|discrete)\\(.*' "$S/app.log"
}
shot_lost() { app; await_text "never shown"; snap lost; }
shot_crash() { app_start bash -c 'echo went wrong; exit 3'; snap crash; }
`);
	writeFileSync(join(p.dir, 'app.sh'), APP);
	const home = mkdtempSync(join(tmpdir(), 'desktop-home-'));
	writeFileSync(join(home, 'desktop-test-secret'), 'x');
	const env = { HOME: home, REAL_HOME: home, OUTSIDE: p.dir };

	const good = run(p, ['click', '--variants', 'dark-wide,light-small'], { ...env, SHOTS_AWAIT_TRIES: '20' });
	assert.equal(good.code, 0, good.out);
	assert.deepEqual(readdirSync(join(p.out, 'click')).sort(), ['typed.dark-wide.png', 'typed.light-small.png']);
	const png = readFileSync(join(p.out, 'click/typed.dark-wide.png'));
	assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1400, 800], 'twice the size, to read small text');
	assert.ok(!existsSync(join(p.dir, 'written')), 'the project is read-only');
	assert.ok(!existsSync(`/tmp/desktop-sandbox-${process.pid}`));

	const wheel = run(p, ['wheel', '--variants', 'dark-wide'], env);
	const steps = [...wheel.out.matchAll(/axis_\w+\(0, (-?)\d+\)/g)].map((step) => (step[1] ? 'up' : 'down'));
	assert.deepEqual(steps, ['down', 'down', 'up', 'up', 'up'], `many apps ignore a wheel without its steps:\n${wheel.out}`);

	const lost = run(p, ['lost', '--variants', 'dark-wide'], env);
	assert.equal(lost.code, 1, lost.out);
	assert.match(lost.out, /FAIL waiting for: never shown/);
	assert.match(lost.out, /Press here/, 'says what is on screen');
	assert.doesNotMatch(lost.out, /home visible|can write/);
	assert.ok(!existsSync(join(p.out, 'lost/lost.dark-wide.png')), 'no picture of a state that was not reached');

	const crash = run(p, ['crash', '--variants', 'dark-wide'], env);
	assert.equal(crash.code, 1);
	assert.match(crash.out, /went wrong/, 'shows what the app printed');
	rmSync(home, { recursive: true, force: true });
	done(p);
});
