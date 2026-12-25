#!/usr/bin/env node
// Retro sound effect (sfxr, through the jsfxr package) to a WAV file, or OGG when the name ends in .ogg.
// Usage: node sfx.mjs <preset> <out.wav|out.ogg> [--seed N]
// Presets: pickupCoin laserShoot explosion powerUp hitHurt jump blipSelect synth tone click random.
// The same preset and seed give the same bytes (jsfxr draws from Math.random, which is seeded here).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PRESETS = ['pickupCoin', 'laserShoot', 'explosion', 'powerUp', 'hitHurt', 'jump', 'blipSelect', 'synth', 'tone', 'click', 'random'];
// jsfxr comes from the file JSFXR_MJS names, the current folder's node_modules (`npm install jsfxr`), or
// `.cache/jsfxr` of the folder that holds `.agents/`.
const here = dirname(fileURLToPath(import.meta.url));
const lib = process.env.JSFXR_MJS ?? [resolve('node_modules/jsfxr/sfxr.mjs'), resolve(here, '../../../../.cache/jsfxr/node_modules/jsfxr/sfxr.mjs')].find(existsSync) ?? resolve('node_modules/jsfxr/sfxr.mjs');

function die(message) {
	console.error(`sfx: ${message}`);
	process.exit(1);
}

const args = process.argv.slice(2);
const seedAt = args.indexOf('--seed');
const seed = seedAt < 0 ? 1 : Number(args.splice(seedAt, 2)[1]);
const [preset, out] = args;
if (!PRESETS.includes(preset) || !out || !Number.isInteger(seed)) {
	die(`usage: sfx.mjs <${PRESETS.join('|')}> <out.wav|out.ogg> [--seed N]`);
}
if (!existsSync(lib)) die('jsfxr is not installed: run `npm install jsfxr` in the current folder, or set JSFXR_MJS to its sfxr.mjs'); // guard-ok: an error message, runs nothing

// mulberry32: a small seeded generator, so a seed is a sound.
let state = seed >>> 0;
Math.random = () => {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const { sfxr } = await import(pathToFileURL(lib));
const params = sfxr.generate(preset, { sound_vol: 0.25, sample_rate: 44100, sample_size: 16 });
const wav = Buffer.from(sfxr.toWave(params).wav);

mkdirSync(dirname(resolve(out)), { recursive: true });
if (out.endsWith('.wav')) {
	writeFileSync(out, wav);
} else if (out.endsWith('.ogg')) {
	const tmp = `${out}.tmp.wav`;
	writeFileSync(tmp, wav);
	const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-c:a', 'libvorbis', out], { encoding: 'utf8' });
	rmSync(tmp, { force: true });
	if (run.status !== 0) die(`ffmpeg failed: ${run.stderr || run.error}`);
} else {
	die('the output name must end in .wav or .ogg');
}
console.log(`${out}: ${preset}, seed ${seed}, ${wav.length} bytes`);
