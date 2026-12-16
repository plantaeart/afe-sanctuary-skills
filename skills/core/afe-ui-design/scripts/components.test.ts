#!/usr/bin/env node
// Tests of the component finder on a throwaway project (node --test).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { listComponents, main } from './components.ts';

const root = mkdtempSync(join(tmpdir(), 'afe-ui-'));
after(() => rmSync(root, { recursive: true, force: true }));
function put(file: string, text: string): void {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), text);
}

put(
	'src/components/base/Button.svelte',
	'<script module>\n\t/** Shared helpers of buttons. */\n\texport const x = 1;\n</script>\n<script lang="ts">\n\t/**\n\t * A button with a label and a click handler. It never submits a form.\n\t */\n\tlet { label } = $props();\n</script>\n<button>{label}</button>\n'
);
put('src/components/base/Input.svelte', '<script>\n\tlet { value } = $props();\n</script>\n<input {value} />\n');
put(
	'src/components/complex/Card.vue',
	'<script setup lang="ts">\n/** A card that groups a title and a body. Use it in lists. */\nconst a = 1;\n</script>\n<template><div /></template>\n'
);
put('src/components/complex/List.tsx', '/** A list of rows that scrolls on its own. */\nexport function List() {\n  return null;\n}\n');
put('src/components/base/Button.spec.svelte', '<script>/** a fixture */</script>\n');
put('src/components/base/Button.svelte.spec.ts', '// a test\n');
put('src/other/Elsewhere.svelte', '<script>/** Not in the components folder. */</script>\n');

describe('listComponents', () => {
	it('describes each component by the first sentence of its first doc comment', () => {
		const rows = listComponents(join(root, 'src/components'), ['.svelte', '.vue', '.tsx'], []);
		assert.deepEqual(
			rows.map((r) => [r.file, r.text]),
			[
				['base/Button.svelte', 'A button with a label and a click handler.'],
				['base/Input.svelte', ''],
				['complex/Card.vue', 'A card that groups a title and a body.'],
				['complex/List.tsx', 'A list of rows that scrolls on its own.']
			]
		);
	});

	it('keeps only components whose path or description holds every word, in any case', () => {
		const dir = join(root, 'src/components');
		const exts = ['.svelte', '.vue', '.tsx'];
		assert.deepEqual(listComponents(dir, exts, ['card']).map((r) => r.file), ['complex/Card.vue']);
		assert.deepEqual(listComponents(dir, exts, ['list', 'scrolls']).map((r) => r.file), ['complex/List.tsx']);
		assert.deepEqual(listComponents(dir, exts, ['list', 'button']), []);
	});

	it('reads only the extensions asked for', () => {
		const rows = listComponents(join(root, 'src/components'), ['.vue'], []);
		assert.deepEqual(rows.map((r) => r.file), ['complex/Card.vue']);
	});
});

describe('command line', () => {
	const run = (args: string[]) => {
		const lines: string[] = [];
		const log = console.log;
		console.log = (s = '') => void lines.push(String(s));
		try {
			return { code: main(args, root), out: lines.join('\n') };
		} finally {
			console.log = log;
		}
	};

	it('finds the components folder by itself and groups the rows by folder', () => {
		const { code, out } = run([]);
		assert.equal(code, 0);
		assert.match(out, /src\/components\/base\/\n\s+Button\.svelte\s+A button with a label/);
		assert.match(out, /Input\.svelte\s+\(no description: read the file\)/);
	});

	it('says so when nothing matches, and when --dir is not a folder', () => {
		assert.match(run(['nothing-like-this']).out, /No component matches/);
		const bad = run(['--dir', 'nope']);
		assert.equal(bad.code, 2);
	});
});
