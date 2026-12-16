#!/usr/bin/env node
// What to do about each test: compare what a test depended on when it last ran with what it depends on now.
import type { Dep, Entry } from './ledger-store.ts';

export type Dirty = 'clean' | 'file' | 'link';
export interface Row {
	id: string;
	file: string;
	status: 'PASS' | 'FAIL' | 'NOT-RUN';
	/** `-` for a test that never ran: there is nothing to be stale. */
	dirty: Dirty | '-';
	action: 'SKIP' | 'RERUN' | 'RUN';
	/** The dependencies that changed, as the test sees them (a symbol, a file, a spec). */
	via?: string[];
}

const keyOf = (d: Dep) => `${d.role}|${d.unit}`;

/**
 * `file`: the test's own file or spec, or something it uses or its spec refers to, changed itself. `link`: only
 * something those reach changed (a connection), or a related spec did. A dependency that appeared or disappeared counts
 * as itself changed (the test file or spec was edited to add or drop it).
 */
export function classify(stored: Dep[], now: Dep[]): { dirty: Dirty; via: string[] } {
	const current = new Map(now.map((d) => [keyOf(d), d]));
	const before = new Map(stored.map((d) => [keyOf(d), d]));
	const files = new Set<string>();
	const links = new Set<string>();
	const mark = (d: Dep, own: boolean) => (own && d.role !== 'related' ? files : links).add(d.unit);
	for (const [key, d] of before) {
		const c = current.get(key);
		if (!c) mark(d, true);
		else if (c.own !== d.own) mark(d, true);
		else if (c.closure !== d.closure) mark(d, false);
	}
	for (const [key, c] of current) if (!before.has(key)) mark(c, true);
	if (files.size) return { dirty: 'file', via: [...files].slice(0, 3) };
	if (links.size) return { dirty: 'link', via: [...links].slice(0, 3) };
	return { dirty: 'clean', via: [] };
}

export function rowFor(id: string, file: string, entry: Entry | undefined, now: Dep[] | undefined): Row {
	if (!entry) return { id, file, status: 'NOT-RUN', dirty: '-', action: 'RUN' };
	const { dirty, via } = classify(entry.deps, now ?? []);
	const status = entry.status === 'pass' ? 'PASS' : 'FAIL';
	const action = status === 'PASS' && dirty === 'clean' ? 'SKIP' : 'RERUN';
	return { id, file, status, dirty, action, ...(via.length ? { via } : {}) };
}

export function renderRows(rows: Row[]): string {
	const width = Math.max(2, ...rows.map((r) => r.id.length));
	const lines = rows.map(
		(r) =>
			`${r.id.padEnd(width)}  ${r.status.padEnd(7)}  ${r.dirty.padEnd(5)}  ${r.action.padEnd(5)}  ${r.file}${r.via ? `  via ${r.via.join(', ')}` : ''}`
	);
	const count = (a: Row['action']) => rows.filter((r) => r.action === a).length;
	const parts = (['SKIP', 'RERUN', 'RUN'] as const).filter(count).map((a) => `${count(a)} ${a}`);
	return [...lines, `${rows.length} in scope${parts.length ? `: ${parts.join(', ')}` : ''}`].join('\n');
}
