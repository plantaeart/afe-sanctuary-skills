#!/usr/bin/env node
// Tests of the ledger on throwaway git repositories (node --test). The ledger calls the afe-spec tool of the sibling skill.
// The symbol tests need the TypeScript compiler API (the project's own, or SPEC_TYPESCRIPT): skipped locally without it,
// failing in CI (CI must not pass a check that never ran).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { main } from './ledger.ts';

const TEMPLATE = {
	specCode: { prefix: 'S', minDigits: 3 },
	types: { CORE: { dir: 'core', description: 'Core.' } },
	statuses: {
		draft: { next: ['approved', 'removed'] },
		approved: { next: ['draft', 'implemented', 'removed'], coverage: true },
		implemented: { next: ['approved', 'removed'], coverage: true, testsExist: true },
		removed: { next: [], tombstone: true }
	},
	testCode: {
		prefix: 'T',
		minDigits: 3,
		kinds: {
			UNIT: { description: 'unit', roots: ['src'], suffix: '.test.ts', style: 'title' },
			PY: { description: 'python', roots: ['tests'], suffix: '.py', style: 'name' }
		}
	},
	risk: { levels: ['critical', 'high', 'normal'] },
	sections: [
		{ id: 'intent', heading: 'Intent', required: true, kind: 'text' },
		{ id: 'rules', heading: 'Rules', required: true, kind: 'items', prefix: 'R' },
		{ id: 'acceptance', heading: 'Acceptance', required: true, kind: 'items', prefix: 'A' }
	],
	frontmatter: { titleMax: 80, summaryMax: 140 },
	select: { hub: 1 }
};

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function put(root: string, file: string, text: string): void {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), text);
}

const spec = (n: number, refs: string[], tests: string[], related: string[] = []) =>
	[
		'---',
		`code: S-CORE-00${n}`,
		'title: "A capability"',
		'type: CORE',
		'status: approved',
		'summary: One line.',
		'refs:',
		...refs.map((r) => `  - ${r}`),
		'related:',
		...related.map((r) => `  - ${r}`),
		'tests:',
		...tests.map((t) => `  - ${t}`),
		'---',
		'',
		'## Intent',
		'',
		'Why.',
		'',
		'## Rules',
		'',
		'- R1 When x, the system shall y.',
		'',
		'## Acceptance',
		'',
		`- A1 (R1) Given a, When b, Then c. [${tests.join(', ')}]`,
		''
	].join('\n');

const LIB = 'export function foo() {\n  return 1;\n}\nexport function bar() {\n  return 2;\n}\n';

/** The identity git insists on, without a literal address in the source. */
const identity = {
	GIT_AUTHOR_NAME: 'ledger test',
	GIT_COMMITTER_NAME: 'ledger test',
	GIT_AUTHOR_EMAIL: ['ledger', 'example.invalid'].join('@'),
	GIT_COMMITTER_EMAIL: ['ledger', 'example.invalid'].join('@')
};
const git = (root: string, ...args: string[]) =>
	execFileSync('git', args, { cwd: root, env: { ...process.env, ...identity }, stdio: 'pipe' });

/**
 * A git repository on `main`: src/lib.ts (foo, bar), three tests (001 uses foo, 002 uses bar, 003 uses nothing), one spec
 * naming them with `docs/rules.md` as its ref, `.afe/` ignored.
 */
function repo(extra: Record<string, string> = {}, ignore = true): string {
	const root = mkdtempSync(join(tmpdir(), 'afe-ledger-'));
	dirs.push(root);
	git(root, 'init', '-q', '-b', 'main');
	if (ignore) put(root, '.gitignore', '.afe/\n');
	put(root, 'specs/spec-template.json', JSON.stringify(TEMPLATE));
	put(root, 'docs/rules.md', 'rules\n');
	put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003']));
	put(root, 'src/lib.ts', LIB);
	put(root, 'src/t1.test.ts', "import { foo } from './lib.ts';\nit('T-UNIT-001 foo', () => foo());\n");
	put(root, 'src/t2.test.ts', "import { bar } from './lib.ts';\nit('T-UNIT-002 bar', () => bar());\n");
	put(root, 'src/t3.test.ts', "it('T-UNIT-003 alone', () => 1);\n");
	for (const [file, text] of Object.entries(extra)) put(root, file, text);
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'base');
	return root;
}

interface Row {
	id: string;
	status: string;
	dirty: string;
	action: string;
	via?: string[];
}
interface Status {
	precision: string;
	rows: Row[];
	notes: string[];
}

function run(root: string, ...args: string[]): { code: number; out: string } {
	const lines: string[] = [];
	const log = console.log;
	const err = console.error;
	console.log = (s = '') => void lines.push(String(s));
	console.error = (s = '') => void lines.push(String(s));
	try {
		return { code: main(['--root', root, ...args]), out: lines.join('\n') };
	} finally {
		console.log = log;
		console.error = err;
	}
}

/** `status --json` for the given paths, in whole-file precision unless `symbols`. */
function status(root: string, paths: string[], symbols = false, session = 'x'): { code: number } & Status {
	const { code, out } = run(root, 'status', '--json', '--session', session, '--paths', paths.join(','), ...(symbols ? [] : ['--files']));
	return { code, ...(JSON.parse(out) as Status) };
}
const act = (s: Status) => Object.fromEntries(s.rows.map((r) => [r.id, `${r.status}/${r.dirty}/${r.action}`]));
const record = (root: string, id: string, result: string, symbols = false, session = 'x') =>
	run(root, 'record', id, result, '--session', session, ...(symbols ? [] : ['--files']));

const hasTs = () => !!process.env.SPEC_TYPESCRIPT;
const symbolTest = (name: string, body: () => void) =>
	it(name, { skip: !hasTs() && !process.env.CI ? 'TypeScript not found (set SPEC_TYPESCRIPT)' : false }, () => {
		assert.ok(hasTs(), 'SPEC_TYPESCRIPT must be set in CI');
		body();
	});

describe('what is in scope, and what to do about it', () => {
	it('a test that reaches a changed file is NOT-RUN until recorded; the others are out of scope', () => {
		const s = status(repo(), ['src/lib.ts']);
		assert.deepEqual(act(s), { 'T-UNIT-001': 'NOT-RUN/-/RUN', 'T-UNIT-002': 'NOT-RUN/-/RUN' });
		assert.equal(s.code, 1);
	});

	it('PASS and clean means SKIP, and all SKIP exits 0', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		record(root, 'T-UNIT-002', 'pass');
		const s = status(root, ['src/lib.ts']);
		assert.deepEqual(act(s), { 'T-UNIT-001': 'PASS/clean/SKIP', 'T-UNIT-002': 'PASS/clean/SKIP' });
		assert.equal(s.code, 0);
	});

	it('FAIL means RERUN even when nothing changed', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'fail');
		record(root, 'T-UNIT-002', 'pass');
		const s = status(root, ['src/lib.ts']);
		assert.equal(act(s)['T-UNIT-001'], 'FAIL/clean/RERUN');
		assert.equal(s.code, 1);
	});

	it('a pass stays valid across a commit: it is the content that counts, not git', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		record(root, 'T-UNIT-002', 'pass');
		put(root, 'src/unrelated.md', 'x\n');
		git(root, 'add', '-A');
		git(root, 'commit', '-q', '-m', 'more');
		assert.equal(status(root, ['src/lib.ts']).code, 0);
	});

	it('without --paths the scope is what git says changed since main, committed or not', () => {
		const root = repo();
		put(root, 'src/lib.ts', LIB.replace('return 1;', 'return 11;'));
		const { out } = run(root, 'status', '--json', '--session', 'x', '--files');
		assert.deepEqual(Object.keys(act(JSON.parse(out))), ['T-UNIT-001', 'T-UNIT-002']);
	});

	it('a recorded test stays in scope after its change is committed', () => {
		const root = repo();
		put(root, 'src/lib.ts', LIB.replace('return 1;', 'return 11;'));
		record(root, 'T-UNIT-001', 'pass');
		git(root, 'add', '-A');
		git(root, 'commit', '-q', '-m', 'edit');
		const { out } = run(root, 'status', '--json', '--session', 'x', '--files', '--paths', 'docs/other.md');
		assert.ok(act(JSON.parse(out))['T-UNIT-001']);
	});
});

describe('dirty: a file, or a connection', () => {
	it('editing a file the test uses makes it dirty `file`, and a pass recorded again makes it clean', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		put(root, 'src/lib.ts', LIB.replace('return 1;', 'return 11;'));
		const dirty = status(root, ['src/lib.ts']);
		assert.equal(act(dirty)['T-UNIT-001'], 'PASS/file/RERUN');
		assert.deepEqual(dirty.rows.find((r) => r.id === 'T-UNIT-001')!.via, ['src/lib.ts']);
		record(root, 'T-UNIT-001', 'pass');
		assert.equal(act(status(root, ['src/lib.ts']))['T-UNIT-001'], 'PASS/clean/SKIP');
	});

	it('editing the test file, or its spec, is dirty `file`', () => {
		const root = repo();
		record(root, 'T-UNIT-003', 'pass');
		put(root, 'src/t3.test.ts', "it('T-UNIT-003 alone', () => 2);\n");
		assert.equal(act(status(root, ['src/t3.test.ts']))['T-UNIT-003'], 'PASS/file/RERUN');
		record(root, 'T-UNIT-003', 'pass');
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003']).replace('When x', 'When z'));
		assert.equal(act(status(root, ['src/t3.test.ts']))['T-UNIT-003'], 'PASS/file/RERUN');
	});

	it('a file reached only through another file the test uses is a connection: dirty `link`, with the chain', () => {
		const root = repo({
			'src/mid.ts': "import { foo } from './lib.ts';\nexport const mid = () => foo() + 1;\n",
			'src/t4.test.ts': "import { mid } from './mid.ts';\nit('T-UNIT-004 mid', () => mid());\n"
		});
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003', 'T-UNIT-004']));
		record(root, 'T-UNIT-004', 'pass');
		put(root, 'src/lib.ts', LIB.replace('return 1;', 'return 11;'));
		const s = status(root, ['src/lib.ts']);
		const row = s.rows.find((r) => r.id === 'T-UNIT-004')!;
		assert.equal(`${row.status}/${row.dirty}/${row.action}`, 'PASS/link/RERUN');
		assert.deepEqual(row.via, ['src/mid.ts']);
	});

	it('the files and refs of a related spec are connections too', () => {
		const root = repo({ 'docs/other.md': 'other\n' });
		put(root, 'specs/core/S-CORE-002.md', spec(2, ['docs/other.md'], ['T-UNIT-009']));
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003'], ['S-CORE-002']));
		record(root, 'T-UNIT-003', 'pass');
		assert.equal(act(status(root, ['src/t3.test.ts']))['T-UNIT-003'], 'PASS/clean/SKIP');
		put(root, 'docs/other.md', 'changed\n');
		assert.equal(act(status(root, ['src/t3.test.ts']))['T-UNIT-003'], 'PASS/link/RERUN');
	});

	it('a deleted dependency makes the test dirty', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		rmSync(join(root, 'docs/rules.md'));
		assert.equal(act(status(root, ['src/lib.ts']))['T-UNIT-001'], 'PASS/file/RERUN');
	});

	it('a recorded test that no longer exists is dropped with a note, not run', () => {
		const root = repo();
		record(root, 'T-UNIT-003', 'pass');
		rmSync(join(root, 'src/t3.test.ts'));
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002']));
		const s = status(root, ['src/lib.ts']);
		assert.equal(s.rows.some((r) => r.id === 'T-UNIT-003'), false);
		assert.match(s.notes.join('\n'), /T-UNIT-003/);
	});

	symbolTest('your example: File 1 changes a method, File 2 uses it (link); a method nobody uses changes nothing', () => {
		const root = repo({
			'src/file2.ts': "import { foo } from './lib.ts';\nexport function baz() {\n  return foo() + 1;\n}\n",
			'src/t5.test.ts': "import { baz } from './file2.ts';\nit('T-UNIT-005 baz', () => baz());\n"
		});
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003', 'T-UNIT-005']));
		for (const id of ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-005']) record(root, id, 'pass', true);
		put(root, 'src/lib.ts', LIB.replace('return 2;', 'return 22;')); // bar changes
		const afterBar = status(root, ['src/lib.ts'], true);
		assert.equal(afterBar.precision, 'symbol');
		assert.deepEqual(act(afterBar), {
			'T-UNIT-001': 'PASS/clean/SKIP',
			'T-UNIT-002': 'PASS/file/RERUN',
			'T-UNIT-005': 'PASS/clean/SKIP'
		});
		put(root, 'src/lib.ts', LIB.replace('return 1;', 'return 11;')); // foo changes too
		const afterFoo = status(root, ['src/lib.ts'], true);
		assert.equal(act(afterFoo)['T-UNIT-001'], 'PASS/file/RERUN');
		assert.equal(act(afterFoo)['T-UNIT-005'], 'PASS/link/RERUN');
		assert.deepEqual(afterFoo.rows.find((r) => r.id === 'T-UNIT-005')!.via, ['src/file2.ts#baz']);
	});
});

describe('recording results from a runner', () => {
	const junit = (cases: string) => `<?xml version="1.0"?>\n<testsuites><testsuite name="s">${cases}</testsuite></testsuites>\n`;

	it('ingest reads JUnit: pass, fail, a name-style code with underscores, a skipped test, an unknown code', () => {
		const root = repo({ 'tests/test_py.py': 'def test_t_py_001_works():\n    assert True\n' });
		put(root, 'specs/core/S-CORE-001.md', spec(1, ['docs/rules.md'], ['T-UNIT-001', 'T-UNIT-002', 'T-UNIT-003', 'T-PY-001']));
		const file = join(root, 'junit.xml');
		writeFileSync(
			file,
			junit(
				'<testcase classname="a" name="T-UNIT-001 foo"/>' +
					'<testcase classname="a" name="T-UNIT-002 bar"><failure message="boom"/></testcase>' +
					'<testcase classname="py" name="test_t_py_001_works"/>' +
					'<testcase classname="a" name="T-UNIT-003 alone"><skipped/></testcase>' +
					'<testcase classname="a" name="T-UNIT-999 nobody has this"/>'
			)
		);
		const { out } = run(root, 'ingest', file, '--session', 'x', '--files');
		assert.match(out, /T-UNIT-999/);
		const s = status(root, ['src/lib.ts', 'tests/test_py.py']);
		assert.deepEqual(act(s), {
			'T-PY-001': 'PASS/clean/SKIP',
			'T-UNIT-001': 'PASS/clean/SKIP',
			'T-UNIT-002': 'FAIL/clean/RERUN'
		});
	});

	it('a test that ran in two browsers fails if either failed', () => {
		const root = repo();
		const file = join(root, 'junit.xml');
		writeFileSync(file, junit('<testcase classname="chromium" name="T-UNIT-001 foo"/><testcase classname="firefox" name="T-UNIT-001 foo"><failure/></testcase>'));
		run(root, 'ingest', file, '--session', 'x', '--files');
		assert.equal(act(status(root, ['src/lib.ts']))['T-UNIT-001'], 'FAIL/clean/RERUN');
	});

	it('ingest reads the vitest JSON report and the Playwright JSON report', () => {
		const root = repo();
		const vitest = join(root, 'vitest.json');
		writeFileSync(
			vitest,
			JSON.stringify({
				testResults: [
					{
						name: 'src/t1.test.ts',
						assertionResults: [
							{ fullName: 'T-UNIT-001 foo', status: 'passed' },
							{ fullName: 'T-UNIT-002 bar', status: 'failed' }
						]
					}
				]
			})
		);
		run(root, 'ingest', vitest, '--session', 'x', '--files');
		assert.deepEqual(act(status(root, ['src/lib.ts'])), {
			'T-UNIT-001': 'PASS/clean/SKIP',
			'T-UNIT-002': 'FAIL/clean/RERUN'
		});
		const pw = join(root, 'pw.json');
		writeFileSync(
			pw,
			JSON.stringify({
				suites: [
					{
						title: 'file',
						suites: [
							{
								title: 'group',
								specs: [
									{ title: 'T-UNIT-002 bar', tests: [{ results: [{ status: 'passed' }] }] }
								]
							}
						]
					}
				]
			})
		);
		run(root, 'ingest', pw, '--session', 'x', '--files');
		assert.equal(act(status(root, ['src/lib.ts']))['T-UNIT-002'], 'PASS/clean/SKIP');
	});

	it('todo prints only the tests to run, in the form the runner takes', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		const todo = (runner: string) =>
			run(root, 'todo', '--runner', runner, '--session', 'x', '--paths', 'src/lib.ts', '--files').out;
		assert.equal(todo('ids'), 'T-UNIT-002');
		assert.equal(todo('vitest'), "src/t2.test.ts -t '(?:T-UNIT-002)(?!\\d)'");
		assert.equal(todo('playwright'), "src/t2.test.ts -g '(?:T-UNIT-002)(?!\\d)'");
		assert.equal(todo('pytest'), "-k 't_unit_002'");
		record(root, 'T-UNIT-002', 'pass');
		assert.equal(todo('ids'), '');
	});

	it('todo names the files and every code of the test files to run, so 14 never matches 140', () => {
		const root = repo();
		const out = run(root, 'todo', '--runner', 'vitest', '--session', 'x', '--paths', 'src/lib.ts', '--files').out;
		assert.equal(out, "src/t1.test.ts src/t2.test.ts -t '(?:T-UNIT-001|T-UNIT-002)(?!\\d)'");
	});
});

describe('sessions', () => {
	it('keeps one folder per session, under a gitignored folder; reset removes one or all', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass', false, 'one');
		record(root, 'T-UNIT-001', 'pass', false, 'two');
		const base = join(root, '.afe/test-reports');
		assert.deepEqual(readdirSync(base).sort(), ['one', 'two']);
		assert.match(run(root, 'sessions').out, /one[\s\S]*two/);
		run(root, 'reset', 'one');
		assert.deepEqual(readdirSync(base), ['two']);
		run(root, 'reset', '--all');
		assert.equal(existsSync(base), false);
	});

	it('sessions are independent, and the default session is the branch', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass', false, 'one');
		assert.equal(act(status(root, ['src/lib.ts'], false, 'two'))['T-UNIT-001'], 'NOT-RUN/-/RUN');
		git(root, 'switch', '-q', '-c', 'feat/a-branch');
		run(root, 'record', 'T-UNIT-001', 'pass', '--files');
		assert.ok(existsSync(join(root, '.afe/test-reports/feat-a-branch/report.json')));
	});

	it('refuses to write a report where the report folder is not ignored by git', () => {
		const root = repo({}, false);
		const { code, out } = record(root, 'T-UNIT-001', 'pass');
		assert.equal(code, 2);
		assert.match(out, /\.afe\/ to \.gitignore/);
		assert.equal(existsSync(join(root, '.afe')), false);
	});
});

describe('usage', () => {
	it('exits 2 on a missing argument, an unknown command or result, and an unknown test code', () => {
		const root = repo();
		assert.equal(run(root, 'record', 'T-UNIT-001').code, 2);
		assert.equal(run(root, 'record', 'T-UNIT-001', 'maybe', '--files').code, 2);
		assert.equal(run(root, 'record', 'T-UNIT-777', 'pass', '--files').code, 2);
		assert.equal(run(root, 'nope').code, 2);
		assert.equal(run(root, 'status', '--paths', 'src/lib.ts', '--files', '--session', 'x').code, 1);
	});

	it('the human table names the test, its state and the action', () => {
		const root = repo();
		record(root, 'T-UNIT-001', 'pass');
		const { out } = run(root, 'status', '--paths', 'src/lib.ts', '--files', '--session', 'x');
		assert.match(out, /T-UNIT-001\s+PASS\s+clean\s+SKIP\s+src\/t1\.test\.ts/);
		assert.match(out, /T-UNIT-002\s+NOT-RUN\s+-\s+RUN/);
		assert.match(out, /2 in scope: 1 SKIP, 1 RUN/);
	});
});
