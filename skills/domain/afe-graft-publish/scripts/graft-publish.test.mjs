#!/usr/bin/env node
// Tests for the afe-graft-publish scripts, on throwaway git repos. Fake secrets are built at run time.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = (name) => join(here, name);
const ident = ['t', 'example.test'].join('@');
const fakeToken = 'ghp_' + 'Ab1'.repeat(12);

function sh(cmd, args, cwd) {
	const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
	return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}
const git = (cwd, ...args) => sh('git', ['-c', 'user.name=t', '-c', `user.email=${ident}`, ...args], cwd);
const run = (name, cwd, ...args) => sh('bash', [script(name), ...args], cwd);

function repo(files = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'graft-publish-'));
	git(dir, 'init', '-q', '-b', 'main');
	write(dir, { '.gitignore': '.env\n', 'README.md': '# demo\n', ...files });
	git(dir, 'add', '-A');
	git(dir, 'commit', '-q', '-m', 'init');
	return dir;
}
function write(dir, files) {
	for (const [name, body] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, name)), { recursive: true });
		writeFileSync(join(dir, name), body);
	}
}
const commit = (dir, msg) => {
	git(dir, 'add', '-A');
	git(dir, 'commit', '-q', '-m', msg);
};
const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

test('scan: a clean repo passes', () => {
	const dir = repo();
	const r = run('scan-sensitive.sh', dir);
	assert.equal(r.code, 0, r.out);
	assert.match(r.out, /0 blocking/);
	cleanup(dir);
});

test('scan: a token in a tracked file blocks and is never printed', () => {
	const dir = repo({ 'src/app.ts': `const k = "${fakeToken}";\n` });
	const r = run('scan-sensitive.sh', dir);
	assert.equal(r.code, 1);
	assert.match(r.out, /BLOCK.*src\/app\.ts:1/);
	assert.ok(!r.out.includes(fakeToken));
	cleanup(dir);
});

test('scan: a tracked .env blocks, an .env.example does not', () => {
	const dir = repo({ '.env.example': 'KEY=\n' });
	assert.equal(run('scan-sensitive.sh', dir).code, 0);
	write(dir, { '.env': 'KEY=1\n' });
	git(dir, 'add', '-f', '.env');
	commit(dir, 'env');
	const r = run('scan-sensitive.sh', dir);
	assert.equal(r.code, 1);
	assert.match(r.out, /BLOCK.*\.env/);
	cleanup(dir);
});

test('scan: a secret removed from the tree still blocks through history', () => {
	const dir = repo({ 'config.json': `{"token": "${fakeToken}"}\n` });
	write(dir, { 'config.json': '{}\n' });
	commit(dir, 'remove');
	const r = run('scan-sensitive.sh', dir);
	assert.equal(r.code, 1);
	assert.match(r.out, /in \d+ commit/);
	cleanup(dir);
});

test('scan: a local path only warns, and --strict fails on it', () => {
	const dir = repo({ 'notes.md': `see ${['', 'home', 'someone', 'project'].join('/')}\n` });
	const lax = run('scan-sensitive.sh', dir);
	assert.equal(lax.code, 0);
	assert.match(lax.out, /WARN.*notes\.md/);
	assert.equal(run('scan-sensitive.sh', dir, '--strict').code, 1);
	cleanup(dir);
});

test('scan: not a git repo is an error', () => {
	const dir = mkdtempSync(join(tmpdir(), 'graft-publish-'));
	assert.equal(run('scan-sensitive.sh', dir).code, 2);
	cleanup(dir);
});

test('ci-init: flake plus justfile recipes run in the Nix shell, and the check names are printed', () => {
	const dir = repo({ 'flake.nix': '{}\n', justfile: 'lint:\n    true\n\ntest *args:\n    true\n' });
	const r = run('ci-init.sh', dir);
	assert.equal(r.code, 0, r.out);
	const ci = readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8');
	assert.match(ci, /run: nix develop -c just lint/);
	assert.match(ci, /run: nix develop -c just test/);
	assert.ok(!ci.includes('just typecheck'));
	assert.match(r.out, /required check names: check$/m);
	for (const f of ['LICENSE', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', '.github/pull_request_template.md']) {
		assert.ok(existsSync(join(dir, f)), f);
	}
	cleanup(dir);
});

test('ci-init: package.json scripts with bun and no flake', () => {
	const dir = repo({ 'package.json': '{"scripts": {"lint": "x", "test": "y"}}\n', 'bun.lock': '' });
	assert.equal(run('ci-init.sh', dir).code, 0);
	const ci = readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8');
	assert.match(ci, /oven-sh\/setup-bun@[0-9a-f]{40}/);
	assert.match(ci, /run: bun install --frozen-lockfile/);
	assert.match(ci, /run: bun run lint/);
	assert.ok(!ci.includes('nix'));
	cleanup(dir);
});

test('ci-init: every action is pinned, a skills folder adds lint-skills', () => {
	const dir = repo({
		'flake.nix': '{}\n',
		justfile: 'check:\n    true\n',
		'.agents/skills/afe-ci-check/scripts/validate-skills.sh': '#!/bin/sh\n'
	});
	assert.equal(run('ci-init.sh', dir).code, 0);
	const ci = readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8');
	for (const line of ci.split('\n').filter((l) => /uses:/.test(l))) assert.match(line, /@[0-9a-f]{40} # v/);
	assert.match(ci, /lint-skills:/);
	assert.match(ci, /skill-check@\d+\.\d+\.\d+/); // the validator downloads nothing: CI installs it, pinned
	assert.match(ci, /nix develop -c just check/);
	cleanup(dir);
});

test('ci-init: skills without the validator get a note and no lint-skills job', () => {
	const dir = repo({ 'flake.nix': '{}\n', justfile: 'lint:\n    true\n', '.agents/skills/x/SKILL.md': '---\n---\n' });
	const r = run('ci-init.sh', dir);
	assert.match(r.out, /no lint-skills job/);
	assert.ok(!readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8').includes('lint-skills'));
	cleanup(dir);
});

test('ci-init: never overwrites, and --dry-run writes nothing', () => {
	const dir = repo({ 'flake.nix': '{}\n', justfile: 'lint:\n    true\n' });
	const dry = run('ci-init.sh', dir, '--dry-run');
	assert.equal(dry.code, 0);
	assert.ok(!existsSync(join(dir, '.github')));
	run('ci-init.sh', dir);
	writeFileSync(join(dir, 'LICENSE'), 'mine\n');
	const again = run('ci-init.sh', dir);
	assert.match(again.out, /skip\s+LICENSE/);
	assert.equal(readFileSync(join(dir, 'LICENSE'), 'utf8'), 'mine\n');
	cleanup(dir);
});

test('ci-init: nothing to run is an error', () => {
	const dir = repo();
	const r = run('ci-init.sh', dir);
	assert.equal(r.code, 3);
	assert.ok(!existsSync(join(dir, '.github')));
	cleanup(dir);
});

test('check-ready: a bare repo misses things, a generated one passes', () => {
	const dir = repo({ 'flake.nix': '{}\n', justfile: 'lint:\n    true\n' });
	const bare = run('check-ready.sh', dir);
	assert.equal(bare.code, 1);
	assert.match(bare.out, /MISS.*LICENSE/);
	assert.match(bare.out, /afe-logo-creator/);
	run('ci-init.sh', dir);
	const ready = run('check-ready.sh', dir);
	assert.equal(ready.code, 0, ready.out);
	cleanup(dir);
});

test('check-ready: an unpinned action, a bad logo and a script without a shebang are caught', () => {
	const dir = repo({
		LICENSE: 'x\n',
		'.github/workflows/ci.yml': 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n',
		'assets/logo.svg': '<svg><script>1</script></svg>',
		'.agents/skills/x/scripts/run.sh': 'echo hi\n'
	});
	chmodSync(join(dir, '.agents/skills/x/scripts/run.sh'), 0o755);
	const r = run('check-ready.sh', dir);
	assert.equal(r.code, 1);
	assert.match(r.out, /not pinned/);
	assert.match(r.out, /not a plain SVG/);
	assert.match(r.out, /lack a shebang/);
	cleanup(dir);
});

test('publish-plan: repo from origin, checks from the workflow, valid ruleset JSON, no command is run', () => {
	const dir = repo({
		'.github/workflows/ci.yml':
			'name: CI\njobs:\n  check:\n    runs-on: x\n  lint-skills:\n    name: skills\n    runs-on: x\n'
	});
	git(dir, 'remote', 'add', 'origin', 'https://github.com/someone/demo.git');
	const r = run('publish-plan.sh', dir);
	assert.equal(r.code, 0, r.out);
	assert.match(r.out, /gh repo edit someone\/demo --visibility public/);
	const json = r.out.match(/rulesets --input - <<'JSON'\n([\s\S]*?)\nJSON/)[1];
	const ruleset = JSON.parse(json);
	assert.deepEqual(
		ruleset.rules.find((x) => x.type === 'required_status_checks').parameters.required_status_checks,
		[{ context: 'check' }, { context: 'skills' }]
	);
	assert.deepEqual(ruleset.rules.find((x) => x.type === 'pull_request').parameters.allowed_merge_methods, ['squash', 'rebase']);
	assert.equal(ruleset.bypass_actors.length, 0);
	// the last check only reads: it must not commit, push or throw away the user's work
	assert.match(r.out, /gh api repos\/someone\/demo\/rules\/branches\/main/);
	assert.doesNotMatch(r.out, /git (commit|push|reset)/);
	cleanup(dir);
});

test('publish-plan: --back-to-private, a missing origin and a missing workflow', () => {
	const dir = repo();
	assert.equal(run('publish-plan.sh', dir).code, 2);
	const back = run('publish-plan.sh', dir, '--back-to-private', '--repo', 'a/b');
	assert.equal(back.code, 0);
	assert.match(back.out, /gh repo edit a\/b --visibility private/);
	assert.match(back.out, /clones.*stay public/);
	assert.equal(run('publish-plan.sh', dir, '--repo', 'a/b').code, 3);
	cleanup(dir);
});
