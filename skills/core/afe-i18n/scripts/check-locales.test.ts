#!/usr/bin/env node
// Tests of the locale checker on throwaway catalogues (node --test).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { args, check, flatten, main } from './check-locales.ts';

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
function catalogues(files: Record<string, unknown | string>): string {
	const dir = mkdtempSync(join(tmpdir(), 'afe-i18n-'));
	dirs.push(dir);
	for (const [name, content] of Object.entries(files))
		writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
	return dir;
}

const EN = {
	app: { title: 'Notes', save: 'Save' },
	files: 'You have {count, plural, one {# file} other {# files}}',
	hello: 'Hello {name}, welcome back',
	'dotted.key': 'flat dotted key'
};

describe('flatten', () => {
	it('joins nested keys with dots and keeps flat dotted keys', () => {
		assert.deepEqual(flatten({ a: { b: 'x', c: { d: 'y' } }, 'e.f': 'z' }), { 'a.b': 'x', 'a.c.d': 'y', 'e.f': 'z' });
	});
});

describe('arguments', () => {
	it('reads simple, plural and select arguments, and the ones nested in an option', () => {
		const got = (m: string) => args(m);
		assert.deepEqual(got('Hello {name}'), ['name']);
		assert.deepEqual(got('{count, plural, one {# file} other {# files}}'), ['count']);
		assert.deepEqual(got('{n, plural, one {{who} has one} other {{who} has # more}}'), ['n', 'who']);
		assert.deepEqual(got('{g, select, male {He} female {She} other {They}} said {what}'), ['g', 'what']);
		assert.deepEqual(got('{when, date, short}'), ['when']);
	});

	it('does not take plain option text or an escaped brace for an argument', () => {
		assert.deepEqual(args('{c, plural, one {file} other {files}}'), ['c']);
		assert.deepEqual(args("Use '{curly}' braces"), []);
		assert.deepEqual(args('No arguments here.'), []);
	});
});

describe('check', () => {
	it('is clean when every locale has the source keys and the same arguments', () => {
		const dir = catalogues({
			'en.json': EN,
			'fr.json': { app: { title: 'Notes', save: 'Enregistrer' }, files: '{count, plural, one {# fichier} other {# fichiers}}', hello: 'Bonjour {name}', 'dotted.key': 'clé' }
		});
		assert.deepEqual(check(dir, 'en'), []);
	});

	it('names a missing key, an extra key and an empty value, per locale', () => {
		const dir = catalogues({
			'en.json': EN,
			'fr.json': { app: { title: 'Notes', save: '' }, files: '{count, plural, one {# fichier} other {# fichiers}}', hello: 'Bonjour {name}', extra: 'x' }
		});
		const found = check(dir, 'en').map((p) => `${p.locale} ${p.rule} ${p.key}`);
		assert.deepEqual(found.sort(), ['fr empty app.save', 'fr extra extra', 'fr missing dotted.key'].sort());
	});

	it('names an argument that differs from the source', () => {
		const dir = catalogues({
			'en.json': EN,
			'fr.json': { app: { title: 'N', save: 'E' }, files: '{nombre, plural, one {# f} other {# f}}', hello: 'Bonjour', 'dotted.key': 'c' }
		});
		const found = check(dir, 'en').filter((p) => p.rule === 'arguments');
		assert.deepEqual(found.map((p) => p.key).sort(), ['files', 'hello']);
		assert.match(found[0]!.message, /source has .* this has/);
	});

	it('refuses a folder with no source file, and a catalogue that is not JSON', () => {
		assert.throws(() => check(catalogues({ 'fr.json': {} }), 'en'), /no en\.json/);
		assert.throws(() => check(catalogues({ 'en.json': '{ nope' }), 'en'), /en\.json/);
	});
});

describe('command line', () => {
	const run = (argv: string[]) => {
		const lines: string[] = [];
		const log = console.log;
		const err = console.error;
		console.log = console.error = (s = '') => void lines.push(String(s));
		try {
			return { code: main(argv), out: lines.join('\n') };
		} finally {
			console.log = log;
			console.error = err;
		}
	};

	it('exits 0 when clean, 1 with a line per problem, 2 on a usage error', () => {
		const ok = catalogues({ 'en.json': { a: 'x' }, 'de.json': { a: 'y' } });
		assert.equal(run([ok]).code, 0);
		const bad = catalogues({ 'en.json': { a: 'x', b: 'y' }, 'de.json': { a: 'y' } });
		const r = run([bad]);
		assert.equal(r.code, 1);
		assert.match(r.out, /de\.json {2}missing {2}b/);
		assert.equal(run([]).code, 2);
		assert.equal(run([bad, '--source', 'zz']).code, 2);
	});

	it('--source picks another source language', () => {
		const dir = catalogues({ 'fr.json': { a: 'x', b: 'y' }, 'en.json': { a: 'y' } });
		assert.equal(run([dir, '--source', 'fr']).code, 1);
	});
});
