#!/usr/bin/env node
// The session folders of the ledger: `.afe/test-reports/<session>/report.json`, one folder per session, never committed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Dep {
	unit: string;
	role: string;
	own: string;
	closure: string;
}
export interface Entry {
	status: 'pass' | 'fail';
	at: string;
	file: string;
	deps: Dep[];
}
export interface Report {
	version: 1;
	tests: Record<string, Entry>;
}

export const REPORTS = '.afe/test-reports';
const SAFE = /^[A-Za-z0-9._-]+$/;

const git = (root: string, args: string[]) =>
	spawnSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });

/** The session to use: the flag, else AFE_REPORT_SESSION, else the branch name, else `default`. */
export function sessionName(root: string, flag?: string): string {
	const branch = git(root, ['branch', '--show-current']).stdout?.trim();
	const name = flag ?? process.env.AFE_REPORT_SESSION ?? (branch ? branch.replace(/[^A-Za-z0-9._-]/g, '-') : 'default');
	if (!SAFE.test(name) || name === '.' || name === '..') throw new Error(`bad session name ${JSON.stringify(name)} (letters, digits, . _ -)`);
	return name;
}

const fileOf = (root: string, session: string) => join(root, REPORTS, session, 'report.json');

export function loadReport(root: string, session: string): Report {
	const file = fileOf(root, session);
	return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Report) : { version: 1, tests: {} };
}

/** A report is only written where git ignores the folder: a session must never end up in a commit. */
export function saveReport(root: string, session: string, report: Report): void {
	const ignored = git(root, ['check-ignore', '-q', `${REPORTS}/${session}/report.json`]);
	if (ignored.status === 1)
		throw new Error(`${REPORTS} is not ignored by git: add .afe/ to .gitignore first, then run this again`);
	mkdirSync(join(root, REPORTS, session), { recursive: true });
	writeFileSync(fileOf(root, session), `${JSON.stringify(report, null, 2)}\n`);
}

export function listSessions(root: string): { name: string; tests: number }[] {
	const base = join(root, REPORTS);
	if (!existsSync(base)) return [];
	return readdirSync(base)
		.filter((name) => existsSync(fileOf(root, name)))
		.sort()
		.map((name) => ({ name, tests: Object.keys(loadReport(root, name).tests).length }));
}

/** Deletes one session folder, or the whole reports folder (`session` undefined); returns what was deleted. */
export function resetSessions(root: string, session?: string): string[] {
	const names = session ? [session] : listSessions(root).map((s) => s.name);
	if (session) {
		if (!SAFE.test(session)) throw new Error(`bad session name ${JSON.stringify(session)}`);
		rmSync(join(root, REPORTS, session), { recursive: true, force: true });
	} else rmSync(join(root, REPORTS), { recursive: true, force: true });
	return names;
}
