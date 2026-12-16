#!/usr/bin/env node
// Lists the UI components of a project with what each does (the first sentence of its first doc comment), grouped by
// folder, so an existing one is found before a new one is built. Plain node with type stripping, no dependency, read-only.
// Usage: node components.ts [--dir <components folder>] [--ext .svelte,.vue,.tsx] [word...]
//   words: keep the components whose path or description holds all of them (any case)
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DIRS = ['src/lib/components', 'src/components', 'app/components', 'components', 'src/ui', 'src'];
const DEFAULT_EXTS = ['.svelte', '.vue', '.tsx', '.jsx'];
/** Tests, stories and fixtures sit beside components but are not components. */
const SKIP = /\.(?:spec|test|stories|fixture)\.[a-z]+$/;

export interface Row {
	/** Path relative to the components folder. */
	file: string;
	text: string;
}

function walk(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? (e.name.startsWith('.') || e.name === 'node_modules' ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]
	);
}

/** The first sentence of the component's first doc comment, flattened; empty when it has none. */
function about(file: string, source: string): string {
	let text = source;
	if (/\.(?:svelte|vue)$/.test(file)) {
		// the instance script describes the component; a `module` script only holds shared helpers
		const scripts = [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
		const own = scripts.filter((m) => !/\bmodule\b/.test(m[1]!));
		text = own.map((m) => m[2]).join('\n') || source;
	}
	const comment = /\/\*\*([\s\S]*?)\*\//.exec(text);
	if (!comment) return '';
	const flat = comment[1]!
		.replace(/^\s*\* ?/gm, '')
		.replace(/\s+/g, ' ')
		.trim();
	return (/^.*?[.!?](?=\s|$)/.exec(flat)?.[0] ?? flat).slice(0, 150);
}

export function listComponents(dir: string, exts: string[], words: string[]): Row[] {
	const lower = words.map((w) => w.toLowerCase());
	return walk(dir)
		.filter((f) => exts.some((e) => f.endsWith(e)) && !SKIP.test(f))
		.sort()
		.map((f) => ({ file: relative(dir, f).split('\\').join('/'), text: about(f, readFileSync(f, 'utf8')) }))
		.filter((r) => lower.every((w) => `${r.file} ${r.text}`.toLowerCase().includes(w)));
}

/** The command line: returns the exit code (0 listed, 2 usage). */
export function main(argv: string[], cwd = process.cwd()): number {
	const args = [...argv];
	const option = (name: string): string | undefined => {
		const at = args.indexOf(name);
		return at < 0 ? undefined : args.splice(at, 2)[1];
	};
	const dirArg = option('--dir');
	const exts = option('--ext')?.split(',') ?? DEFAULT_EXTS;
	const isDir = (d: string) => {
		try {
			return statSync(d).isDirectory();
		} catch {
			return false;
		}
	};
	const dir = dirArg ? resolve(cwd, dirArg) : DEFAULT_DIRS.map((d) => resolve(cwd, d)).find(isDir);
	if (!dir || !isDir(dir)) {
		console.error(`FAIL: no components folder${dirArg ? ` at ${dirArg}` : ` (tried ${DEFAULT_DIRS.join(', ')}): pass --dir`}`);
		return 2;
	}
	const rows = listComponents(dir, exts, args);
	let group = '';
	for (const r of rows) {
		const folder = r.file.includes('/') ? r.file.slice(0, r.file.lastIndexOf('/')) : '';
		if (folder !== group || !group) {
			group = folder;
			console.log(`\n${relative(cwd, join(dir, folder)).split('\\').join('/') || '.'}/`);
		}
		console.log(`  ${r.file.slice(folder.length ? folder.length + 1 : 0).padEnd(34)} ${r.text || '(no description: read the file)'}`);
	}
	if (!rows.length) console.log('No component matches: build one (a primitive, or one that composes the existing ones).');
	return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
	process.exitCode = main(process.argv.slice(2));
