#!/usr/bin/env node
// Reads a test runner's machine report into outcomes per test code: JUnit XML, the vitest/jest JSON report, the
// Playwright JSON report. A code is found in a test title in any case, with underscores for hyphens (`test_t_unit_004_x`).
export type Outcome = 'pass' | 'fail' | 'skip';
export interface Case {
	title: string;
	outcome: Outcome;
}
export type Format = 'junit' | 'vitest' | 'playwright';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
	s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, dec, hex, name) =>
		dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name] ?? m)
	);

function junit(text: string): Case[] {
	const out: Case[] = [];
	for (const m of text.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
		const attr = (name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(m[1]!)?.[1] ?? '';
		const body = m[2] ?? '';
		const outcome: Outcome = /<(?:failure|error)\b/.test(body) ? 'fail' : /<skipped\b/.test(body) ? 'skip' : 'pass';
		out.push({ title: decode(`${attr('classname')} ${attr('name')}`), outcome });
	}
	return out;
}

function vitest(json: { testResults?: { assertionResults?: { fullName?: string; title?: string; status?: string }[] }[] }): Case[] {
	return (json.testResults ?? []).flatMap((file) =>
		(file.assertionResults ?? []).map((a) => ({
			title: a.fullName ?? a.title ?? '',
			outcome: (a.status === 'passed' ? 'pass' : a.status === 'failed' ? 'fail' : 'skip') as Outcome
		}))
	);
}

interface PwSuite {
	title?: string;
	specs?: { title?: string; tests?: { results?: { status?: string }[] }[] }[];
	suites?: PwSuite[];
}
function playwright(suite: PwSuite, trail: string[] = []): Case[] {
	const here = [...trail, suite.title ?? ''];
	const own = (suite.specs ?? []).map((spec): Case => {
		const last = (spec.tests ?? []).map((t) => t.results?.at(-1)?.status ?? 'skipped');
		const failed = last.some((s) => s === 'failed' || s === 'timedOut' || s === 'interrupted');
		const outcome: Outcome = failed ? 'fail' : last.length && last.every((s) => s === 'skipped') ? 'skip' : last.length ? 'pass' : 'skip';
		return { title: [...here, spec.title ?? ''].join(' '), outcome };
	});
	return [...own, ...(suite.suites ?? []).flatMap((s) => playwright(s, here))];
}

export function detect(text: string): Format {
	if (text.trimStart().startsWith('<')) return 'junit';
	const json = JSON.parse(text) as Record<string, unknown>;
	if ('testResults' in json) return 'vitest';
	if ('suites' in json) return 'playwright';
	throw new Error('unknown report: expected JUnit XML, a vitest/jest JSON report or a Playwright JSON report');
}

export function parseReport(text: string, format = detect(text)): Case[] {
	if (format === 'junit') return junit(text);
	const json = JSON.parse(text);
	return format === 'vitest' ? vitest(json) : playwright({ suites: json.suites ?? [] });
}

/** The known codes a title names. */
export function codesIn(title: string, known: ReadonlySet<string>): string[] {
	const found = new Set<string>();
	for (const token of title.toUpperCase().replaceAll('_', '-').split(/[^A-Z0-9-]+/)) {
		const parts = token.split('-');
		for (let i = 0; i < parts.length; i++)
			for (let j = i + 2; j <= parts.length; j++) {
				const candidate = parts.slice(i, j).join('-');
				if (known.has(candidate)) found.add(candidate);
			}
	}
	return [...found];
}

/** Codes that look like the project's (same prefix) but that no test defines: a typo, or a deleted test. */
export function unknownCodes(titles: string[], known: ReadonlySet<string>): string[] {
	const prefixes = new Set([...known].map((c) => c.split('-').slice(0, -2).join('-')));
	if (!prefixes.size) return [];
	const shape = new RegExp(`(?<![A-Z0-9-])(?:${[...prefixes].join('|')})-[A-Z0-9]+-\\d+(?!\\d)`, 'g');
	const out = new Set<string>();
	for (const title of titles)
		for (const m of title.toUpperCase().replaceAll('_', '-').matchAll(shape)) if (!known.has(m[0])) out.add(m[0]);
	return [...out].sort();
}
