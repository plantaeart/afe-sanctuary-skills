#!/usr/bin/env node
// The file graph of a project: which file imports or names which. Read from the text of the files (quoted import
// specifiers and quoted paths, and python import lines), so it needs no build and no language server; plain node, no
// dependency.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { Template } from './spec-core.ts';

/** Where a scan never looks: tools' caches, installs and build output. A dot folder is skipped whatever its name. */
const SKIP_DIRS = new Set([
	'node_modules',
	'build',
	'dist',
	'target',
	'coverage',
	'test-results',
	'__pycache__',
	'__screenshots__'
]);
const DEFAULT_EXTENSIONS = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'svelte', 'vue', 'py'];
/** `from x import (a, b)` or `import x, y` at the start of a line. */
const PY_IMPORT = /^[ \t]*(?:from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n#;]+)|import[ \t]+([\w. \t,]+))/gm;
/** A quoted string without spaces: an import specifier or a path (not a backtick one: that is prose in a comment or a template). */
const LITERAL = /(['"])([^'"`\s\\]{2,200})\1/g;
/** Comment-only lines and trailing line comments: a path in a comment names no dependency. */
const COMMENT = /^[ \t]*(?:\/\/|\/?\*).*$|[ \t]\/\/[ \t].*$/gm;
/** `./x`, `../x`, an alias (`#lib/x`) or a root-relative path (`tests/fixtures/x.ts`); a scheme (`node:fs`, `https:`) or a scope (`@scope/pkg`) is no path. */
const PATHLIKE = /^(?:\.{1,2}\/|#[\w-]+\/)|^[\w.-]+\/[\w./-]+$/;
/** `import type {...} from 'x'` is erased when the code runs: no runtime dependency, no reason to run a test. */
const TYPE_ONLY = /^[ \t]*(?:import|export)\s+type\b[^;]*?from\s*(['"])[^'"]+\1[ \t]*;?/gm;
const SUFFIXES = ['', '.ts', '.tsx', '.svelte', '.vue', '.js', '.jsx', '/index.ts', '/index.js', '/index.svelte'];

export interface Graph {
	/** Every file of the project (outside the folders the scans skip). */
	files: ReadonlySet<string>;
	/** file -> the files it imports or names. */
	deps: ReadonlyMap<string, string[]>;
	/** file -> the files that import or name it. */
	importers: ReadonlyMap<string, string[]>;
	/** [folder, files that name that folder as a path]: a change under the folder reaches them. */
	folders: readonly (readonly [string, string[]])[];
	/** The project file or folder a quoted path names, read from the file `from`; undefined when it names none. */
	resolve(from: string, literal: string): { file?: string; dir?: string } | undefined;
	/**
	 * The files a python module name means from the file `from`: the module first, then the packages that run with it.
	 * `exact`: only when the module itself is a file.
	 */
	module(from: string, name: string, exact?: boolean): string[];
}

/** See `Graph.module`: a dotted name is looked for from the file's folder up to the root, then under `src`. */
function resolveModule(from: string, name: string, files: ReadonlySet<string>, exact = false): string[] {
	const dots = name.length - name.replace(/^\.+/, '').length;
	const parts = name.slice(dots).split('.').filter(Boolean);
	const bases: string[] = [];
	if (dots) {
		let base = posix.dirname(from);
		for (let i = 1; i < dots; i++) base = posix.dirname(base);
		bases.push(base);
	} else {
		for (let d = posix.dirname(from); d !== '.'; d = posix.dirname(d)) bases.push(d);
		bases.push('.', 'src');
	}
	const found = (path: string) => [`${path}.py`, posix.join(path, '__init__.py')].find((f) => files.has(f));
	for (const base of bases) {
		const chain = (parts.length ? parts.map((_, i) => posix.join(base, ...parts.slice(0, i + 1))) : [base])
			.map(found)
			.reverse();
		if (chain[0]) return chain.filter((f): f is string => !!f);
		if (!exact && parts.length > 1 && chain.some(Boolean)) return chain.filter((f): f is string => !!f);
	}
	return [];
}

/** Every file under `dir`, as posix paths relative to `root`. */
export function listFiles(root: string, dir = '.'): string[] {
	const out: string[] = [];
	let entries;
	try {
		entries = readdirSync(join(root, dir), { withFileTypes: true });
	} catch {
		return out;
	}
	for (const e of entries) {
		const path = dir === '.' ? e.name : posix.join(dir, e.name);
		if (e.isDirectory()) {
			if (!e.name.startsWith('.') && !SKIP_DIRS.has(e.name)) out.push(...listFiles(root, path));
		} else out.push(path);
	}
	return out;
}

/** A JSON file that may hold comments and trailing commas (tsconfig); undefined when missing or unreadable. */
function readJsonc(file: string): Record<string, unknown> | undefined {
	if (!existsSync(file)) return undefined;
	try {
		const text = readFileSync(file, 'utf8')
			.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, str: string) => str ?? '')
			.replace(/,(\s*[}\]])/g, '$1');
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/**
 * Alias prefix -> folder, from the `imports` of package.json (`#lib/*` -> `./src/lib/*`) and the `paths` of tsconfig.json
 * (`$lib/*` -> `src/lib/*`, relative to `baseUrl`); only the `prefix/*` -> `folder/*` form.
 */
function aliases(root: string): [prefix: string, folder: string][] {
	const out: [string, string][] = [];
	const add = (key: string, target: unknown, base = '.') => {
		if (key.endsWith('/*') && typeof target === 'string' && target.endsWith('/*'))
			out.push([key.slice(0, -1), posix.normalize(posix.join(base, target.slice(0, -1)))]);
	};
	const imports = (readJsonc(join(root, 'package.json'))?.imports ?? {}) as Record<string, unknown>;
	for (const [key, target] of Object.entries(imports)) add(key, target);
	const options = (readJsonc(join(root, 'tsconfig.json'))?.compilerOptions ?? {}) as {
		baseUrl?: string;
		paths?: Record<string, unknown>;
	};
	for (const [key, targets] of Object.entries(options.paths ?? {}))
		add(key, Array.isArray(targets) ? targets[0] : undefined, options.baseUrl ?? '.');
	return out;
}

/** The project-relative file or folder a string names from `from`, or undefined. */
function resolveLiteral(
	from: string,
	literal: string,
	files: ReadonlySet<string>,
	dirs: ReadonlySet<string>,
	alias: [string, string][]
): { file?: string; dir?: string } | undefined {
	const aliased = alias.find(([prefix]) => literal.startsWith(prefix));
	if (!aliased && !PATHLIKE.test(literal)) return undefined;
	const bases = aliased
		? [posix.join(aliased[1], literal.slice(aliased[0].length))]
		: literal.startsWith('.')
			? [posix.join(posix.dirname(from), literal)]
			: [literal, posix.join(posix.dirname(from), literal)];
	for (const raw of bases) {
		const base = posix.normalize(raw).replace(/\/$/, '');
		if (base.startsWith('..')) continue;
		// `./x.js` names `x.ts` in a TypeScript project.
		const stems = base.endsWith('.js') ? [base, `${base.slice(0, -3)}.ts`] : [base];
		for (const stem of stems)
			for (const suffix of SUFFIXES) if (files.has(stem + suffix)) return { file: stem + suffix };
		// Only deeper folders count: `src` or `tests` as a string would reach every file.
		if (dirs.has(base) && base.includes('/')) return { dir: base };
	}
	return undefined;
}

/** Reads every readable file once (extensions and roots from the template's optional `select`). */
export function buildGraph(root: string, template: Template): Graph {
	const all = listFiles(root);
	const files = new Set(all);
	const dirs = new Set<string>();
	for (const f of all)
		for (let d = posix.dirname(f); d !== '.' && !dirs.has(d); d = posix.dirname(d)) dirs.add(d);

	const extensions = (template.select?.extensions ?? DEFAULT_EXTENSIONS).map((e) => `.${e}`);
	const roots = template.select?.roots;
	const alias = aliases(root);
	const deps = new Map<string, string[]>();
	const importers = new Map<string, string[]>();
	const folders = new Map<string, string[]>();
	for (const file of all) {
		if (!extensions.some((e) => file.endsWith(e))) continue;
		if (roots && !roots.some((r) => file === r || file.startsWith(`${r.replace(/\/$/, '')}/`)))
			continue;
		const text = readFileSync(join(root, file), 'utf8').replace(TYPE_ONLY, '').replace(COMMENT, '');
		const named = new Set<string>();
		for (const m of text.matchAll(LITERAL)) {
			const hit = resolveLiteral(file, m[2]!, files, dirs, alias);
			if (hit?.file && hit.file !== file) named.add(hit.file);
			else if (hit?.dir) folders.set(hit.dir, [...(folders.get(hit.dir) ?? []), file]);
		}
		if (file.endsWith('.py'))
			for (const [, from, names, modules] of text.matchAll(PY_IMPORT)) {
				const wanted =
					from === undefined
						? modules!.split(',').map((m) => m.trim().split(/\s+/)[0]!)
						: [
								from,
								...names!.replace(/[()]/g, '').split(',').map((n) => {
									const name = n.trim().split(/\s+/)[0]!;
									return name && name !== '*' ? `${from}${from.endsWith('.') ? '' : '.'}${name}` : '';
								})
							];
				for (const name of wanted.filter(Boolean))
					for (const hit of resolveModule(file, name, files)) if (hit !== file) named.add(hit);
			}
		deps.set(file, [...named]);
		for (const dep of named) importers.set(dep, [...(importers.get(dep) ?? []), file]);
	}
	return {
		files,
		deps,
		importers,
		folders: [...folders],
		resolve: (from, literal) => resolveLiteral(from, literal, files, dirs, alias),
		module: (from, name, exact) => resolveModule(from, name, files, exact)
	};
}

/** `path` is `rule` or a file under the folder `rule` (a trailing `/` marks a folder). */
export const under = (path: string, rule: string): boolean =>
	path === rule || path.startsWith(`${rule.replace(/\/$/, '')}/`);

/**
 * The files that reach `changed` through imports and named paths, `changed` included. `direct`: only the files that
 * name a changed file themselves (one step), not those that import a file that imports it.
 */
export function reaching(graph: Graph, changed: string[], direct = false): Set<string> {
	const seen = new Set(changed);
	let frontier = [...changed];
	while (frontier.length) {
		const next: string[] = [];
		for (const node of frontier) {
			const from = [
				...(graph.importers.get(node) ?? []),
				...graph.folders.filter(([dir]) => under(node, dir)).flatMap(([, users]) => users)
			];
			for (const f of from)
				if (!seen.has(f)) {
					seen.add(f);
					next.push(f);
				}
		}
		if (direct) break;
		frontier = next;
	}
	return seen;
}
