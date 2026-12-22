#!/usr/bin/env node
// Turns the saved output of a project's package manager into an ordered upgrade plan (Markdown on stdout).
// Offline and read-only: the caller runs the networked commands and saves what they print. Same input, same plan.
//   node plan.ts [--outdated <file>]... [--audit <file>]... [--extra <file.tsv>]... [--manifest <package.json>]...
//   --outdated  bun outdated | npm outdated --json | pnpm outdated --format json
//   --audit     bun audit --json | npm audit --json | pnpm audit --json
//   --extra     other ecosystems, tab-separated: ecosystem name current target kind severity
//               kind: dev | runtime; severity: empty, or critical | high | moderate | low when target fixes an
//               advisory; target "-": no fixed version is known
//   --manifest  tells dev from runtime when the outdated output does not (npm), and direct from indirect
// At least one --outdated or --extra. Exit 2, and no plan, on input it cannot read: never "nothing to upgrade".
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const USAGE =
	'usage: plan.ts [--outdated <file>]... [--audit <file>]... [--extra <file.tsv>]... [--manifest <package.json>]...  (at least one --outdated or --extra)';
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'];
const LEVELS = ['patch', 'minor', 'major'] as const;

type Level = (typeof LEVELS)[number];
type Json = Record<string, unknown>;
interface Advisory {
	name: string;
	severity: string;
	url: string;
	range: string;
	hint: string;
}
interface Dep {
	ecosystem: string;
	name: string;
	dev: boolean;
	current: string;
	/** Newest version the declared range allows. */
	update: string;
	latest: string;
	/** Advisories that `current` is exposed to. */
	hits: Advisory[];
	/** Severity given by hand (--extra): `latest` is known to fix it. */
	severity: string;
	/** Workspaces that declare it, when the tool names them. */
	where: string[];
}
interface Step {
	deps: Dep[];
	from: string;
	to: string;
	level: Level;
	security: boolean;
	/** The advisories this step closes. */
	fixes: Advisory[];
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort(byText);

/** Names, versions and urls come from a registry and end in a file an agent reads: no spaces, no Markdown. */
function clean(value: string, file: string): string {
	if (!/^[\w@./:+~^=#%?&-]+$/.test(value)) throw new Error(`${file}: unexpected text ${JSON.stringify(value)}`);
	return value;
}

// --- versions

interface Version {
	nums: [number, number, number];
	pre: string[];
}

function parseVersion(text: string): Version | null {
	const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([\w.-]+))?(?:\+.*)?$/.exec(text);
	if (!m) return null;
	return { nums: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)], pre: m[4] ? m[4].split('.') : [] };
}

function compare(a: Version, b: Version): number {
	for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] - b.nums[i];
	if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
	for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
		const [x, y] = [a.pre[i], b.pre[i]];
		if (x === y) continue;
		if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
		const [nx, ny] = [/^\d+$/.test(x), /^\d+$/.test(y)];
		if (nx && ny) return Number(x) - Number(y);
		return nx !== ny ? (nx ? -1 : 1) : byText(x, y);
	}
	return 0;
}

/** False for a downgrade or no change; versions it cannot compare count as newer when they differ. */
function isNewer(to: string, from: string): boolean {
	const [a, b] = [parseVersion(to), parseVersion(from)];
	return a && b ? compare(a, b) > 0 : to !== from;
}

/** What may break: a 0.x minor, a 0.0.x patch, a prerelease and anything unreadable count as major. */
function levelOf(from: string, to: string): Level {
	const [a, b] = [parseVersion(from), parseVersion(to)];
	if (!a || !b || a.pre.length || b.pre.length || a.nums[0] !== b.nums[0]) return 'major';
	const zero = a.nums[0] === 0;
	if (a.nums[1] !== b.nums[1]) return zero ? 'major' : 'minor';
	return zero && a.nums[1] === 0 ? 'major' : 'patch';
}

/** Advisory ranges: comparators joined by spaces, alternatives by "||". Unreadable means exposed. */
function inRange(version: string, range: string): boolean {
	const v = parseVersion(version);
	if (!v) return true;
	return range.split('||').some((part) => {
		const comparators = part.replace(/([<>=])\s+/g, '$1').split(/[\s,]+/).filter(Boolean);
		return comparators.every((c) => {
			const m = /^(>=|<=|>|<|=)?(.+)$/.exec(c);
			const bound = m && parseVersion(m[2]);
			if (!bound) return true;
			const d = compare(v, bound);
			return { '>=': d >= 0, '<=': d <= 0, '>': d > 0, '<': d < 0, '=': d === 0 }[m[1] ?? '='];
		});
	});
}

// --- readers

function readText(file: string): string {
	const text = readFileSync(file, 'utf8').trim();
	if (!text) throw new Error(`${file}: empty: the command failed or printed nothing; run it again and read its error`);
	return text;
}

function readJson(file: string, text: string): Json {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		// reported below
	}
	if (!isObject(value)) throw new Error(`${file}: not the output of a supported command`);
	return value;
}

function readOutdated(file: string, runtime: Set<string>, dev: Set<string>): Dep[] {
	const text = readText(file);
	const deps: Dep[] = [];
	const add = (name: string, type: string, current: string, update: string, latest: string, where: string[]) => {
		if (!current || !update || !latest)
			throw new Error(`${file}: ${name}: no installed version: install the dependencies first, then run it again`);
		deps.push({
			ecosystem: 'npm',
			name: clean(name, file),
			dev: type ? type.startsWith('dev') : dev.has(name) && !runtime.has(name),
			current: clean(current, file),
			update: clean(update, file),
			latest: clean(latest, file),
			hits: [],
			severity: '',
			// npm names the folder, and a folder may hold any character
			where: unique(where.map((w) => w.replace(/[^\w@./-]+/g, '-')))
		});
	};

	if (text.startsWith('{')) {
		for (const [name, value] of Object.entries(readJson(file, text))) {
			for (const entry of Array.isArray(value) ? value : [value]) {
				if (!isObject(entry) || !str(entry.latest)) throw new Error(`${file}: error or unknown entry "${name}"`);
				const type = str(entry.dependencyType) || str(entry.type);
				const dependents = Array.isArray(entry.dependentPackages) ? entry.dependentPackages : [];
				const where = [str(entry.dependent), ...dependents.map((p) => (isObject(p) ? str(p.name) : ''))];
				add(name, type, str(entry.current), str(entry.wanted), str(entry.latest), where);
			}
		}
		return deps;
	}

	const error = /^error:.*$/m.exec(text);
	if (error) throw new Error(`${file}: ${error[0]}`);
	if (!text.includes('bun outdated')) throw new Error(`${file}: not the output of a supported command`);
	for (const line of text.split('\n')) {
		if (!line.startsWith('|') || line.startsWith('|-')) continue;
		const [label, current, update, latest, workspace] = line.split('|').slice(1).map((c) => c.trim());
		if (label === 'Package') continue;
		const m = /^(\S+)(?: \((\w+)\))?$/.exec(label);
		if (!m) throw new Error(`${file}: unexpected text ${JSON.stringify(label)}`);
		add(m[1], m[2] ?? 'runtime', current, update, latest, [workspace ?? '']);
	}
	return deps;
}

function readAudit(file: string): Advisory[] {
	const root = readJson(file, readText(file));
	const found: Advisory[] = [];
	const add = (name: string, a: Json, range: unknown, hint: string) =>
		found.push({
			name: clean(name, file),
			severity: SEVERITIES.includes(str(a.severity)) ? str(a.severity) : 'info',
			url: clean(str(a.url) || 'no-url', file),
			range: str(range).replace(/[^\w.<>=|*+ -]/g, '') || '*',
			hint
		});

	if (isObject(root.vulnerabilities)) {
		for (const [name, v] of Object.entries(root.vulnerabilities)) {
			if (!isObject(v) || !Array.isArray(v.via)) throw new Error(`${file}: not an audit: "${name}"`);
			const fix = v.fixAvailable;
			let hint = '';
			if (fix === true) hint = 'npm audit fix solves it inside the declared ranges';
			else if (isObject(fix))
				hint = `npm audit suggests \`${clean(str(fix.name), file)}\` ${clean(str(fix.version), file)}${fix.isSemVerMajor === true ? ' (major)' : ''}`;
			// A plain string in "via" is another vulnerable package, listed on its own.
			for (const a of v.via) if (isObject(a)) add(str(a.name) || name, a, a.range, hint);
		}
	} else if (isObject(root.advisories)) {
		for (const a of Object.values(root.advisories)) {
			if (!isObject(a)) throw new Error(`${file}: not an audit`);
			const parents = new Set<string>();
			for (const f of Array.isArray(a.findings) ? a.findings : []) {
				for (const path of isObject(f) && Array.isArray(f.paths) ? f.paths : []) {
					const chain = str(path).split('>');
					if (chain.length > 2) parents.add(`\`${clean(chain[1], file)}\``);
				}
			}
			const hint = parents.size ? `comes in through ${[...parents].sort(byText).join(', ')}` : '';
			add(str(a.module_name), a, a.vulnerable_versions, hint);
		}
	} else {
		for (const [name, list] of Object.entries(root)) {
			if (!Array.isArray(list) || !list.every(isObject)) throw new Error(`${file}: not an audit: "${name}"`);
			for (const a of list) add(name, a, a.vulnerable_versions, '');
		}
	}
	return found;
}

function readExtra(file: string): { deps: Dep[]; unfixed: Dep[] } {
	const deps: Dep[] = [];
	const unfixed: Dep[] = [];
	const text = readFileSync(file, 'utf8');
	if (!text.trim()) throw new Error(`${file}: empty: write its rows, or leave --extra out`);
	for (const [i, line] of text.split(/\r?\n/).entries()) {
		if (!line.trim() || line.startsWith('#')) continue;
		const at = `${file}:${i + 1}`;
		const [ecosystem, name, current, target, kind, severity = ''] = line.split('\t').map((c) => c.trim());
		if (!ecosystem || !name || !current || !target || !['dev', 'runtime'].includes(kind))
			throw new Error(`${at}: want ecosystem, name, current, target, dev|runtime, severity (tab-separated)`);
		if (severity && !SEVERITIES.includes(severity)) throw new Error(`${at}: severity is one of ${SEVERITIES.join(', ')}`);
		if (target === '-' && !severity) throw new Error(`${at}: target "-" is for an advisory with no fix: give its severity`);
		for (const value of [ecosystem, name, current, target]) clean(value, at);
		const dev = kind === 'dev';
		const dep = { ecosystem, name, dev, current, update: current, latest: target, hits: [], severity, where: [] };
		(target === '-' ? unfixed : deps).push(dep);
	}
	return { deps, unfixed };
}

// --- plan

/** Same upgrade seen from several workspaces: one entry, runtime when any of them is. */
function dedupe(deps: Dep[]): Dep[] {
	const seen = new Map<string, Dep>();
	for (const d of deps) {
		const key = [d.ecosystem, d.name, d.current, d.update, d.latest].join(' ');
		const same = seen.get(key);
		if (same) {
			same.dev &&= d.dev;
			same.where = unique([...same.where, ...d.where]);
		} else seen.set(key, d);
	}
	return [...seen.values()].sort(
		(a, b) => byText(a.name, b.name) || byText(a.ecosystem, b.ecosystem) || byText(a.current, b.current)
	);
}

/** @scope/x goes with @scope/y, scope and scope-x. @types is a scope of unrelated packages. */
function linked(a: string, b: string): boolean {
	const [x, y] = [a, b].map((n) => (n.startsWith('@') && !n.startsWith('@types/') ? n.slice(1).split('/')[0] : n));
	return x === y || x.startsWith(`${y}-`) || y.startsWith(`${x}-`);
}

/** Packages that must move together: related names, going through the very same versions. */
function cluster(deps: Dep[]): Dep[][] {
	const groups: Dep[][] = [];
	for (const d of deps) {
		const mates = groups.filter(
			([g]) => g.ecosystem === d.ecosystem && g.current === d.current && g.update === d.update && g.latest === d.latest
		);
		const joined = mates.filter((g) => g.some((o) => linked(o.name, d.name)));
		if (!joined.length) groups.push([d]);
		else {
			joined[0].push(d);
			for (const extra of joined.slice(1)) joined[0].push(...groups.splice(groups.indexOf(extra), 1)[0]);
		}
	}
	for (const g of groups) g.sort((a, b) => byText(a.name, b.name));
	return groups;
}

function stepsOf(deps: Dep[]): Step[] {
	const { current, update, latest } = deps[0];
	const stops: string[] = [];
	// An in-range update first, only when it is the calm part of a bigger jump.
	if (isNewer(update, current) && levelOf(current, update) !== 'major' && levelOf(current, latest) === 'major')
		stops.push(update);
	if (isNewer(latest, stops[0] ?? current)) stops.push(latest);

	let open = deps.flatMap((d) => d.hits);
	const steps: Step[] = [];
	let from = current;
	for (const [i, to] of stops.entries()) {
		const fixes = open.filter((h) => !inRange(to, h.range));
		// A stop that closes nothing only delays the fix a later one brings.
		if (!fixes.length && stops.slice(i + 1).some((v) => open.some((h) => !inRange(v, h.range)))) continue;
		open = open.filter((h) => !fixes.includes(h));
		const security = fixes.length > 0 || deps.some((d) => d.severity);
		steps.push({ deps, from, to, level: levelOf(from, to), security, fixes });
		from = to;
	}
	return steps;
}

function worst(severities: string[]): number {
	const ranks = severities.filter(Boolean).map((s) => SEVERITIES.indexOf(s));
	return ranks.length ? Math.min(...ranks) : SEVERITIES.length;
}
const names = (deps: Dep[]) => deps.map((d) => d.name).join(', ');
const kindOf = (step: Step) => (step.deps.every((d) => d.dev) ? 'dev' : 'runtime');
const exposure = (step: Step) => worst([...step.deps.map((d) => d.severity), ...step.fixes.map((h) => h.severity)]);

function itemsOf(step: Step): string[] {
	return step.deps.map((d) => {
		const where = d.where.length ? `, in ${d.where.join(', ')}` : '';
		const line = `- [ ] \`${d.name}\` ${step.from} → ${step.to} (${d.ecosystem}, ${d.dev ? 'dev' : 'runtime'}${where})`;
		if (d.severity) return `${line} ${d.severity}`;
		const own = step.fixes.filter((h) => d.hits.includes(h));
		if (!own.length) return line;
		const ranges = unique(own.map((h) => h.range)).join(', ');
		const urls = unique(own.map((h) => h.url)).join(', ');
		return `${line} ${SEVERITIES[worst(own.map((h) => h.severity))]}, vulnerable ${ranges}: ${urls}`;
	});
}

function traceItems(advisories: Advisory[], noFix: Set<Advisory>, direct: Set<string>, unfixed: Dep[]): string[] {
	const byName = Map.groupBy(advisories, (a) => a.name);
	const items = [...byName].map(([name, list]) => {
		const rank = worst(list.map((a) => a.severity));
		const ranges = unique(list.map((a) => a.range)).join(', ');
		const urls = unique(list.map((a) => a.url)).join(', ');
		let hint = unique(list.map((a) => a.hint)).join(', ');
		if (list.some((a) => noFix.has(a))) hint = 'no listed version is outside the vulnerable range';
		else if (!hint && direct.has(name)) hint = 'a direct dependency: either a nested older copy, or no fix is released';
		hint ||= "find what brings it in with the package manager's why command";
		const text = `- [ ] \`${name}\` ${ranges} ${SEVERITIES[rank]}: ${urls}; ${hint}`;
		return { rank, name, text };
	});
	for (const d of unfixed) {
		const text = `- [ ] \`${d.name}\` ${d.current} (${d.ecosystem}) ${d.severity}: no fixed version is known`;
		items.push({ rank: worst([d.severity]), name: d.name, text });
	}
	return items.sort((a, b) => a.rank - b.rank || byText(a.name, b.name)).map((i) => i.text);
}

interface Options {
	outdated?: string[];
	audit?: string[];
	extra?: string[];
	manifest?: string[];
}

function buildPlan({ outdated = [], audit = [], extra = [], manifest = [] }: Options): string {
	const runtime = new Set<string>();
	const dev = new Set<string>();
	for (const file of manifest) {
		const root = readJson(file, readText(file));
		for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies'])
			for (const name of Object.keys(root[key] ?? {})) runtime.add(name);
		for (const name of Object.keys(root.devDependencies ?? {})) dev.add(name);
	}
	const extras = extra.map(readExtra);
	const deps = dedupe([...outdated.flatMap((f) => readOutdated(f, runtime, dev)), ...extras.flatMap((e) => e.deps)]);
	const advisories = audit.flatMap(readAudit);

	for (const d of deps) {
		if (d.ecosystem === 'npm') d.hits = advisories.filter((a) => a.name === d.name && inRange(d.current, a.range));
	}
	const placed = new Set<Advisory>();
	const noFix = new Set<Advisory>();
	const steps = cluster(deps).flatMap((group) => {
		const own = stepsOf(group);
		for (const a of group.flatMap((d) => d.hits)) (own.some((s) => s.fixes.includes(a)) ? placed : noFix).add(a);
		return own;
	});
	steps.sort((a, b) => exposure(a) - exposure(b) || byText(names(a.deps), names(b.deps)));

	const batches: { title: string; items: string[] }[] = [];
	const add = (title: string, items: string[]) => void (items.length && batches.push({ title, items }));

	const security = steps.filter((s) => s.security);
	add('security', security.filter((s) => s.level !== 'major').flatMap(itemsOf));
	for (const s of security) if (s.level === 'major') add(`security, major: ${names(s.deps)}`, itemsOf(s));
	const direct = new Set([...runtime, ...dev, ...deps.filter((d) => d.ecosystem === 'npm').map((d) => d.name)]);
	// One advisory can be closed in one workspace and stay open in another.
	const open = advisories.filter((a) => !placed.has(a) || noFix.has(a));
	add('security, to trace', traceItems(open, noFix, direct, extras.flatMap((e) => e.unfixed)));
	for (const level of LEVELS) {
		for (const kind of ['dev', 'runtime']) {
			const own = steps.filter((s) => !s.security && s.level === level && kindOf(s) === kind);
			if (level === 'major') for (const s of own) add(`major, ${kind}: ${names(s.deps)}`, itemsOf(s));
			else add(`${level}, ${kind}`, own.flatMap(itemsOf));
		}
	}

	const out = ['# Dependency upgrade plan', ''];
	if (outdated.length && !audit.length) out.push('**No audit was given: this plan does not cover security.**', '');
	if (!batches.length) out.push('Nothing to upgrade.', '');
	batches.forEach(({ title, items }, i) => out.push(`## Batch ${i + 1}: ${title}`, '', ...items, ''));
	return out.join('\n');
}

try {
	const list = { type: 'string', multiple: true } as const;
	const { values } = parseArgs({ options: { outdated: list, audit: list, extra: list, manifest: list } });
	if (!values.outdated && !values.extra) throw new Error(USAGE);
	process.stdout.write(buildPlan(values));
} catch (e) {
	console.error(`FAIL: ${e instanceof Error ? e.message : e}`);
	process.exitCode = 2;
}
