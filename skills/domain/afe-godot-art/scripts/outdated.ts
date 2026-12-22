#!/usr/bin/env node
// The record of how a game's assets were made (assets/source/art.lock, format in record.ts) and the assets
// whose spec changed since. art.sh runs both; the asset tools next to this file do the rendering.
// Usage: node outdated.ts <game> [--dry-run]
//          makes again what an edited spec made, by content and never by date; a file changed by hand is named, not
//          overwritten. Exit 0: nothing is left to do, 1: something was left alone, failed or (--dry-run) is to be made
//          again, 2: usage.
//        node outdated.ts --record <game> <kind> <spec name> <the spec as it was rendered> [output name of a sound]
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
	formatRecord, hashBytes, hashText, parseRecord, RECORD_NAME, SOURCE_DIR, sourceNames, type ArtKind, type ArtRecord, type Made
} from './record.ts';

const here = import.meta.dirname;
const SPRITES = 'assets/sprites';
const SOUND_DIRS = { sfx: 'assets/audio/sfx', music: 'assets/audio/music' };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const hashFile = (path: string) => (path.endsWith('.tres') ? hashText(readFileSync(path, 'utf8')) : hashBytes(readFileSync(path)));
const stemOf = (name: string) => name.replace(/(\.(tileset|model|sfx|music))?\.json$/, '');
const shell = (word: string) => (/^[\w./:@%+=-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

/** The record of a game: empty when there is none yet, null when the file cannot be read as one. */
function readRecord(game: string): ArtRecord | null {
	const path = join(game, SOURCE_DIR, RECORD_NAME);
	if (!existsSync(path)) return {};
	try {
		return parseRecord(readFileSync(path, 'utf8'));
	} catch {
		return null;
	}
}
const unreadable = (game: string) =>
	`${join(game, SOURCE_DIR, RECORD_NAME)} cannot be read and was left as it is: take it back from git, or delete it and run art.sh --outdated on the game`;

/** Reads the file again just before writing it. shortcut: two runs in the same millisecond can lose one entry, add a lock file when that is seen. */
function save(game: string, name: string, made: Made): void {
	const record = readRecord(game);
	if (!record) throw new Error(unreadable(game));
	const path = join(game, SOURCE_DIR, RECORD_NAME);
	writeFileSync(`${path}.${process.pid}`, formatRecord({ ...record, [name]: made }));
	renameSync(`${path}.${process.pid}`, path);
}

/** The files a rendered spec makes; `sounds` are the names a sound was given. */
function outputsOf(kind: ArtKind, name: string, text: string, sounds: string[]): string[] {
	const stem = stemOf(name);
	switch (kind) {
		case 'sprite': return Object.keys(JSON.parse(text).animations).map((a) => `${SPRITES}/${stem}_${a}.png`);
		case 'tileset': return [`assets/tiles/${stem}.png`, `assets/tiles/${stem}.tres`];
		case 'model': return [`assets/models/${stem}.glb`];
		default: return sounds.map((s) => `${SOUND_DIRS[kind]}/${s}`);
	}
}

function recordOne(game: string, kind: ArtKind, name: string, snapshot: string, sound?: string): void {
	const text = readFileSync(snapshot, 'utf8');
	const spec = hashText(text);
	const before = readRecord(game)?.[name];
	const outputs = Object.fromEntries(outputsOf(kind, name, text, sound ? [sound] : []).map((p) => [p, hashFile(join(game, p))]));
	// A sound made as .wav and as .ogg from the same spec keeps both.
	save(game, name, { kind, spec, outputs: { ...(before?.spec === spec ? before.outputs : {}), ...outputs } });
}

/** Runs a tool; throws its own message when it fails. */
function run(program: string, args: string[]): void {
	const done = spawnSync(program, args, { encoding: 'utf8' });
	if (done.error) throw done.error;
	if (done.status === 0) return;
	const lines = done.stderr.trim().split('\n');
	throw new Error(lines.find((l) => /^(sprite|tileset|model|sfx|music): /.test(l)) ?? lines.at(-1));
}

type Sfx = { preset: string; seed: number };
/** The tool of a kind on a spec, writing into the game-like folder `into` (or checking what is there). */
function tool(kind: ArtKind, spec: string, into: string, sounds: string[], check: string[] = []): void {
	const stem = stemOf(basename(spec));
	if (kind === 'sprite') run('python3', [join(here, 'sprite.py'), spec, join(into, SPRITES), ...check]);
	else if (kind === 'tileset') run('python3', [join(here, 'tileset.py'), spec, into, ...check]);
	else if (kind === 'model') run(process.execPath, [join(here, 'model.mjs'), spec, join(into, 'assets/models', `${stem}.glb`)]);
	else {
		for (const s of sounds) {
			const out = join(into, SOUND_DIRS[kind], s);
			if (kind === 'music') run('python3', [join(here, 'music.py'), spec, out]);
			else {
				const { preset, seed } = JSON.parse(readFileSync(spec, 'utf8')) as Sfx;
				run(process.execPath, [join(here, 'sfx.mjs'), String(preset), out, '--seed', String(seed)]);
			}
		}
	}
}

/** `.png` and `.ogg` files can hold the same picture or sound in other bytes (another Pillow, the serial number of an Ogg stream). */
function looksSame(kind: ArtKind, spec: string, stage: string, output: string, target: string): boolean {
	const fresh = join(stage, output);
	if (output.endsWith('.ogg')) {
		const [a, b] = [fresh, target].map((f) => spawnSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-f', 'md5', '-'], { encoding: 'utf8' }));
		return a.status === 0 && b.status === 0 && a.stdout === b.stdout;
	}
	if (!output.endsWith('.png')) return false;
	const rendered = readFileSync(fresh);
	copyFileSync(target, fresh);
	try {
		tool(kind, spec, stage, [], ['--check']);
		return true;
	} catch {
		return false;
	} finally {
		writeFileSync(fresh, rendered);
	}
}

/** The commands that make a spec's files again whatever is there. */
function command(kind: ArtKind, game: string, spec: string, sounds: string[]): string {
	const words = (args: string[]) => ['just', 'art', kind, game, ...args].map(shell).join(' ');
	if (kind === 'music') return sounds.map((s) => words([spec, s])).join(' && ');
	if (kind !== 'sfx') return words([spec]);
	const { preset, seed } = JSON.parse(readFileSync(spec, 'utf8')) as Sfx;
	return sounds.map((s) => words([preset, s, '--seed', String(seed)])).join(' && ');
}

function outdated(game: string, dry: boolean): number {
	const source = join(game, SOURCE_DIR);
	const names = existsSync(source) ? readdirSync(source).filter((n) => n.endsWith('.json')).sort() : [];
	const sheets = existsSync(join(game, SPRITES)) ? readdirSync(join(game, SPRITES)).filter((n) => n.endsWith('.png')).sort() : [];
	const read = readRecord(game);
	const record = read ?? {};
	const count = { made: 0, left: 0, failed: 0, fine: 0, recorded: 0 };
	const say = (what: string, line: string) => console.log(`${what.padEnd(7)} ${line}`);
	const tmp = mkdtempSync(join(tmpdir(), 'art-outdated-'));

	function one(name: string): void {
		const spec = join(source, name);
		const text = readFileSync(spec, 'utf8');
		const entry = record[name];
		// The sheets the page shows as made by this spec, but for those another spec is known to have made.
		const mine = sheets
			.filter((s) => sourceNames('sprites', s).find((n) => names.includes(n)) === name)
			.map((s) => `${SPRITES}/${s}`)
			.filter((p) => !Object.entries(record).some(([n, m]) => n !== name && p in m.outputs));
		const kind = (/\.(tileset|model|sfx|music)\.json$/.exec(name)?.[1] ?? (entry || mine.length || text.includes('"animations"') ? 'sprite' : null)) as ArtKind | null;
		if (!kind) return; // a file of the user's that no tool renders

		const on = (output: string) => existsSync(join(game, output));
		const unchanged = entry?.spec === hashText(text);
		let sounds: string[] = [];
		if (kind === 'sfx' || kind === 'music') {
			const dir = SOUND_DIRS[kind];
			sounds = ['wav', 'ogg'].map((ext) => `${stemOf(name)}.${ext}`).filter((s) => on(`${dir}/${s}`) || (entry && `${dir}/${s}` in entry.outputs));
			if (!sounds.length) sounds = [`${stemOf(name)}.wav`];
		}
		const nameOld = (outputs: string[]) => {
			for (const sheet of mine) if (!outputs.includes(sheet)) say('old', `${sheet}: ${name} has no such animation; it was left there, delete it if the game does not use it`);
		};
		if (unchanged && Object.keys(entry.outputs).every(on) && sounds.every((s) => `${SOUND_DIRS[kind as 'sfx']}/${s}` in entry.outputs)) {
			count.fine++;
			return nameOld(Object.keys(entry.outputs));
		}

		const stage = join(tmp, name);
		tool(kind, spec, stage, sounds);
		const outputs = outputsOf(kind, name, text, sounds);
		const write: string[] = [];
		const retouched: string[] = [];
		const unknown: string[] = [];
		const hashes: Record<string, string> = {};
		for (const output of outputs) {
			const target = join(game, output);
			const made = hashFile(join(stage, output));
			const recorded = entry?.outputs[output];
			hashes[output] = made;
			if (!on(output)) {
				write.push(output);
				continue;
			}
			if (unchanged && recorded) {
				hashes[output] = recorded; // only a missing sister file is made
				continue;
			}
			const now = hashFile(target);
			if (now === made) continue;
			if (now === recorded) write.push(output);
			else if (looksSame(kind, spec, stage, output, target)) hashes[output] = now;
			else (recorded ? retouched : unknown).push(output);
		}
		if (retouched.length || unknown.length) {
			const why = [
				...(retouched.length ? [`${retouched.join(', ')} was changed by hand since it was made`] : []),
				...(unknown.length ? [`${unknown.join(', ')} is not what the spec renders to, and no record tells which of the two was edited`] : [])
			];
			count.left++;
			say('left', `${name}: ${why.join('; ')}. To make it again from the spec and lose what is there: ${command(kind, game, spec, sounds)}`);
			return nameOld(outputs);
		}
		if (!dry) {
			for (const output of write) {
				mkdirSync(dirname(join(game, output)), { recursive: true });
				copyFileSync(join(stage, output), join(game, output));
			}
			if (read) save(game, name, { kind, spec: hashText(text), outputs: hashes });
		}
		if (write.length) {
			count.made++;
			say(dry ? 'to make' : 'made', `${name}: ${write.join(', ')}`);
		} else {
			count.fine++;
			if (!dry && read && !entry) count.recorded++;
		}
		nameOld(outputs);
	}

	try {
		if (!read) say('record', unreadable(game));
		for (const name of names) {
			try {
				one(name);
			} catch (err) {
				count.failed++;
				say('failed', `${name}: ${messageOf(err)}`);
			}
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
	const parts = [
		...(count.made ? [`${count.made} ${dry ? 'to make again' : 'made again'}`] : []),
		...(count.left ? [`${count.left} left alone`] : []),
		...(count.failed ? [`${count.failed} failed`] : []),
		...(count.fine || !(count.made || count.left || count.failed) ? [`${count.fine} up to date${count.recorded ? ` (${count.recorded} recorded for the first time)` : ''}`] : [])
	];
	console.log(`art: ${parts.join(', ')}`);
	return !read || count.left || count.failed || (dry && count.made) ? 1 : 0;
}

const args = process.argv.slice(2);
if (args[0] === '--record') {
	const [, game, kind, name, snapshot, sound] = args;
	try {
		recordOne(game, kind as ArtKind, name, snapshot, sound);
	} catch (err) {
		console.error(`art: ${messageOf(err)}`);
		process.exit(1);
	}
} else {
	const [game, ...options] = args;
	if (!game || !existsSync(join(game, 'project.godot')) || options.some((o) => o !== '--dry-run')) {
		console.error('usage: art.sh --outdated <game> [--dry-run]   (<game>: the folder with project.godot)');
		process.exit(2);
	}
	process.exit(outdated(game, options.length > 0));
}
