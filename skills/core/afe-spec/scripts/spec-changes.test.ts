#!/usr/bin/env node
// Symbol-level selection on throwaway git projects (node --test). The parser needs python3 with tree-sitter: where there
// is none those tests are skipped locally and fail in CI. The fallback tests run everywhere.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { loadProject } from './spec-core.ts';
import { selectTests, type Plan } from './spec-select.ts';

const hasTreeSitter = (() => {
	try {
		execFileSync('python3', ['-c', 'import tree_sitter, tree_sitter_typescript, tree_sitter_javascript, tree_sitter_python'], {
			stdio: 'ignore'
		});
		return true;
	} catch {
		return false;
	}
})();

const template = {
	specCode: { prefix: 'S', minDigits: 3 },
	types: { CORE: { dir: 'core', description: 'Core.' } },
	statuses: { implemented: { next: ['removed'] }, removed: { next: [], tombstone: true } },
	testCode: {
		prefix: 'T',
		minDigits: 3,
		kinds: {
			UNIT: { description: 'unit', roots: ['src'], suffix: '.test.ts', style: 'title' },
			PY: { description: 'python', roots: ['py'], suffix: '_test.py', style: 'name' }
		}
	},
	risk: { levels: ['high', 'normal'] },
	sections: [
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

/** A committed project of the given files; `edit` then changes the working tree. */
function project(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), 'afe-changes-'));
	dirs.push(root);
	put(root, 'specs/spec-template.json', JSON.stringify(template));
	for (const [file, text] of Object.entries(files)) put(root, file, text);
	const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
	git('init', '-q');
	git('config', 'user.email', 'test');
	git('config', 'user.name', 'test');
	git('add', '-A');
	git('commit', '-qm', 'base');
	return root;
}

const plan = (root: string, paths: string[]) => selectTests(loadProject(root), { paths, base: 'HEAD' });
const files = (p: Plan) => p.tests.map((t) => t.file);
const notes = (p: Plan) => p.notes.join('\n');

const use = (name: string, from: string) => `import { ${name} } from '${from}';\nit('T-UNIT-001 ${name}', () => ${name}());\n`;

const BARREL = {
	'src/x.ts': 'export function x() {\n\treturn 1;\n}\n',
	'src/y.ts': 'export function y() {\n\treturn 2;\n}\n',
	'src/index.ts': "export { x } from './x.ts';\nexport * from './y.ts';\n",
	'src/x.test.ts': use('x', './index.ts'),
	'src/y.test.ts': use('y', './index.ts')
};

const symbols = (name: string, fn: () => void) =>
	it(name, { skip: !hasTreeSitter && !process.env.CI ? 'python3 with tree-sitter not found' : false }, () => {
		assert.ok(hasTreeSitter, 'python3 with tree-sitter must be there in CI');
		fn();
	});

describe('symbol-level selection', () => {
	symbols('a barrel with two exports selects only the users of the one that changed', () => {
		const root = project(BARREL);
		put(root, 'src/y.ts', 'export function y() {\n\treturn 3;\n}\n');
		assert.deepEqual(files(plan(root, ['src/y.ts'])), ['src/y.test.ts']);
	});

	symbols('a change to a helper selects the users of the exported symbol that uses it, through another file', () => {
		const root = project({
			'src/a.ts': 'const helper = () => 1;\nexport const a = () => helper();\nexport const b = () => 2;\n',
			'src/mid.ts': "import { a, b } from './a.ts';\nexport const m = () => a();\nexport const n = () => b();\n",
			'src/m.test.ts': use('m', './mid.ts'),
			'src/n.test.ts': use('n', './mid.ts')
		});
		put(root, 'src/a.ts', 'const helper = () => 9;\nexport const a = () => helper();\nexport const b = () => 2;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/m.test.ts']);
	});

	symbols('comments and layout change no symbol', () => {
		const root = project(BARREL);
		put(root, 'src/y.ts', '// why\nexport function y() { return 2; }\n');
		const p = plan(root, ['src/y.ts']);
		assert.deepEqual(files(p), []);
		assert.match(notes(p), /no changed symbol/);
	});

	symbols('a removed symbol selects who imported it, an added one nobody else', () => {
		const root = project({
			'src/a.ts': 'export const a = () => 1;\nexport const b = () => 2;\n',
			'src/a.test.ts': use('a', './a.ts'),
			'src/b.test.ts': use('b', './a.ts')
		});
		put(root, 'src/a.ts', 'export const a = () => 1;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/b.test.ts']);
		put(root, 'src/a.ts', 'export const a = () => 1;\nexport const b = () => 2;\nexport const c = () => 3;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), []);
	});

	symbols('a changed import selects the users of what uses it', () => {
		const root = project({
			'src/one.ts': 'export const v = () => 1;\n',
			'src/two.ts': 'export const v = () => 2;\n',
			'src/a.ts': "import { v } from './one.ts';\nexport const a = () => v();\nexport const b = () => 0;\n",
			'src/a.test.ts': use('a', './a.ts'),
			'src/b.test.ts': use('b', './a.ts')
		});
		put(root, 'src/a.ts', "import { v } from './two.ts';\nexport const a = () => v();\nexport const b = () => 0;\n");
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/a.test.ts']);
	});

	symbols('a namespace import follows the member used', () => {
		const root = project({
			'src/a.ts': 'export const a = () => 1;\nexport const b = () => 2;\n',
			'src/a.test.ts': "import * as ns from './a.ts';\nit('T-UNIT-001 a', () => ns.a());\n",
			'src/b.test.ts': "import * as ns from './a.ts';\nit('T-UNIT-002 b', () => ns.b());\n"
		});
		put(root, 'src/a.ts', 'export const a = () => 1;\nexport const b = () => 3;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/b.test.ts']);
	});

	symbols('changed top-level code, side-effect imports and dynamic imports stay file-level', () => {
		const root = project({
			'src/a.ts': 'export const a = () => 1;\nexport const b = () => 2;\nglobalThis.x = 1;\n',
			'src/a.test.ts': use('a', './a.ts'),
			'src/effect.test.ts': "import './a.ts';\nit('T-UNIT-002 e', () => 1);\n",
			'src/dynamic.test.ts': "it('T-UNIT-003 d', async () => (await import('./a.ts')).a());\n"
		});
		put(root, 'src/a.ts', 'export const a = () => 1;\nexport const b = () => 3;\nglobalThis.x = 1;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/dynamic.test.ts', 'src/effect.test.ts']);
		put(root, 'src/a.ts', 'export const a = () => 1;\nexport const b = () => 2;\nglobalThis.x = 2;\n');
		assert.deepEqual(files(plan(root, ['src/a.ts'])), ['src/a.test.ts', 'src/dynamic.test.ts', 'src/effect.test.ts']);
	});

	symbols('a quoted path marks only the declaration that holds it', () => {
		const root = project({
			'src/main.ts': 'export const run = () => 1;\n',
			'src/paths.ts': "export const Main = './main.ts';\nexport const Other = 'x';\n",
			'src/main.test.ts': "import { Main } from './paths.ts';\nit('T-UNIT-001 m', () => spawn(Main));\n",
			'src/other.test.ts': "import { Other } from './paths.ts';\nit('T-UNIT-002 o', () => Other);\n"
		});
		put(root, 'src/main.ts', 'export const run = () => 2;\n');
		assert.deepEqual(files(plan(root, ['src/main.ts'])), ['src/main.test.ts']);
	});

	symbols('a svelte file is one unit, reached through the imports of its script', () => {
		const root = project({
			'src/x.ts': 'export const x = 1;\nexport const y = 2;\n',
			'src/C.svelte': '<script lang="ts">\n\timport { x } from \'./x.ts\';\n</script>\n<p>{x}</p>\n',
			'src/c.test.ts': "import C from './C.svelte';\nit('T-UNIT-001 c', () => C);\n"
		});
		put(root, 'src/x.ts', 'export const x = 1;\nexport const y = 3;\n');
		assert.deepEqual(files(plan(root, ['src/x.ts'])), []);
		put(root, 'src/x.ts', 'export const x = 5;\nexport const y = 2;\n');
		assert.deepEqual(files(plan(root, ['src/x.ts'])), ['src/c.test.ts']);
	});

	symbols('python: symbols follow imports', () => {
		const root = project({
			'py/pkg/__init__.py': '',
			'py/pkg/m.py': 'def _h():\n    return 1\n\n\ndef f():\n    return _h()\n\n\ndef g():\n    return 2\n',
			'py/f_test.py': 'from pkg.m import f\n\n\ndef test_t_py_001_f():\n    f()\n',
			'py/g_test.py': 'from pkg import m\n\n\ndef test_t_py_002_g():\n    m.g()\n'
		});
		put(root, 'py/pkg/m.py', 'def _h():\n    return 7\n\n\ndef f():\n    return _h()\n\n\ndef g():\n    return 2\n');
		assert.deepEqual(files(plan(root, ['py/pkg/m.py'])), ['py/f_test.py']);
	});

	symbols('a file that does not parse falls back to the file level, with the reason', () => {
		const root = project(BARREL);
		put(root, 'src/y.ts', 'export function y( {\n');
		const p = plan(root, ['src/y.ts']);
		assert.deepEqual(files(p), ['src/x.test.ts', 'src/y.test.ts']);
		assert.match(notes(p), /src\/y\.ts: file-level \(does not parse\)/);
	});

	symbols('the ripple names the specs covering affected files and their related specs', () => {
		const spec = (n: number, ref: string, related = '') =>
			`---\ncode: S-CORE-00${n}\ntitle: "t"\ntype: CORE\nstatus: implemented\nsummary: s\nrefs:\n  - ${ref}\nrelated:\n${related}tests:\n---\n`;
		const root = project({
			...BARREL,
			'specs/core/S-CORE-001.md': spec(1, 'src/y.test.ts', '  - S-CORE-002\n'),
			'specs/core/S-CORE-002.md': spec(2, 'docs/z.md')
		});
		put(root, 'src/y.ts', 'export function y() {\n\treturn 3;\n}\n');
		assert.match(notes(plan(root, ['src/y.ts'])), /ripple: specs covering affected files: S-CORE-001; related: S-CORE-002/);
	});
});

describe('fallback to the file level', () => {
	it('a file of an unknown language, and a path with no difference from the base', () => {
		const root = project({ ...BARREL, 'src/d.json': '{}\n', 'src/d.test.ts': "import d from './d.json';\nit('T-UNIT-001 d', () => d);\n" });
		put(root, 'src/d.json', '{"a":1}\n');
		assert.deepEqual(files(plan(root, ['src/d.json'])), ['src/d.test.ts']);
		const same = plan(root, ['src/y.ts']);
		assert.deepEqual(files(same), ['src/x.test.ts', 'src/y.test.ts']);
		assert.match(notes(same), /no difference from HEAD/);
	});

	it('without tree-sitter every file is file-level, and the note says to ask before installing', () => {
		const root = project(BARREL);
		put(root, 'src/y.ts', 'export function y() {\n\treturn 3;\n}\n');
		const shadow = mkdtempSync(join(tmpdir(), 'afe-shadow-'));
		dirs.push(shadow);
		put(shadow, 'tree_sitter.py', "raise ImportError('absent')\n");
		const before = process.env.PYTHONPATH;
		process.env.PYTHONPATH = shadow;
		try {
			const p = plan(root, ['src/y.ts']);
			assert.deepEqual(files(p), ['src/x.test.ts', 'src/y.test.ts']);
			assert.match(notes(p), /tree-sitter is not installed.*ask the user/i);
		} finally {
			if (before === undefined) delete process.env.PYTHONPATH;
			else process.env.PYTHONPATH = before;
		}
	});
});
