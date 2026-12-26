#!/usr/bin/env node
// The ledger asks the afe-spec tool (the sibling skill) which tests a change needs and what each depends on.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Dep } from './ledger-store.ts';

export interface PlanReport {
	tests: { kind: string; file: string; codes: string[]; whole: boolean }[];
	notes: string[];
}
export interface UnitsReport {
	precision: 'symbol' | 'file';
	tests: Record<string, { file: string; deps: Dep[] }>;
	missing: string[];
}
export interface CodeDef {
	code: string;
	file: string;
	kind: string;
	pending: boolean;
}

/** The spec tool: AFE_SPEC_TOOL, else the afe-spec skill installed next to this one. */
function tool(): string {
	const found = process.env.AFE_SPEC_TOOL ?? join(dirname(fileURLToPath(import.meta.url)), '../../afe-spec/scripts/spec.ts');
	if (!existsSync(found)) throw new Error('the afe-spec skill is missing: install it next to afe-test-ledger (or set AFE_SPEC_TOOL)');
	return found;
}

function call<T>(root: string, args: string[]): T {
	const out = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', tool(), '--root', root, ...args], {
		encoding: 'utf8',
		maxBuffer: 1 << 28,
		stdio: 'pipe'
	});
	if (out.status !== 0) throw new Error(`spec tool ${args[0]} failed: ${(out.stderr || out.stdout).trim()}`);
	return JSON.parse(out.stdout) as T;
}

export const plan = (root: string, paths: string[]) => call<PlanReport>(root, ['tests', '--json', '--files', ...paths]);
export const codes = (root: string) => call<CodeDef[]>(root, ['codes']);
export const units = (root: string, ids: string[], files: boolean) =>
	call<UnitsReport>(root, ['units', '--codes', ids.join(','), ...(files ? ['--files'] : [])]);

/** Files git sees changed since the merge-base with `base` (committed or not), plus untracked ones. */
export function changedSince(root: string, base?: string): string[] {
	const run = (args: string[]) =>
		execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).split('\n').filter(Boolean);
	const exists = (ref: string) => spawnSync('git', ['rev-parse', '-q', '--verify', ref], { cwd: root, stdio: 'pipe' }).status === 0;
	const ref = [base, 'main', 'master', 'origin/main', 'origin/master'].find((r) => r && exists(r));
	let from = 'HEAD';
	if (ref) {
		const mb = spawnSync('git', ['merge-base', 'HEAD', ref], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
		if (mb.status === 0) from = mb.stdout.trim();
	}
	return [...new Set([...run(['diff', '--name-only', from]), ...run(['ls-files', '--others', '--exclude-standard'])])].sort();
}
