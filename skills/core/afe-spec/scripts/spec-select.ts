#!/usr/bin/env node
// Which tests a change needs: the test files that reach the changed files through imports, then the tests of the specs
// that list those files in `refs`. Plain node, no dependency; it lists tests, it never runs them (the runner is the
// project's, see the afe-test-ledger skill for the filter flags).
import { namedTests, type Project, type Template } from './spec-core.ts';
import { buildGraph, reaching, under, type Graph } from './spec-graph.ts';

export interface Selected {
	kind: string;
	file: string;
	/** The test codes to run in this file (every code the file defines when `whole`). */
	codes: string[];
	/** The whole file is reached by a change: run it as is. Otherwise only `codes`, by filter. */
	whole: boolean;
}

export interface Plan {
	tests: Selected[];
	/** Per changed path: why tests were or were not found for it. */
	notes: string[];
}

export interface SelectOptions {
	/** Changed paths. */
	paths: string[];
	/** Every test instead of the ones the paths need; with no paths and no `all`, nothing is selected. */
	all?: boolean;
	/** A risk level: only tests of that level and more severe. */
	tier?: string;
	/** Test kinds to keep (`UNIT`, `E2E`); none = all. */
	kinds?: string[];
	/** Follow imports all the way even for a hub file. */
	transitive?: boolean;
}

const DEFAULTS = { hub: 0.25, hubTier: 'high' };

/** The kind of test file `file` is, by the template's roots and suffixes; undefined when it is no test file. */
export function kindOfFile(template: Template, file: string): string | undefined {
	return Object.entries(template.testCode.kinds).find(
		([, k]) =>
			k.roots.some((r) => under(file, r)) &&
			file.endsWith(k.suffix) &&
			!(k.excludeSuffix && file.endsWith(k.excludeSuffix))
	)?.[0];
}

export const isLive = (project: Project, status: string): boolean =>
	!project.template.statuses[status]?.tombstone;

/** Test codes -> their most severe risk rank (0 = most severe), and the rank of a spec without `risk`. */
export function riskRanks(project: Project): { rank: Map<string, number>; none: number } {
	const { levels } = project.template.risk;
	const none = levels.length - 1;
	const rank = new Map<string, number>();
	for (const s of project.specs) {
		if (!s.fm || !isLive(project, s.fm.status)) continue;
		const r = s.fm.risk === undefined ? none : levels.indexOf(s.fm.risk);
		for (const code of namedTests(s)) rank.set(code, Math.min(rank.get(code) ?? none, r));
	}
	return { rank, none };
}

export function liveSpecsCovering(project: Project, path: string) {
	return project.specs.filter(
		(s) => s.fm && isLive(project, s.fm.status) && s.fm.refs.some((r) => under(path, r))
	);
}

/** Which tests to run for the changed paths. */
export function selectTests(project: Project, opts: SelectOptions, graph?: Graph): Plan {
	const { root, template, tests } = project;
	const g = graph ?? buildGraph(root, template);
	const hubShare = template.select?.hub ?? DEFAULTS.hub;
	const hubTier = template.select?.hubTier ?? DEFAULTS.hubTier;
	const full = template.select?.full ?? [];
	const { rank, none } = riskRanks(project);
	const levels = template.risk.levels;
	const tier = opts.tier && opts.tier !== 'all' ? levels.indexOf(opts.tier) : none;
	if (tier < 0) throw new Error(`unknown tier ${opts.tier} (${levels.join(', ')}, all)`);
	const hubLimit = levels.indexOf(hubTier);
	const kinds = opts.kinds?.map((k) => k.toUpperCase());
	const notes: string[] = [];

	const testFiles = [...g.files].filter((f) => kindOfFile(template, f)).sort();
	const wanted = (file: string) => !kinds || kinds.includes(kindOfFile(template, file) ?? '');
	const whole = new Set<string>();
	const codeSel = new Set<string>();

	if (opts.all) for (const f of testFiles) whole.add(f);
	else if (!opts.paths.length) notes.push('no changed file: nothing to run (--all selects every test)');
	else if (opts.paths.some((p) => full.some((r) => under(p, r)))) {
		notes.push('a project-wide file changed: every test is selected');
		for (const f of testFiles) whole.add(f);
	} else
		for (const path of opts.paths) {
			const exists = g.files.has(path);
			let reach = exists ? [...reaching(g, [path])].filter((f) => kindOfFile(template, f)) : [];
			if (!opts.transitive && reach.length > hubShare * testFiles.length) {
				// A hub is reached by too many test files to run them all: the files that name it, and the tests of
				// `hubTier` and above among the ones that reach it through others.
				const wide = new Set(reach);
				reach = [...reaching(g, [path], true)].filter((f) => kindOfFile(template, f));
				const named = new Set(reach);
				const kept = tests.filter(
					(d) => wide.has(d.file) && !named.has(d.file) && !d.pending && (rank.get(d.code) ?? none) <= hubLimit
				);
				for (const d of kept) codeSel.add(d.code);
				notes.push(
					`${path} is a hub (${wide.size} of ${testFiles.length} test files reach it): the files that name it run, plus ${kept.length} tests of ${hubTier} risk and above among the others (--transitive: all)`
				);
			}
			for (const f of reach) whole.add(f);
			const specs = liveSpecsCovering(project, path);
			for (const s of specs) for (const c of namedTests(s)) codeSel.add(c);
			notes.push(
				`${path}: ${exists ? `${reach.length} test file(s) reach it` : 'gone from disk (the typecheck finds who imported it)'}; ${specs.length} spec(s) cover it`
			);
			if (exists && !reach.length && !specs.length && !kindOfFile(template, path))
				notes.push(`  no test or spec reaches ${path}: only typecheck and lint cover it`);
		}

	const inTier = (code: string) => (rank.get(code) ?? none) <= tier;
	const codesOf = (file: string) =>
		tests.filter((d) => d.file === file && !d.pending && inTier(d.code)).map((d) => d.code);
	const byFile = new Map<string, Selected>();
	for (const file of [...whole].filter(wanted).sort()) {
		const codes = codesOf(file);
		if (codes.length || tier === none)
			byFile.set(file, { kind: kindOfFile(template, file)!, file, codes, whole: true });
	}
	for (const code of [...codeSel].sort()) {
		const def = tests.find((d) => d.code === code && !d.pending);
		if (!def || !wanted(def.file) || !inTier(code)) continue;
		const at = byFile.get(def.file) ?? { kind: def.kind, file: def.file, codes: [], whole: false };
		if (!at.whole && !at.codes.includes(code)) at.codes.push(code);
		byFile.set(def.file, at);
	}
	return { tests: [...byFile.values()].sort((a, b) => a.file.localeCompare(b.file)), notes };
}

/** How the plan reads in a terminal: the notes, then one line per test file. */
export function renderPlan(plan: Plan): string {
	const lines = plan.notes.map((n) => (n.startsWith(' ') ? n : `- ${n}`));
	if (!plan.tests.length) lines.push('no test to run');
	for (const t of plan.tests)
		lines.push(`${t.kind}  ${t.file}  ${t.whole ? 'whole file' : `${t.codes.length} test(s): ${t.codes.join(' ')}`}`);
	return `${lines.join('\n')}\n`;
}
