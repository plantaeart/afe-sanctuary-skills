#!/usr/bin/env node
// The test ledger: which tests passed, which failed, and which passed results are stale because a file they depend on
// changed (the test's own file, or a connection). `node ledger.ts [--root <project>] <command>`; plain node with type
// stripping, no dependency. It needs the afe-spec skill installed next to it (spec codes, the dependency fingerprints).
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codes as codeDefs, changedSince, plan, units } from './ledger-spec.ts';
import { codesIn, parseReport, unknownCodes, type Format, type Outcome } from './ledger-ingest.ts';
import { rowFor, renderRows, type Row } from './ledger-status.ts';
import { listSessions, loadReport, resetSessions, saveReport, sessionName, type Report } from './ledger-store.ts';

const USAGE = `usage: node ledger.ts [--root <project>] [--session <name>] [--files] <command>
  status [--json] [--paths a,b] [--base <ref>]   per test in scope: PASS|FAIL|NOT-RUN, dirty clean|file|link, action SKIP|RERUN|RUN
                                    scope = tests reaching what changed since the merge-base with <ref> (default main),
                                    plus every test already in the session; exit 0 only when every test is SKIP
  todo [--runner ids|vitest|jest|playwright|pytest] [--paths a,b] [--base <ref>]
                                    what to run (RERUN and RUN tests) in the runner's own filter form
  record <T-code> pass|fail         record a result by hand, with the fingerprints of what the test depends on now
  ingest <report> [--format junit|vitest|playwright]   record every test code a runner report names
  sessions                          list the sessions
  reset <session> | --all           delete one session folder, or every one
  --files                           whole-file precision even when the project's TypeScript is found`;

const RESULTS: Record<string, 'pass' | 'fail'> = { pass: 'pass', fail: 'fail' };

interface Args {
	rest: string[];
	flag(name: string): boolean;
	option(name: string): string | undefined;
}
function parse(argv: string[]): Args {
	const rest = [...argv];
	return {
		rest,
		flag(name) {
			const at = rest.indexOf(name);
			if (at >= 0) rest.splice(at, 1);
			return at >= 0;
		},
		option(name) {
			const at = rest.indexOf(name);
			return at < 0 ? undefined : rest.splice(at, 2)[1];
		}
	};
}

interface Status {
	precision: string;
	rows: Row[];
	notes: string[];
}

/** The rows of every test in scope. `paths` replace git's changed files. */
function compute(root: string, report: Report, paths: string[] | undefined, base: string | undefined, files: boolean): Status {
	const changed = paths ?? changedSince(root, base);
	const selected = changed.length ? plan(root, changed) : { tests: [], notes: [] };
	const ids = [...new Set([...selected.tests.flatMap((t) => t.codes), ...Object.keys(report.tests)])].sort();
	const now = ids.length ? units(root, ids, files) : { precision: files ? 'file' : 'symbol', tests: {}, missing: [] };
	const notes = selected.notes.filter((n) => n.includes('only typecheck and lint cover'));
	const gone = now.missing.filter((id) => report.tests[id]);
	if (gone.length) notes.push(`${gone.join(', ')} no longer exist${gone.length === 1 ? 's' : ''}: ignored (a new session forgets them)`);
	const rows = ids
		.filter((id) => now.tests[id])
		.map((id) => rowFor(id, now.tests[id]!.file, report.tests[id], now.tests[id]!.deps));
	return { precision: now.precision, rows, notes };
}

const pathsOf = (args: Args) => args.option('--paths')?.split(',').filter(Boolean);

/** The codes to run, grouped by what each runner takes. */
function filterFor(runner: string, rows: Row[]): string {
	const ids = rows.map((r) => r.id);
	if (!ids.length || runner === 'ids') return ids.join(' ');
	const files = [...new Set(rows.map((r) => r.file))].sort().join(' ');
	const pattern = `'(?:${ids.join('|')})(?!\\d)'`;
	if (runner === 'vitest' || runner === 'jest') return `${files} -t ${pattern}`;
	if (runner === 'playwright') return `${files} -g ${pattern}`;
	if (runner === 'pytest') return `-k '${ids.map((i) => i.toLowerCase().replaceAll('-', '_')).join(' or ')}'`;
	throw new Error(`unknown runner ${runner} (ids, vitest, jest, playwright, pytest)`);
}

/** The command line: returns the exit code (0 all done, 1 work left, 2 usage or a refused command). */
export function main(argv: string[]): number {
	const args = parse(argv);
	const root = resolve(args.option('--root') ?? '.');
	const sessionFlag = args.option('--session');
	const files = args.flag('--files');
	try {
		switch (args.rest[0]) {
			case 'status': {
				args.rest.shift();
				const json = args.flag('--json');
				const paths = pathsOf(args);
				const base = args.option('--base');
				const session = sessionName(root, sessionFlag);
				const s = compute(root, loadReport(root, session), paths, base, files);
				console.log(
					json
						? JSON.stringify(s, null, 2)
						: [renderRows(s.rows), `precision: ${s.precision}`, ...s.notes.map((n) => `- ${n}`)].join('\n')
				);
				return s.rows.every((r) => r.action === 'SKIP') ? 0 : 1;
			}
			case 'todo': {
				args.rest.shift();
				const runner = args.option('--runner') ?? 'ids';
				const paths = pathsOf(args);
				const base = args.option('--base');
				const session = sessionName(root, sessionFlag);
				const s = compute(root, loadReport(root, session), paths, base, files);
				console.log(filterFor(runner, s.rows.filter((r) => r.action !== 'SKIP')));
				return 0;
			}
			case 'record': {
				const [, id, result] = args.rest;
				if (!id || !result || !RESULTS[result]) throw new Error(USAGE);
				const session = sessionName(root, sessionFlag);
				const report = loadReport(root, session);
				store(root, report, [[id, RESULTS[result]!]], files);
				saveReport(root, session, report);
				console.log(`${id} ${result}`);
				return 0;
			}
			case 'ingest': {
				const [, file] = args.rest;
				if (!file) throw new Error(USAGE);
				const format = args.option('--format') as Format | undefined;
				const cases = parseReport(readFileSync(resolve(root, file), 'utf8'), format);
				const known = new Set(codeDefs(root).map((c) => c.code));
				const outcomes = new Map<string, Outcome>();
				for (const c of cases)
					for (const code of codesIn(c.title, known)) {
						const prior = outcomes.get(code);
						if (c.outcome === 'fail' || (c.outcome === 'pass' && prior !== 'fail')) outcomes.set(code, c.outcome);
						else if (!prior) outcomes.set(code, c.outcome);
					}
				const results = [...outcomes].filter(([, o]) => o !== 'skip') as [string, 'pass' | 'fail'][];
				const session = sessionName(root, sessionFlag);
				const report = loadReport(root, session);
				store(root, report, results, files);
				saveReport(root, session, report);
				const orphan = unknownCodes(cases.map((c) => c.title), known);
				const count = (r: string) => results.filter(([, o]) => o === r).length;
				console.log(`recorded ${count('pass')} pass, ${count('fail')} fail in session ${session}`);
				if (orphan.length) console.log(`not recorded, no test defines: ${orphan.join(', ')}`);
				return 0;
			}
			case 'sessions': {
				const all = listSessions(root);
				console.log(all.length ? all.map((s) => `${s.name}  ${s.tests} test(s)`).join('\n') : 'no session');
				return 0;
			}
			case 'reset': {
				args.rest.shift();
				const everything = args.flag('--all');
				const [name] = args.rest;
				if (!everything && !name) throw new Error(USAGE);
				const gone = resetSessions(root, everything ? undefined : name);
				console.log(gone.length ? `deleted: ${gone.join(', ')}` : 'nothing to delete');
				return 0;
			}
			default:
				console.log(USAGE);
				return args.rest[0] ? 2 : 0;
		}
	} catch (e) {
		console.error(`FAIL: ${e instanceof Error ? e.message : e}`);
		return 2;
	}
}

/** Records results with the fingerprints of what each test depends on right now. */
function store(root: string, report: Report, results: [string, 'pass' | 'fail'][], files: boolean): void {
	if (!results.length) return;
	const now = units(root, results.map(([id]) => id), files);
	const unknown = results.map(([id]) => id).filter((id) => !now.tests[id]);
	if (unknown.length) throw new Error(`no test defines ${unknown.join(', ')}`);
	const at = new Date().toISOString();
	for (const [id, status] of results) report.tests[id] = { status, at, file: now.tests[id]!.file, deps: now.tests[id]!.deps };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
	process.exitCode = main(process.argv.slice(2));
