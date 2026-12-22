#!/usr/bin/env node
// node --test model.test.mjs: skipped where three.js and @gltf-transform are not installed (see model.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, 'model.mjs');
const { render, modules } = await import(cli);
const skip = !modules && 'three.js is not installed';

const spec = () => ({
	materials: { wood: { color: '#8b5a2b' }, gold: { color: '#d4af37', metalness: 1, emissive: '#221100' } },
	parts: [
		{ name: 'Crate', children: [
			{ name: 'Body', shape: 'box', material: 'wood', position: [0, 0.5, 0] },
			{ name: 'Knob', shape: 'sphere', radius: 0.15, segments: 8, material: 'gold', position: [0, 1.1, 0] },
		] },
		{ name: 'Ring', shape: 'torus', rotation: [90, 0, 0] },
	],
	clips: {
		spin: { loop: true, tracks: [{ part: 'Crate', property: 'rotation', times: [0, 1], values: [[0, 0, 0], [0, 360, 0]] }] },
		pop: { tracks: [{ part: 'Knob', property: 'scale', times: [0, 0.2], values: [[1, 1, 1], [2, 2, 2]] }] },
	},
});

const json = ({ bytes }) => {
	const b = Buffer.from(bytes);
	return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
};
const rejects = (s, re) => assert.rejects(render(s), re);

test('the same spec gives the same bytes', { skip }, async () => {
	const a = await render(spec());
	const b = await render(spec());
	assert.ok(Buffer.from(a.bytes).equals(Buffer.from(b.bytes)));
});

test('names, a loop clip and a one-shot clip are exported', { skip }, async () => {
	const gltf = json(await render(spec()));
	assert.deepEqual(gltf.nodes.map((n) => n.name).sort(), ['Body', 'Crate', 'Knob', 'Ring']);
	assert.deepEqual(gltf.animations.map((a) => a.name).sort(), ['pop', 'spin-loop']);
	assert.deepEqual(gltf.materials.map((m) => m.name).sort(), ['default', 'gold', 'wood']);
});

test('a model over its budget is refused', { skip }, async () => {
	const s = spec();
	s.budget = { maxTriangles: 50 };
	await rejects(s, /budget: \d+ triangles is over maxTriangles 50/);
	s.budget = { maxBytes: 100 };
	await rejects(s, /budget: \d+ bytes is over maxBytes 100/);
});

test('a bad spec names the field', { skip }, async () => {
	const bad = (change, re) => {
		const s = spec();
		change(s);
		return rejects(s, re);
	};
	await bad((s) => (s.parts[0].children[0].shape = 'cube'), /parts\[0\]\.children\[0\]\.shape: 'cube' is not one of box/);
	await bad((s) => (s.parts[1].name = 'Body'), /parts\[1\]\.name: 'Body' is used twice/);
	await bad((s) => (s.parts[1].material = 'lava'), /parts\[1\]\.material: 'lava' is not in materials/);
	await bad((s) => (s.parts[1].colour = 'red'), /parts\[1\]: unknown field 'colour'/);
	await bad((s) => (s.materials.wood.color = 'brown'), /materials\.wood\.color: "brown" is not #rrggbb/);
	await bad((s) => (s.clips.spin.tracks[0].part = 'Nope'), /clips\.spin\.tracks\[0\]\.part: 'Nope' is not a part name/);
	await bad((s) => (s.clips.spin.tracks[0].times = [1, 0]), /times\[1\]: times start at 0 or more and increase/);
	await bad((s) => (s.clips.pop.tracks[0].values = [[1, 1, 1]]), /clips\.pop\.tracks\[0\]\.values: needs one \[x, y, z\] per time \(2\)/);
	await bad((s) => ((s.parts = [{ name: 'Empty' }]), delete s.clips), /the model has no mesh/);
	await bad((s) => (s.parts[0].position = [0, 0]), /parts\[0\]\.position: needs 3 numbers/);
});

test('--check passes on the file written and fails on an altered or missing one', { skip }, () => {
	const dir = mkdtempSync(join(tmpdir(), 'model-'));
	const specFile = join(dir, 'm.model.json');
	const glb = join(dir, 'm.glb');
	writeFileSync(specFile, JSON.stringify(spec()));
	const run = (...args) => spawnSync('node', [cli, specFile, glb, ...args], { encoding: 'utf8' });
	assert.equal(run('--check').status, 1);
	assert.match(run('--check').stderr, /is missing/);
	assert.equal(run().status, 0);
	assert.equal(run('--check').status, 0);
	const bytes = readFileSync(glb);
	bytes[bytes.length - 1] ^= 1;
	writeFileSync(glb, bytes);
	const altered = run('--check');
	assert.equal(altered.status, 1);
	assert.match(altered.stderr, /is not what .* renders to/);
});
