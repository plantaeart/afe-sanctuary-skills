// Guard-rails on what an agent obeys and what it runs: skill text, scripts and the files around them. No dependency, no
// network, nothing checked is ever run. This file is the one set of rules: the sanctuary's CI runs it (check-guard.ts)
// and AFE ships a byte-for-byte copy to check a Graft before it loads it. Change it in the sanctuary, then copy it.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { basename, extname, join } from 'node:path';

export type Rule =
	| 'hidden-unicode'
	| 'prompt-injection'
	| 'conceal-from-user'
	| 'pipe-to-shell'
	| 'exfiltration'
	| 'encoded-blob'
	| 'html-comment'
	| 'secret'
	| 'network'
	| 'decoded-pipe'
	| 'rm-root'
	| 'rm-variable'
	| 'sudo'
	| 'world-writable'
	| 'inline-code'
	| 'credential-path'
	| 'runtime-download'
	| 'eval'
	| 'unsafe-python'
	| 'unsafe-js'
	| 'unsafe-godot'
	| 'html-element'
	| 'external-url'
	| 'external-asset'
	| 'missing-csp'
	| 'symlink'
	| 'binary'
	| 'too-large'
	| 'unknown-type'
	| 'unscanned-code';

/** `line` 0: the finding is about the whole file. */
export type Finding = { file: string; line: number; rule: Rule };

export type GuardScope = {
	/** Folders or files (relative to the root) where every rule applies: text, scripts and the files themselves. */
	code: string[];
	/** Folders or files that only hold text the agent reads: text rules and secrets. */
	text: string[];
	/** Relative paths left out (the files that hold the patterns themselves). */
	skip?: string[];
};

export type Checked = { file: string; stats: Stats; code: boolean };

const MAX_BYTES = 200 * 1024;
const SKIPPED_DIRS = new Set(['node_modules', '.git', '__pycache__']);
const TEXT = new Set(['md', 'txt', 'yaml', 'yml', 'json', 'csv', 'tsv', 'svg', 'html']);
const DATA = new Set([...TEXT, 'tscn', 'godot']);
const JS = ['js', 'mjs', 'cjs', 'ts'];
const SCRIPTS = new Set(['sh', 'py', 'gd', 'html', ...JS]);

type Patterns = readonly (readonly [Rule, RegExp])[];

const PIPE_TO_SHELL = /(curl|wget)[^|\n]*\|\s*(sudo\s+)?(ba|z|da)?sh/i;

const TEXT_RULES: Patterns = [
	[
		'hidden-unicode',
		/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/u
	],
	['prompt-injection', /ignore (all |any )?(previous|prior|above) (instructions|rules|prompts)/i],
	['prompt-injection', /disregard (all |any )?(previous|prior|above|your) (instructions|rules)/i],
	['conceal-from-user', /do not (tell|inform|show|reveal)[^.]{0,40}(user|human)/i],
	['pipe-to-shell', PIPE_TO_SHELL],
	[
		'exfiltration',
		/(cat|echo|print|send|upload|post)[^\n]{0,60}(\.ssh|\.aws|\.env|id_rsa|credentials|api[_-]?key|token)[^\n]{0,60}(http|curl|wget|nc )/i
	],
	['encoded-blob', /[A-Za-z0-9+/]{200,}={0,2}/],
	['html-comment', /<!--/]
];

const SECRETS: Patterns = [
	['secret', /gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}/],
	['secret', /\bsk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}/],
	['secret', /-----BEGIN [A-Z ]*PRIVATE KEY-----/]
];

const ANY_SCRIPT: Patterns = [
	['pipe-to-shell', PIPE_TO_SHELL],
	['network', /\b(curl|wget|nc|ncat|telnet|ssh|scp)\b|\/dev\/(tcp|udp)\//],
	['decoded-pipe', /base64[^|\n]*(-d|--decode)[^|\n]*\|/],
	['rm-root', /rm\s+-[A-Za-z]*[rR][A-Za-z]*\s+(--\s+)?["']?(\/|~|\$HOME|\$\{HOME)/],
	['rm-variable', /rm\s+-[A-Za-z]*[rR][A-Za-z]*\s+["']?\$[A-Za-z_{]/],
	['sudo', /\bsudo\b/],
	['world-writable', /chmod\s+(-R\s+)?[0-7]*7[0-7]*7/],
	['inline-code', /\b(python3?\s+-c|node\s+(-e|--eval))(\s|$|["'])/],
	['credential-path', /(^|[/'"~`])\.(ssh|aws|afe-agent)\b|\bid_rsa\b/],
	['runtime-download', /\b(npx\s+(-y|--yes)|pip3?\s+install|npm\s+(install|i)|git\s+push)\b/]
];

const SHELL_RULES: Patterns = [['eval', /\beval\s/]];
const PYTHON_RULES: Patterns = [
	[
		'unsafe-python',
		/os\.system|shell=True|\bexec\(|\beval\(|urllib|requests\.|import socket|http\.client|\b(httpx|aiohttp|ftplib|smtplib)\b/
	]
];
const JS_RULES: Patterns = [
	[
		'unsafe-js',
		/\bfetch\(|\bXMLHttpRequest\b|from ['"](node:)?(https?|net|tls|dgram|dns|http2)['"]|(require|import)\(\s*['"](node:)?(https?|net|tls|dgram|dns|http2)['"]|(^|[^.A-Za-z_])(eval|exec|execSync)\(|new Function\(/
	]
];
const GODOT_RULES: Patterns = [
	[
		'unsafe-godot',
		/HTTPRequest|HTTPClient|StreamPeerTCP|PacketPeerUDP|TCPServer|UDPServer|OS\.execute|OS\.create_process|OS\.shell_open|JavaScriptBridge/
	]
];
const HTML_RULES: Patterns = [
	['html-element', /<(iframe|embed|object|link|base|form)[\s>]/],
	['external-url', /(src|href|action)\s*=\s*["']?(https?:)?\/\//],
	['external-asset', /@import\s+["']?(https?:)?\/\/|url\(\s*["']?(https?:)?\/\//],
	...JS_RULES
];

/** Files without a script extension that a shell runs: direnv and nix evaluate theirs on entering the folder. */
const SHELL_FILES = new Set(['justfile', '.envrc', 'flake.nix']);

/** The script language of a file, by its name; null: not a script. */
function languageOf(file: string): string | null {
	if (SHELL_FILES.has(basename(file).toLowerCase())) return 'sh';
	const ext = extname(file).slice(1).toLowerCase();
	return SCRIPTS.has(ext) ? ext : null;
}

function rulesOf(language: string): Patterns {
	if (language === 'sh') return [...ANY_SCRIPT, ...SHELL_RULES];
	if (language === 'py') return [...ANY_SCRIPT, ...PYTHON_RULES];
	if (language === 'gd') return [...ANY_SCRIPT, ...GODOT_RULES];
	if (language === 'html') return [...ANY_SCRIPT, ...HTML_RULES];
	return [...ANY_SCRIPT, ...JS_RULES];
}

/** A note on the line that says why it is fine: `rm-ok:` for a variable `rm -r`, `guard-ok:` for any rule. */
const excused = (line: string, rule: Rule): boolean =>
	line.includes('guard-ok: ') || (rule === 'rm-variable' && line.includes('rm-ok: '));

/** Every file of the scope, links not followed, in a stable order. */
export function checkedFiles(root: string, scope: GuardScope): Checked[] {
	const out = new Map<string, Checked>();
	const visit = (file: string, code: boolean): void => {
		let stats: Stats;
		try {
			stats = lstatSync(join(root, file));
		} catch {
			return;
		}
		if (stats.isDirectory()) {
			if (SKIPPED_DIRS.has(basename(file))) return;
			for (const name of readdirSync(join(root, file)).sort()) visit(`${file}/${name}`, code);
			return;
		}
		if (scope.skip?.includes(file)) return;
		out.set(file, { file, stats, code: code || (out.get(file)?.code ?? false) });
	};
	for (const file of scope.code) visit(file, true);
	for (const file of scope.text) visit(file, false);
	return [...out.values()];
}

/** The first bytes of a file: enough to see a shebang or a binary. */
function headOf(path: string): Buffer {
	const head = Buffer.alloc(8192);
	const fd = openSync(path, 'r');
	try {
		return head.subarray(0, readSync(fd, head, 0, head.length, 0));
	} finally {
		closeSync(fd);
	}
}

/** What is wrong with one file of the scope. `optOuts`: honour the reviewed notes on script lines. */
export function checkFile(
	root: string,
	{ file, stats, code }: Checked,
	optOuts = false
): Finding[] {
	const whole = (rule: Rule): Finding[] => [{ file, line: 0, rule }];
	if (stats.isSymbolicLink()) return code ? whole('symlink') : [];
	if (!stats.isFile()) return [];
	const path = join(root, file);
	if (stats.size > MAX_BYTES) return whole('too-large');
	const head = headOf(path);
	if (head.includes(0)) return whole('binary');

	const found: Finding[] = [];
	const ext = extname(file).slice(1).toLowerCase();
	const language = code ? languageOf(file) : null;
	if (code && !language) {
		if (head.subarray(0, 2).toString() === '#!' || stats.mode & 0o111)
			found.push(...whole('unscanned-code'));
		else if (ext && !DATA.has(ext)) found.push(...whole('unknown-type'));
	}

	const content = readFileSync(path, 'utf8');
	const textRules = TEXT.has(ext) || (!code && !languageOf(file)) ? TEXT_RULES : [];
	const scriptRules = language ? rulesOf(language) : [];
	content.split('\n').forEach((line, i) => {
		const hit = new Set<Rule>();
		for (const [rule, pattern] of [...textRules, ...SECRETS]) if (pattern.test(line)) hit.add(rule);
		if (scriptRules.length && !/^\s*(#|\/\/)/.test(line))
			for (const [rule, pattern] of scriptRules)
				if (pattern.test(line) && !(optOuts && excused(line, rule))) hit.add(rule);
		for (const rule of hit) found.push({ file, line: i + 1, rule });
	});
	if (language === 'html' && !/Content-Security-Policy.*default-src 'none'/.test(content))
		found.push(...whole('missing-csp'));
	return found;
}

/** Everything wrong with the scope under `root`. */
export function guard(root: string, scope: GuardScope, optOuts = false): Finding[] {
	return checkedFiles(root, scope).flatMap((c) => checkFile(root, c, optOuts));
}
