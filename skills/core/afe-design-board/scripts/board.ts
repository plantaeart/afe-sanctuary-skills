#!/usr/bin/env node
/**
 * Builds a design board (variants to compare, elements to tick, questions) into one offline page,
 * and serves it on the loopback address. Usage:
 *   node board.ts build <dir> [--theme file.css] [--out index.html]
 *   node board.ts serve <dir> [--theme file.css] [--port 4747] [--open] [--once]
 * A served board can send the answers back: they are printed and written to <dir>/answers.md;
 * --once then stops the server.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http'; // guard-ok: serves the board on 127.0.0.1 only
import type { AddressInfo } from 'node:net'; // guard-ok: serves the board on 127.0.0.1 only
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface Element {
	id: string;
	label: string;
}
export interface Variant {
	id: string;
	title: string;
	html: string;
	elements: Element[];
}
export interface Question {
	id: string;
	text: string;
	type: 'one' | 'many' | 'text';
	options?: string[];
	/** Preselected on a first visit: one option, a list for `many`, or the text. */
	recommended?: string | string[];
}
export interface Board {
	title: string;
	round: number;
	questions: Question[];
	variants: Variant[];
}

export const DEFAULT_PORT = 4747;
const MAX_ANSWERS = 64 * 1024;
const ID = /^[a-z0-9][a-z0-9-]*$/;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

const unescapeHtml = (text: string) =>
	text.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

function loadVariant(file: string, name: string, problems: string[]): Variant {
	const html = readFileSync(file, 'utf8');
	const id = name.slice(0, -'.html'.length);
	if (!ID.test(id))
		problems.push(`${name}: file name must be lowercase letters, digits and dashes`);
	if (/(\b(src|href)\s*=\s*["']?|url\(\s*["']?|@import\s+["'])(https?:)?\/\//i.test(html))
		problems.push(`${name}: external resource (the board works offline)`);
	const elements: Element[] = [];
	// Only tags written in the file are listed: an element the variant's script creates later cannot be ticked.
	for (const [tag] of html
		.replace(/<script\b.*?<\/script>/gis, '')
		.matchAll(/<[a-z][^>]*\sdata-board-id=[^>]*>/gi)) {
		const key = attr(tag, 'data-board-id') ?? '';
		if (!ID.test(key))
			problems.push(`${name}: data-board-id "${key}" must be lowercase letters, digits and dashes`);
		else if (elements.some((e) => e.id === key))
			problems.push(`${name}: duplicate data-board-id "${key}"`);
		else elements.push({ id: key, label: unescapeHtml(attr(tag, 'data-board-label') ?? key) });
	}
	if (elements.length === 0) problems.push(`${name}: no data-board-id, nothing to tick`);
	const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1].trim();
	return { id, title: title ? unescapeHtml(title) : id, html, elements };
}

function loadQuestions(value: unknown, problems: string[]): Question[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) {
		problems.push('board.json: questions must be a list');
		return [];
	}
	const seen = new Set<string>();
	return value.map((q: Partial<Question>) => {
		const name = `board.json: question "${q?.id}"`;
		if (typeof q?.id !== 'string' || !ID.test(q.id)) problems.push(`${name}: id`);
		else if (seen.has(q.id)) problems.push(`${name}: duplicate id`);
		else seen.add(q.id);
		if (typeof q?.text !== 'string' || !q.text) problems.push(`${name}: text`);
		if (!['one', 'many', 'text'].includes(q?.type as string))
			problems.push(`${name}: type must be one, many or text`);
		if (
			(q?.type === 'one' || q?.type === 'many') &&
			!(Array.isArray(q.options) && q.options.length > 1)
		)
			problems.push(`${name}: options needs at least two`);
		if (q?.recommended !== undefined) {
			const picks = [q.recommended].flat();
			const known =
				q.type === 'text'
					? typeof q.recommended === 'string'
					: (q.type === 'many' || typeof q.recommended === 'string') &&
						picks.every((p) => q.options?.includes(p));
			if (!known) problems.push(`${name}: recommended must be one of its options`);
		}
		return q as Question;
	});
}

export function loadBoard(dir: string): { board: Board; problems: string[] } {
	const problems: string[] = [];
	let meta: Partial<Board> = {};
	try {
		meta = JSON.parse(readFileSync(join(dir, 'board.json'), 'utf8'));
	} catch (error) {
		problems.push(`board.json: ${(error as Error).message}`);
	}
	if (typeof meta.title !== 'string' || !meta.title) problems.push('board.json: title');
	if (!Number.isInteger(meta.round) || meta.round! < 1)
		problems.push('board.json: round must be 1 or more');
	const folder = join(dir, 'variants');
	const names = existsSync(folder) ? readdirSync(folder).filter((n) => n.endsWith('.html')) : [];
	const variants = names.sort().map((n) => loadVariant(join(folder, n), n, problems));
	const questions = loadQuestions(meta.questions, problems);
	if (variants.length === 0 && questions.length === 0)
		problems.push('nothing to show: add variants/*.html or questions');
	return {
		board: { title: meta.title ?? '', round: meta.round ?? 1, questions, variants },
		problems
	};
}

/**
 * The whole page, one self-contained file. Throws with every problem found. With a `token`,
 * the page offers to send the answers to the server that built it.
 */
export function build(dir: string, theme = '', token = ''): string {
	const { board, problems } = loadBoard(dir);
	if (problems.length > 0) throw new Error(problems.join('\n'));
	const template = readFileSync(
		join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'board.template.html'),
		'utf8'
	);
	const json = JSON.stringify({ ...board, theme, token }).replace(/</g, '\\u003c');
	const title = board.title.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
	return template.replace('{{TITLE}}', () => title).replace('{{DATA}}', () => json);
}

/**
 * Builds on every request, so an edited variant shows on reload. `onAnswers` gets what the
 * page sends.
 */
export async function serve(
	dir: string,
	theme = '',
	port = DEFAULT_PORT,
	onAnswers: (text: string) => void = () => {}
): Promise<{ server: Server; port: number; url: string }> {
	// Only the page served here knows it: another site cannot send answers in the user's name.
	const token = randomBytes(16).toString('hex');
	const server = createServer((req, res) => {
		// Another name pointed at this address must not read the page, hence the token.
		const host = req.headers.host?.replace(/:\d+$/, '');
		if (host !== '127.0.0.1' && host !== 'localhost') return void res.writeHead(403).end();
		if (req.url === '/answers' && req.method === 'POST') {
			if (req.headers['x-board-token'] !== token) return void res.writeHead(403).end();
			let text = '';
			req.setEncoding('utf8');
			req.on('data', (chunk: string) => {
				text += chunk;
				if (text.length > MAX_ANSWERS) req.destroy();
			});
			req.on('end', () => {
				try {
					writeFileSync(join(dir, 'answers.md'), `${text}\n`);
				} catch (error) {
					return void res.writeHead(500).end((error as Error).message);
				}
				res.writeHead(204).end(() => onAnswers(text));
			});
			return;
		}
		if (req.url !== '/') return void res.writeHead(404).end();
		try {
			const page = build(dir, theme, token);
			res
				.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
				.end(page);
		} catch (error) {
			res
				.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
				.end((error as Error).message);
		}
	});
	const listen = (p: number) => {
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		server.once('error', reject);
		server.listen(p, '127.0.0.1', () => {
			server.off('error', reject);
			resolve();
		});
		return promise;
	};
	try {
		await listen(port);
	} catch (error) {
		if (!(error instanceof Error && 'code' in error && error.code === 'EADDRINUSE')) throw error;
		await listen(0);
	}
	// A server listening on TCP always has an object address.
	const address = server.address() as AddressInfo;
	return { server, port: address.port, url: `http://127.0.0.1:${address.port}/` };
}

/** The default browser of the desktop; the link is printed anyway. */
function openInBrowser(url: string): void {
	const [command, ...args] =
		process.platform === 'darwin'
			? ['open']
			: process.platform === 'win32'
				? ['cmd', '/c', 'start', '']
				: ['xdg-open'];
	spawn(command, [...args, url], { stdio: 'ignore', detached: true }) // guard-ok: opens the board's own loopback page
		.on('error', () => console.log('No browser could be opened: use the link.'))
		.unref();
}

async function main(argv: string[]): Promise<void> {
	const [command, dir, ...rest] = argv;
	const option = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
	if ((command !== 'build' && command !== 'serve') || !dir)
		throw new Error(
			'usage: node board.ts build <dir> [--theme f.css] [--out f.html] | serve <dir> [--theme f.css] [--port n] [--open] [--once]'
		);
	const themeFile = option('--theme');
	const theme = themeFile ? readFileSync(themeFile, 'utf8') : '';
	if (command === 'build') {
		const out = resolve(option('--out') ?? join(dir, 'index.html'));
		writeFileSync(out, build(dir, theme));
		console.log(`Board built:\n${pathToFileURL(out).href}`);
		return;
	}
	build(dir, theme); // fail now, not on the first visit
	const wanted = Number(option('--port') ?? DEFAULT_PORT);
	const { server, port, url } = await serve(dir, theme, wanted, (text) => {
		console.log(`Answers sent from the board (also in ${join(dir, 'answers.md')}):\n${text}`);
		if (!rest.includes('--once')) return;
		server.close();
		server.closeAllConnections();
	});
	if (wanted !== 0 && port !== wanted)
		console.log(
			`Port ${wanted} is busy. Ticks are saved per address: ticks made on port ${wanted} do not show here.`
		);
	console.log(`Board ready, Ctrl+click:\n${url}`);
	if (rest.includes('--open')) openInBrowser(url);
}

if (import.meta.main) {
	main(process.argv.slice(2)).catch((error: Error) => {
		console.error(`ERROR: ${error.message}`);
		process.exit(1);
	});
}
