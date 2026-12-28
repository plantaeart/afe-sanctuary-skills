#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http'; // guard-ok: asks the test server on 127.0.0.1
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, loadBoard, serve } from './board.ts';

const BOARD = JSON.stringify({
	title: 'Demo',
	round: 1,
	questions: [
		{ id: 'focus', text: 'How does focus work?', type: 'one', options: ['Grow', 'Overlay'] }
	]
});
const VARIANT = `<title>A · Panels</title>
<div data-board-id="now" data-board-label="Now panel">Now</div>
<div data-board-label="Plan &amp; steps" data-board-id="plan">Plan</div>
<script>document.title = '</scr' + 'ipt>';</script>`;

function work(files: Record<string, string> = {}): string {
	const dir = mkdtempSync(join(tmpdir(), 'board-test-'));
	mkdirSync(join(dir, 'variants'));
	for (const [name, text] of Object.entries({
		'board.json': BOARD,
		'variants/a-panels.html': VARIANT,
		...files
	}))
		writeFileSync(join(dir, name), text);
	return dir;
}

/** The data block of a built page, as the page itself parses it. */
function data(page: string) {
	return JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(page)![1]);
}

test('a board lists each variant with its title and its tickable elements in order', () => {
	const { board, problems } = loadBoard(work());
	assert.deepEqual(problems, []);
	assert.deepEqual(
		board.variants.map((v) => [v.id, v.title, v.elements]),
		[
			[
				'a-panels',
				'A · Panels',
				[
					{ id: 'now', label: 'Now panel' },
					{ id: 'plan', label: 'Plan & steps' }
				]
			]
		]
	);
});

test('a variant HTML holding </script> cannot break out of the page data', () => {
	const page = build(work());
	assert.equal(data(page).variants[0].html, VARIANT);
});

test('the theme CSS is carried into the page for the board and every variant', () => {
	const page = build(work(), ':root { --accent: #d9391f; }');
	assert.equal(data(page).theme, ':root { --accent: #d9391f; }');
});

test('problems are all reported: bad board.json fields, unusable variants, external resources', () => {
	const { problems } = loadBoard(
		work({
			'board.json': JSON.stringify({
				title: '',
				round: 0,
				questions: [
					{ id: 'q', text: 't', type: 'one' },
					{ id: 'q', text: 't', type: 'nope' }
				]
			}),
			'variants/b-none.html': '<p>nothing to tick</p>',
			'variants/c-twice.html': '<i data-board-id="x"></i><i data-board-id="x"></i>',
			'variants/d-bad id.html': '<i data-board-id="x"></i>',
			'variants/e-remote.html': '<i data-board-id="x"></i><img src="https://x.test/a.png">'
		})
	);
	for (const part of [
		'title',
		'round',
		'question "q": options',
		'question "q": duplicate id',
		'question "q": type',
		'b-none.html: no data-board-id',
		'c-twice.html: duplicate data-board-id "x"',
		'd-bad id.html: file name',
		'e-remote.html: external resource'
	])
		assert.ok(
			problems.some((p) => p.includes(part)),
			`missing problem: ${part}\n${problems.join('\n')}`
		);
	assert.throws(() => build(work({ 'board.json': '{' })), /board\.json/);
});

test('a recommended answer must be one the question offers', () => {
	const ask = (recommended: unknown, type = 'one') =>
		loadBoard(
			work({
				'board.json': JSON.stringify({
					title: 'Demo',
					round: 1,
					questions: [{ id: 'q', text: 't', type, options: ['A', 'B'], recommended }]
				})
			})
		).problems;
	assert.deepEqual(ask('B'), []);
	assert.deepEqual(ask(['A', 'B'], 'many'), []);
	assert.equal(ask('C').length, 1);
	assert.equal(ask(['A']).length, 1);
});

test('only the served page can send answers, which are kept in the round folder', async () => {
	const dir = work();
	const got: string[] = [];
	const { server, port, url } = await serve(dir, '', 0, (text) => got.push(text));
	try {
		const { token } = data(await (await fetch(url)).text()); // guard-ok: asks the test server on 127.0.0.1
		assert.equal(data(build(dir)).token, '', 'a built file sends nothing');
		const answers = `${url}answers`;
		const body = 'Keep';
		const guessed = { method: 'POST', headers: { 'x-board-token': 'guess' }, body };
		assert.equal((await fetch(answers, guessed)).status, 403); // guard-ok: asks the test server on 127.0.0.1
		assert.deepEqual(got, []);
		const known = { method: 'POST', headers: { 'x-board-token': token }, body };
		assert.equal((await fetch(answers, known)).status, 204); // guard-ok: asks the test server on 127.0.0.1
		assert.deepEqual(got, ['Keep']);
		assert.equal(readFileSync(join(dir, 'answers.md'), 'utf8'), 'Keep\n');
		// Another name pointed at the loopback address reads nothing.
		const { promise, resolve } = Promise.withResolvers<number | undefined>();
		request({ host: '127.0.0.1', port, headers: { host: 'rebound.test' } }, (res) => {
			res.resume();
			resolve(res.statusCode);
		}).end();
		assert.equal(await promise, 403);
	} finally {
		server.close();
	}
});

test('serve answers on the loopback address, shows an edit on reload and moves off a busy port', async () => {
	const dir = work();
	const first = await serve(dir, '', 0);
	const second = await serve(dir, '', first.port);
	try {
		assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
		assert.notEqual(second.port, first.port);
		writeFileSync(join(dir, 'variants/a-panels.html'), '<i data-board-id="later"></i>');
		const res = await fetch(first.url); // guard-ok: asks the test server on 127.0.0.1
		assert.equal(res.status, 200);
		assert.deepEqual(data(await res.text()).variants[0].elements, [
			{ id: 'later', label: 'later' }
		]);
		assert.equal((await fetch(`${first.url}board.json`)).status, 404); // guard-ok: asks the test server on 127.0.0.1
	} finally {
		first.server.close();
		second.server.close();
	}
});
