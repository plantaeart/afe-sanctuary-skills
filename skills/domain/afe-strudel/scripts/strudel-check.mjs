#!/usr/bin/env node
// Check Strudel code without a browser: does it evaluate, and does it make notes? Usage: node strudel-check.mjs <file>
// Prints {"ok":true,"events":N} or {"ok":false,"error":...}; exit 1 when not ok.
// Needs @strudel/core, @strudel/mini, @strudel/tonal and @strudel/transpiler installed in the current folder
// (`npm install @strudel/core @strudel/mini @strudel/tonal @strudel/transpiler`). The code is evaluated: only check your own.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CYCLES = 4;
const file = process.argv[2];
if (!file) {
	console.error('usage: strudel-check.mjs <file>');
	process.exit(2);
}

// Resolve from the current folder, not from this script's folder.
const need = createRequire(join(process.cwd(), 'noop.js'));
const load = (name) => import(pathToFileURL(need.resolve(name)).href);
let core, transpiler;
try {
	core = await load('@strudel/core');
	transpiler = (await load('@strudel/transpiler')).transpiler;
	await core.evalScope(core, load('@strudel/mini'), load('@strudel/tonal'));
} catch (e) {
	console.log(JSON.stringify({ ok: false, events: 0, error: `Strudel packages not usable here: ${e instanceof Error ? e.message : e}` }));
	process.exit(1);
}

let result;
try {
	const { pattern } = await core.evaluate(readFileSync(file, 'utf8'), transpiler);
	const events = pattern.queryArc(0, CYCLES).length;
	result = events ? { ok: true, events } : { ok: false, events, error: `no events in the first ${CYCLES} cycles` };
} catch (e) {
	result = { ok: false, events: 0, error: e instanceof Error ? e.message : String(e) };
}
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
