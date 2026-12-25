#!/usr/bin/env node
// Which files a change reaches, symbol by symbol: the changed files are compared with the base revision, and the
// changed symbols are followed through imports and uses. spec-parse.py (tree-sitter) reads the files; where it cannot,
// the caller keeps the file-level selection for that path. Every doubt widens the result, never narrows it: top-level
// code, side-effect imports, decorated and unused private declarations pass a change on to every importer, as the file
// graph does; a dynamic import or quoted path marks the declaration that holds it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reaching, under, type Graph } from './spec-graph.ts';

const READABLE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|py)$/;
const PARSER = fileURLToPath(new URL('./spec-parse.py', import.meta.url));
const INIT = '#init';
const NOT_INSTALLED =
	'tree-sitter is not installed: selection is file-level. Ask the user before installing anything; the project should provide, in its own dev environment, a python3 with tree_sitter, tree_sitter_typescript, tree_sitter_javascript and tree_sitter_python';

interface Binding {
	from: string;
	name: string;
}
interface Decl {
	hash: string;
	uses: string[];
	members: [string, string][];
	strings: string[];
	decorated: boolean;
}
interface Parsed {
	error?: string;
	/** A svelte file is one unit: its hash, and no declarations. */
	unit?: string;
	decls?: Record<string, Decl>;
	exports: Record<string, { local: string } | Binding>;
	stars: string[];
	imports: Record<string, Binding>;
	effects: string[];
	sources: string[];
	strings: string[];
}
/** What differs between the base and the working file. */
interface Seed {
	decls: Set<string>;
	exports: Set<string>;
	imports: Set<string>;
	/** Every importer is affected (top-level code changed), or every export is (a svelte file changed). */
	effect: boolean;
	all: boolean;
}
/** What is affected in a file: declarations, exported names (`*` = all), and `effect` = every importer as a whole. */
interface State {
	decls: Set<string>;
	exports: Set<string>;
	effect: boolean;
}
export interface Reach {
	/** The files the change of the path reaches, the path included; undefined = use the file graph. */
	files?: Set<string>;
	note: string;
}

const git = (root: string, args: string[]): string =>
	execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 });

const read = (root: string, path: string): string | undefined => {
	try {
		return readFileSync(join(root, path), 'utf8');
	} catch {
		return undefined;
	}
};

function parse(root: string, texts: Map<string, [path: string, text: string]>): Record<string, Parsed> {
	const input = JSON.stringify({ files: [...texts].map(([key, [path, text]]) => ({ key, path, text })) });
	return JSON.parse(execFileSync('python3', ['-B', PARSER], { cwd: root, input, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['pipe', 'pipe', 'pipe'] }));
}

const differing = <T>(a: Record<string, T>, b: Record<string, T>, key: (v: T) => string): Set<string> => {
	const of = (r: Record<string, T>, k: string) => (Object.hasOwn(r, k) ? key(r[k]!) : undefined);
	return new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => of(a, k) !== of(b, k)));
};

function seedOf(before: Parsed, after: Parsed): Seed {
	const none = { decls: new Set<string>(), exports: new Set<string>(), imports: new Set<string>() };
	if (after.unit) return { ...none, effect: false, all: before.unit !== after.unit };
	const list = (l: string[]) => [...l].sort().join('\n');
	// a removed declaration nothing named ran for its effect
	const ranAlone = Object.keys(before.decls!).some(
		(name) => name !== INIT && !Object.hasOwn(after.decls!, name) && !named(before, name)
	);
	return {
		decls: differing(before.decls!, after.decls!, (d) => d.hash),
		exports: differing(before.exports, after.exports, (e) => JSON.stringify(e)),
		imports: differing(before.imports, after.imports, (b) => `${b.from}\n${b.name}`),
		effect: ranAlone || list(before.effects) !== list(after.effects) || list(before.stars) !== list(after.stars),
		all: false
	};
}

/** Whether a declaration is exported, or another one names it. */
const named = (file: Parsed, name: string): boolean =>
	Object.values(file.exports).some((e) => 'local' in e && e.local === name) ||
	Object.entries(file.decls!).some(([n, d]) => n !== name && (d.uses.includes(name) || d.members.some(([base]) => base === name)));

const EMPTY: Parsed = { decls: {}, exports: {}, stars: [], imports: {}, effects: [], sources: [], strings: [] };

class Walk {
	states = new Map<string, State>();
	private graph: Graph;
	private parsed: Record<string, Parsed>;
	private changed: string;
	private seed: Seed;

	constructor(graph: Graph, parsed: Record<string, Parsed>, changed: string, seed: Seed) {
		this.graph = graph;
		this.parsed = parsed;
		this.changed = changed;
		this.seed = seed;
	}

	private touched(file: string): boolean {
		const s = this.states.get(file);
		return !!s && (s.effect || s.exports.size > 0);
	}

	/** The files a static import names: the first is the one bound, the others run with it (python packages). */
	private targets(file: string, from: string): string[] {
		if (file.endsWith('.py')) return this.graph.module(file, from);
		const hit = this.graph.resolve(file, from)?.file;
		return hit ? [hit] : [];
	}

	/** Whether what `name` is bound to is affected; `member` = the property read on it. */
	private bound(file: string, binding: Binding, member?: string): boolean {
		let { from, name } = binding;
		if (file.endsWith('.py') && name !== '*' && name !== '**') {
			// `from pkg import mod` names a module
			const sub = from.endsWith('.') ? `${from}${name}` : `${from}.${name}`;
			if (this.graph.module(file, sub, true).length) [from, name, member] = [sub, '*', member];
		}
		const state = this.states.get(this.targets(file, from)[0] ?? '');
		if (!state) return false;
		const { exports } = state;
		if (exports.has('*')) return true;
		if (name === '**') return exports.size > 0;
		if (name === '*') return member === undefined ? exports.size > 0 : exports.has(member);
		return exports.has(name);
	}

	/** Recomputes what is affected in `file`; true when it grew. */
	update(file: string): boolean {
		const state = this.compute(file);
		const old = this.states.get(file);
		const grew =
			(state.effect && !old?.effect) ||
			state.decls.size > (old?.decls.size ?? 0) ||
			state.exports.size > (old?.exports.size ?? 0);
		if (grew) this.states.set(file, state);
		return grew;
	}

	private compute(file: string): State {
		const info = this.parsed[file];
		const seed = file === this.changed ? this.seed : undefined;
		const state: State = { decls: new Set(seed?.decls), exports: new Set(seed?.exports), effect: seed?.effect ?? false };
		if (seed?.all) state.exports.add('*');
		const deps = [
			...(this.graph.deps.get(file) ?? []),
			...(this.graph.folders.some(([dir, users]) => users.includes(file) && under(this.changed, dir)) ? [this.changed] : [])
		];
		if (!info || info.error) {
			if (deps.some((d) => this.touched(d))) state.effect = true;
		} else {
			const explained = new Set(info.sources.flatMap((s) => this.targets(file, s)));
			if (file.endsWith('.py'))
				for (const b of Object.values(info.imports))
					if (b.name !== '*' && b.name !== '**')
						for (const f of this.graph.module(file, b.from.endsWith('.') ? `${b.from}${b.name}` : `${b.from}.${b.name}`, true))
							explained.add(f);
			// a changed top level runs in whoever imports the module; a path that only names it does not
			if ([...explained].some((d) => this.states.get(d)?.effect)) state.effect = true;
			// a string that names a file or folder (dynamic import, spawned path) marks the declaration holding it; an
			// edge neither a string nor an import explains, and a side-effect import, marks the whole file
			let folder = false;
			for (const s of info.strings) {
				const hit = this.graph.resolve(file, s);
				if (hit?.file) explained.add(hit.file);
				folder ||= !!hit?.dir && under(this.changed, hit.dir);
			}
			if (folder) explained.add(this.changed);
			const opaque = [...deps.filter((d) => !explained.has(d)), ...info.effects.flatMap((s) => this.targets(file, s))];
			const unexplained = opaque.some((d) => d !== file && this.touched(d));
			if (info.unit) {
				if (unexplained || this.names(file, info.strings) || Object.values(info.imports).some((b) => this.bound(file, b)))
					state.exports.add('*');
			} else {
				if (unexplained) state.effect = true;
				this.symbols(file, info, state, seed);
			}
		}
		if (state.effect) state.exports.add('*');
		return state;
	}

	/** Whether one of the strings names an affected file, or a folder that holds the changed one. */
	private names(file: string, strings: string[]): boolean {
		return strings.some((s) => {
			const hit = this.graph.resolve(file, s);
			if (hit?.dir) return under(this.changed, hit.dir);
			return !!hit?.file && hit.file !== file && this.touched(hit.file);
		});
	}

	private symbols(file: string, info: Parsed, state: State, seed: Seed | undefined): void {
		const decls = info.decls!;
		const starred = new Set(info.stars.flatMap((s) => [...(this.states.get(this.targets(file, s)[0] ?? '')?.exports ?? [])]));
		const binding = (name: string) => (Object.hasOwn(info.imports, name) ? info.imports[name] : undefined);
		const hit = (name: string, member?: string): boolean => {
			if (seed?.imports.has(name)) return true;
			const b = binding(name);
			if (b) return this.bound(file, b, member);
			return state.decls.has(name) || starred.has(name) || starred.has('*');
		};
		for (let grew = true; grew; ) {
			grew = false;
			for (const [name, decl] of Object.entries(decls))
				if (
					!state.decls.has(name) &&
					(decl.uses.some((u) => u !== name && hit(u)) ||
						decl.members.some(([base, prop]) => hit(base, prop)) ||
						this.names(file, decl.strings))
				) {
					state.decls.add(name);
					grew = true;
				}
		}
		if (state.decls.has(INIT)) state.effect = true;
		for (const name of state.decls) {
			// run for its effect: decorated (registered somewhere), or nothing in sight names it
			if (Object.hasOwn(decls, name) && (decls[name]!.decorated || (name !== INIT && !named(info, name))))
				state.effect = true;
		}
		for (const [name, ref] of Object.entries(info.exports))
			if ('local' in ref ? state.decls.has(ref.local) || hit(ref.local) : this.bound(file, ref)) state.exports.add(name);
		for (const name of starred) if (name !== 'default') state.exports.add(name);
	}

	/** Follows the change to every importer, until nothing grows. */
	run(): Set<string> {
		const folderUsers = this.graph.folders.filter(([dir]) => under(this.changed, dir)).flatMap(([, users]) => users);
		const queue = [this.changed];
		this.update(this.changed);
		for (let i = 0; i < queue.length; i++) {
			const from = [...(this.graph.importers.get(queue[i]!) ?? []), ...(queue[i] === this.changed ? folderUsers : [])];
			for (const f of from) if (this.update(f)) queue.push(f);
		}
		// python re-exports every import: a file that imports an affected module but uses nothing affected of it is not
		// reached (a `test*` name imported from elsewhere is still collected by the runner)
		const reached = [...this.states].filter(
			([f, s]) => !f.endsWith('.py') || s.effect || s.decls.size > 0 || [...s.exports].some((e) => /^test/i.test(e))
		);
		return new Set([this.changed, ...reached.map(([f]) => f)]);
	}
}

/** What each changed path reaches, compared with `base`. `notes`: what holds for the whole run. */
export function symbolReach(
	root: string,
	graph: Graph,
	paths: string[],
	base: string
): { reach: Map<string, Reach>; notes: string[] } {
	const reach = new Map<string, Reach>();
	const none = (notes: string[] = []) => ({ reach, notes });
	if (base.startsWith('-')) throw new Error(`--base takes a git ref, not ${base}`);
	try {
		git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
	} catch {
		return none([`no git revision ${base} to compare with: selection is file-level`]);
	}
	const fallback = (path: string, why: string) => reach.set(path, { note: `${path}: file-level (${why})` });
	const texts = new Map<string, [string, string]>();
	const compared: string[] = [];
	for (const path of paths) {
		const text = read(root, path);
		if (text === undefined || !graph.files.has(path)) continue;
		if (!READABLE.test(path)) {
			fallback(path, 'not a language the parser reads');
			continue;
		}
		let before: string | undefined;
		try {
			before = git(root, ['show', `${base}:./${path}`]);
		} catch {
			// new since the base: everything in it is new
		}
		if (before === text) {
			fallback(path, `no difference from ${base}`);
			continue;
		}
		compared.push(path);
		texts.set(path, [path, text]);
		if (before !== undefined) texts.set(`base:${path}`, [path, before]);
	}
	if (!compared.length) return none();
	for (const file of reaching(graph, compared)) {
		const text = texts.has(file) || !READABLE.test(file) ? undefined : read(root, file);
		if (text !== undefined) texts.set(file, [file, text]);
	}
	let parsed: Record<string, Parsed>;
	try {
		parsed = parse(root, texts);
	} catch (e) {
		const { status, code, message } = e as { status?: number; code?: string; message: string };
		const why = status === 3 || code === 'ENOENT' ? NOT_INSTALLED : `the parser failed, selection is file-level: ${message}`;
		return none([why]);
	}
	for (const path of compared) {
		const after = parsed[path]!;
		const before = parsed[`base:${path}`] ?? (after.unit ? { ...EMPTY, unit: '' } : EMPTY);
		const error = after.error ?? before.error;
		if (error) {
			fallback(path, error);
			continue;
		}
		const seed = seedOf(before, after);
		const names = [...new Set([...seed.decls, ...seed.exports, ...seed.imports])].map((n) =>
			n === INIT ? 'top-level code' : n
		);
		if (seed.effect) names.push('side-effect imports or star exports');
		if (seed.all) names.push('the component');
		if (!names.length) {
			reach.set(path, { files: new Set([path]), note: `${path}: no changed symbol (comments or layout only)` });
			continue;
		}
		reach.set(path, {
			files: new Walk(graph, parsed, path, seed).run(),
			note: `${path}: changed ${names.sort().join(', ')}`
		});
	}
	return none();
}
