#!/usr/bin/env node
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatRecord, hashBytes, hashText, parseRecord, type ArtRecord } from './record.ts';

test('the hash never changes between versions: every recorded asset would look edited', () => {
	assert.equal(hashText(''), '488bdcb81aee8d83');
	assert.equal(hashText('{"preset": "pickupCoin", "seed": 1}\n'), 'eab389c5152b5799');
});

test('a changed, added or moved byte changes the hash, git line endings do not', () => {
	const seen = new Set([[0], [1], [0, 0], [0, 1], [1, 0], [128], [255]].map((b) => hashBytes(new Uint8Array(b))));
	assert.equal(seen.size, 7);
	assert.equal(hashText('a\r\nb\n'), hashText('a\nb\n'));
	assert.notEqual(hashText('a\nb'), hashText('ab'));
});

test('the record is written in a stable order and read back', () => {
	const made = (x: string): ArtRecord[string] => ({ kind: 'sprite', spec: x, outputs: { b: '2', a: '1' } });
	const text = formatRecord({ 'z.json': made('z'), 'a.json': made('a') });
	assert.equal(text, formatRecord({ 'a.json': { outputs: { a: '1', b: '2' }, spec: 'a', kind: 'sprite' }, 'z.json': made('z') }));
	assert.deepEqual(Object.keys(parseRecord(text)!), ['a.json', 'z.json']);
	assert.ok(text.endsWith('}\n'));
});
