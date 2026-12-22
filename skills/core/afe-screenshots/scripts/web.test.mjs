#!/usr/bin/env node
// Tests of web.ts on a throwaway project with a stub Playwright: no browser, no network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = join(dirname(fileURLToPath(import.meta.url)), 'web.ts');

// The stub logs every call to $STUB_LOG, writes a tiny file per screenshot, and can make a scene fail.
const STUB = `
import { appendFileSync, writeFileSync } from 'node:fs';
const log = (...a) => appendFileSync(process.env.STUB_LOG, a.join(' ') + '\\n');
const page = () => ({
	goto: async (u) => log('goto', u),
	on: () => {},
	waitForTimeout: async () => {},
	screenshot: async ({ path }) => { writeFileSync(path, 'png'); log('shot', path); },
	locator: () => ({ innerText: async () => 'visible page text' })
});
export const chromium = { launch: async (o) => (log('launch', JSON.stringify(o ?? null)), {
	newContext: async (o) => { log('context', o.viewport.width + 'x' + o.viewport.height, o.colorScheme); return { newPage: async () => page(), close: async () => {} }; },
	close: async () => log('browser closed')
}) };
`;
const CONFIG = `
import { appendFileSync } from 'node:fs';
export default {
	out: process.env.STUB_OUT,
	settleMs: 0,
	start: async () => { appendFileSync(process.env.STUB_LOG, 'start\\n'); return { url: 'http://app.test/', stop: () => appendFileSync(process.env.STUB_LOG, 'stop\\n') }; },
	ready: async () => appendFileSync(process.env.STUB_LOG, 'ready\\n')
};
`;
const scene = (name, body = "await snap('one');") =>
	`export default { name: '${name}', about: 'about ${name}', run: async (page, snap) => { ${body} } };`;

function project(scenes = { 'a.ts': scene('alpha'), 'b.ts': scene('beta', "await snap('x'); await snap('y');") }) {
	const dir = mkdtempSync(join(tmpdir(), 'shots-test-'));
	const put = (path, text) => {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	};
	put('package.json', '{}');
	put('node_modules/@playwright/test/package.json', '{"name":"@playwright/test","type":"module","main":"index.js"}');
	put('node_modules/@playwright/test/index.js', STUB);
	put('.agents/screenshots/config.ts', CONFIG);
	for (const [file, text] of Object.entries(scenes)) put(`.agents/screenshots/scenes/${file}`, text);
	return { dir, log: join(dir, 'log.txt'), out: join(tmpdir(), `shots-out-${Date.now()}-${Math.random().toString(36).slice(2)}`) };
}
function run(p, ...flags) {
	const r = spawnSync('node', [runner, ...flags], {
		cwd: p.dir,
		encoding: 'utf8',
		env: { ...process.env, STUB_LOG: p.log, STUB_OUT: p.out }
	});
	return { code: r.status, out: r.stdout + r.stderr, log: existsSync(p.log) ? readFileSync(p.log, 'utf8') : '' };
}
const done = (p) => {
	rmSync(p.dir, { recursive: true, force: true });
	rmSync(p.out, { recursive: true, force: true });
};

test('--list prints each scene and starts nothing', () => {
	const p = project();
	const r = run(p, '--list');
	assert.equal(r.code, 0, r.out);
	assert.match(r.out, /alpha\s+about alpha/);
	assert.match(r.out, /beta\s+about beta/);
	assert.equal(r.log, '');
	done(p);
});

test('every scene runs in six variants, one picture per snap, and the app is started once and stopped', () => {
	const p = project();
	const r = run(p);
	assert.equal(r.code, 0, r.out);
	const shots = r.log.split('\n').filter((l) => l.startsWith('shot '));
	assert.equal(shots.length, 6 * 1 + 6 * 2);
	assert.equal(r.log.split('\n').filter((l) => l === 'start').length, 1);
	assert.equal(r.log.split('\n').filter((l) => l === 'stop').length, 1);
	for (const f of ['alpha/one.dark-desktop.png', 'alpha/one.light-mobile.png', 'beta/y.light-tablet.png'])
		assert.ok(existsSync(join(p.out, f)), f);
	assert.match(readFileSync(join(p.out, 'index.md'), 'utf8'), /alpha\/one\.dark-desktop\.png/);
	assert.match(r.log, /context 1500x900 dark/);
	assert.match(r.log, /context 390x844 light/);
	assert.match(r.log, /goto http:\/\/app\.test\//);
	assert.match(r.log, /ready/);
	done(p);
});

test('scene names and --variants narrow the run; an unknown scene is an error before the app starts', () => {
	const p = project();
	const r = run(p, 'beta', '--variants', 'light-mobile');
	assert.equal(r.code, 0, r.out);
	assert.equal(r.log.split('\n').filter((l) => l.startsWith('shot ')).length, 2);
	assert.ok(existsSync(join(p.out, 'beta/x.light-mobile.png')));
	assert.ok(!existsSync(join(p.out, 'alpha')));
	const bad = run(p, 'nope');
	assert.notEqual(bad.code, 0);
	assert.match(bad.out, /unknown scene: nope/);
	done(p);
});

test('a failing scene reports the page text, fails the run, and the others still run', () => {
	const p = project({ 'a.ts': scene('broken', "throw new Error('button not found');"), 'b.ts': scene('fine') });
	const r = run(p, '--variants', 'dark-desktop');
	assert.equal(r.code, 1);
	assert.match(r.out, /FAIL broken dark-desktop: button not found/);
	assert.match(r.out, /page: visible page text/);
	assert.ok(existsSync(join(p.out, 'fine/one.dark-desktop.png')));
	assert.match(r.log, /browser closed/);
	assert.match(r.log, /stop/);
	done(p);
});

test('a helper file without a default scene is not run', () => {
	const p = project({ 'a.ts': scene('alpha'), 'nav.ts': 'export const go = () => 1;' });
	assert.deepEqual(run(p, '--list').out.split('\n').filter((l) => l.includes('about ')), ['alpha                  about alpha']);
	done(p);
});

test('--readme writes one flat dark desktop picture per shot and keeps what is already there', () => {
	const p = project();
	mkdirSync(p.out, { recursive: true });
	writeFileSync(join(p.out, 'keep.txt'), 'x');
	const r = run(p, '--readme');
	assert.equal(r.code, 0, r.out);
	assert.ok(existsSync(join(p.out, 'one.png')));
	assert.ok(existsSync(join(p.out, 'y.png')));
	assert.ok(existsSync(join(p.out, 'keep.txt')));
	assert.equal(r.log.split('\n').filter((l) => l.startsWith('context ')).length, 2);
	done(p);
});

test('the project can set how the browser starts (software WebGL, another Chromium)', () => {
	const p = project();
	writeFileSync(join(p.dir, '.agents/screenshots/config.ts'), CONFIG.replace('settleMs: 0,', "settleMs: 0, launch: { args: ['--use-angle=swiftshader'] },"));
	assert.match(run(p, '--readme').log, /launch \{"args":\["--use-angle=swiftshader"\]\}/);
	done(p);
});

test('a missing Playwright says so', () => {
	const p = project();
	rmSync(join(p.dir, 'node_modules'), { recursive: true });
	const r = run(p);
	assert.notEqual(r.code, 0);
	assert.match(r.out, /Playwright is not installed/);
	done(p);
});
