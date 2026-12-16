#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, loadItems, validateSvg } from './logo.ts';

const OK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#d9391f"/></svg>';

function work(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), 'logo-test-'));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(join(dir, name, '..'), { recursive: true });
		writeFileSync(join(dir, name), text);
	}
	return dir;
}

test('a plain SVG with the SVG namespace and a viewBox is accepted', () => {
	assert.deepEqual(validateSvg(OK, 'a.svg'), []);
	assert.deepEqual(validateSvg(`<?xml version="1.0"?>\n${OK}`, 'a.svg'), []);
});

test('an SVG that can run code or load anything external is rejected', () => {
	const bad: Record<string, string> = {
		script: OK.replace('<circle', '<script>alert(1)</script><circle'),
		handler: OK.replace('<circle', '<circle onload="x()"'),
		foreignObject: OK.replace('<circle', '<foreignObject/><circle'),
		externalHref: OK.replace('<circle', '<use href="https://x.test/a.svg#b"/><circle'),
		dataHref: OK.replace('<circle', '<use xlink:href="data:image/svg+xml,x"/><circle'),
		externalUrl: OK.replace('fill="#d9391f"', 'fill="url(https://x.test/p)"'),
		image: OK.replace('<circle', '<image width="1" height="1"/><circle'),
		link: OK.replace('<circle', '<a><circle/></a><circle'),
		doctype: `<!DOCTYPE svg [<!ENTITY x "y">]>${OK}`,
		importCss: OK.replace('<circle', '<style>@import "x.css";</style><circle'),
	};
	for (const [name, svg] of Object.entries(bad)) assert.notDeepEqual(validateSvg(svg, `${name}.svg`), [], name);
});

test('a #fragment reference stays allowed', () => {
	const svg = OK.replace('<circle', '<defs><linearGradient id="g"/></defs><use href="#g"/><circle').replace('#d9391f', 'url(#g)');
	assert.deepEqual(validateSvg(svg, 'a.svg'), []);
});

test('an SVG without a viewBox or an <svg> root is rejected', () => {
	assert.notDeepEqual(validateSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'a.svg'), []);
	assert.notDeepEqual(validateSvg('<html></html>', 'a.svg'), []);
});

test('files in the root are logos and a folder name is the kind', () => {
	const dir = work({ 'one.svg': OK, 'icon/two.svg': OK, 'cover/three.svg': OK });
	const { items, problems } = loadItems(dir);
	assert.deepEqual(problems, []);
	assert.deepEqual(items.map((i) => i.id).sort(), ['cover/three', 'icon/two', 'logo/one']);
});

test('an empty folder and a bad file name are reported, not skipped', () => {
	assert.notDeepEqual(loadItems(work({ 'notes.txt': 'x' })).problems, []);
	assert.notDeepEqual(loadItems(work({ '-bad name.svg': OK })).problems, []);
});

test('build writes a standalone page: ids only in the data, SVG never inline, hostile text escaped', () => {
	const dir = work({ 'one.svg': OK });
	const out = mkdtempSync(join(tmpdir(), 'logo-out-'));
	const { page, count } = build(dir, out, '</title><script>alert(1)</script>');
	const html = readFileSync(page, 'utf8');
	assert.equal(count, 1);
	assert.ok(html.includes('"id":"logo/one"'));
	assert.ok(html.includes('data:image/svg+xml;base64,'));
	assert.ok(!html.includes('<circle'));
	assert.ok(!html.includes('<script>alert(1)</script>'));
	assert.ok(!html.includes('</title><script>'));
	assert.ok(!html.includes('{{'));
});

test('build refuses the whole set when one SVG is unsafe', () => {
	const dir = work({ 'good.svg': OK, 'bad.svg': OK.replace('<circle', '<script/><circle') });
	assert.throws(() => build(dir, mkdtempSync(join(tmpdir(), 'logo-out-')), 't'), /script element/);
});
