#!/usr/bin/env node
// Checks that every locale catalogue (one JSON file per language, nested or flat dotted keys) has the keys of the
// source language and the same message arguments: a missing key, an extra key, an empty value, a `{name}` the
// translation dropped or renamed. Plain node with type stripping, no dependency, read-only.
// Usage: node check-locales.ts <folder of <locale>.json files> [--source en]       exit 0 clean, 1 problems, 2 usage
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Problem {
	locale: string;
	rule: 'missing' | 'extra' | 'empty' | 'arguments';
	key: string;
	message: string;
}

/** Nested objects become dotted keys; a key that is already dotted stays as it is. */
export function flatten(value: unknown, prefix = ''): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
		const key = prefix ? `${prefix}.${k}` : k;
		if (v && typeof v === 'object') Object.assign(out, flatten(v, key));
		else out[key] = String(v);
	}
	return out;
}

/**
 * The argument names of an ICU message (`{name}`, `{n, plural, one {...} other {...}}`, `{when, date, short}`),
 * including those inside plural and select options. A quoted brace (`'{'`) is text, an option's own text is not an argument.
 */
export function args(message: string): string[] {
	const found = new Set<string>();
	let i = 0;
	const text = (until: '}' | ''): void => {
		while (i < message.length) {
			const c = message[i]!;
			if (c === "'" && (message[i + 1] === '{' || message[i + 1] === '}')) {
				const close = message.indexOf("'", i + 1);
				i = close < 0 ? message.length : close + 1;
			} else if (c === '{') {
				i++;
				argument();
			} else if (c === '}' && until === '}') return;
			else i++;
		}
	};
	const argument = (): void => {
		const name = /^\s*([^\s,}]+)\s*/.exec(message.slice(i));
		if (!name) return;
		found.add(name[1]!);
		i += name[0].length;
		if (message[i] === '}') {
			i++;
			return;
		}
		if (message[i] !== ',') return;
		i++;
		const kind = /^\s*([A-Za-z]+)\s*/.exec(message.slice(i));
		i += kind?.[0].length ?? 0;
		if (message[i] === ',') i++;
		if (kind && /^(plural|select|selectordinal)$/.test(kind[1]!)) {
			// options: `selector {message}` repeated until the argument closes
			for (;;) {
				const selector = /^\s*(?:offset:\d+\s+)?([^\s{}]+)\s*/.exec(message.slice(i));
				if (!selector || message[i + selector[0].length] !== '{') break;
				i += selector[0].length + 1;
				text('}');
				i++;
			}
		} else while (i < message.length && message[i] !== '}') i++;
		if (message[i] === '}') i++;
	};
	text('');
	return [...found].sort();
}

function load(dir: string, locale: string): Record<string, string> {
	const file = join(dir, `${locale}.json`);
	try {
		return flatten(JSON.parse(readFileSync(file, 'utf8')));
	} catch (e) {
		throw new Error(`${locale}.json: ${e instanceof Error ? e.message : e}`, { cause: e });
	}
}

export function check(dir: string, source: string): Problem[] {
	const locales = readdirSync(dir)
		.filter((f) => f.endsWith('.json'))
		.map((f) => f.slice(0, -5))
		.sort();
	if (!locales.includes(source)) throw new Error(`no ${source}.json in ${dir}`);
	const reference = load(dir, source);
	const problems: Problem[] = [];
	for (const locale of locales.filter((l) => l !== source)) {
		const own = load(dir, locale);
		const add = (rule: Problem['rule'], key: string, message: string) => problems.push({ locale, rule, key, message });
		for (const key of Object.keys(reference))
			if (!(key in own)) add('missing', key, 'the source has it, this locale does not');
			else if (!own[key]!.trim()) add('empty', key, 'the value is empty');
			else {
				const want = args(reference[key]!).join(', ');
				const got = args(own[key]!).join(', ');
				if (want !== got) add('arguments', key, `source has {${want}} this has {${got}}`);
			}
		for (const key of Object.keys(own)) if (!(key in reference)) add('extra', key, 'the source does not have it');
	}
	return problems;
}

/** The command line: returns the exit code. */
export function main(argv: string[]): number {
	const rest = [...argv];
	const at = rest.indexOf('--source');
	const source = at < 0 ? 'en' : (rest.splice(at, 2)[1] ?? 'en');
	const [dir] = rest;
	if (!dir) {
		console.error('usage: node check-locales.ts <folder of <locale>.json files> [--source en]');
		return 2;
	}
	try {
		const problems = check(resolve(dir), source);
		for (const p of problems) console.log(`${p.locale}.json  ${p.rule}  ${p.key}  ${p.message}`);
		console.log(problems.length ? `check-locales: ${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'check-locales: ok');
		return problems.length ? 1 : 0;
	} catch (e) {
		console.error(`FAIL: ${e instanceof Error ? e.message : e}`);
		return 2;
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
	process.exitCode = main(process.argv.slice(2));
