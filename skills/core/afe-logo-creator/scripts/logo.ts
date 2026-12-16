#!/usr/bin/env node
// Logo gallery for agents: `node logo.ts <command>` (plain node with type stripping, no dependency).
//   build  <dir> [--out <dir>] [--title <text>] [--open]   validate the SVGs of <dir>, write a throwaway index.html, print its link (--open: also open it in the default browser)
//   check  <dir>                                  validate only
//   export <dir> <id>... --to <dir>               copy the chosen SVGs, plus PNG and ico when a converter is installed
// <dir> holds the SVGs the agent wrote: <dir>/<name>.svg is a "logo", <dir>/<kind>/<name>.svg is that kind
// (logo, icon, cover, wordmark, or any kind the user asks for). Method: the afe-logo-creator skill.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MAX_SVG_BYTES = 200 * 1024;
const DEFAULT_KIND = 'logo';
const KIND_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface Item {
	id: string;
	kind: string;
	title: string;
	file: string;
	svg: string;
}

// The gallery shows each SVG through an <img> data URI, so nothing in it can run. The agent
// writes the SVGs, so they are still checked: no script, no event handler, nothing external.
const FORBIDDEN: Array<[RegExp, string]> = [
	[/<\s*script/i, 'script element'],
	[/<\s*foreignObject/i, 'foreignObject element'],
	[/<\s*(iframe|embed|object|audio|video|image|a|link|animate|set)[\s>/]/i, 'element that loads or navigates'],
	[/\son[a-z]+\s*=/i, 'event handler attribute'],
	[/<!\s*(DOCTYPE|ENTITY)/i, 'DOCTYPE or ENTITY'],
	[/(xlink:)?href\s*=\s*["']?\s*(?!#)[^"'\s>]/i, 'href that is not a #fragment'],
	[/url\(\s*["']?\s*(?!#)[^"')\s]/i, 'url() that is not a #fragment'],
	[/@import/i, '@import'],
	[/javascript:|data:|https?:\/\//i, 'external or script URL'],
];

export function validateSvg(text: string, file: string): string[] {
	const problems: string[] = [];
	if (Buffer.byteLength(text) > MAX_SVG_BYTES) problems.push(`${file}: over ${MAX_SVG_BYTES} bytes`);
	if (!/^\s*(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(text)) problems.push(`${file}: must start with <svg>`);
	if (!/<svg[^>]*\sviewBox\s*=/i.test(text)) problems.push(`${file}: <svg> needs a viewBox`);
	// the one allowed URL is the SVG namespace itself
	const body = text.replace(/xmlns(:xlink)?\s*=\s*["']http:\/\/www\.w3\.org\/[^"']*["']/gi, '');
	for (const [pattern, label] of FORBIDDEN) if (pattern.test(body)) problems.push(`${file}: ${label}`);
	return problems;
}

function svgFiles(dir: string): string[] {
	return readdirSync(dir)
		.filter((n) => n.endsWith('.svg') && statSync(join(dir, n)).isFile())
		.sort();
}

export function loadItems(root: string): { items: Item[]; problems: string[] } {
	const items: Item[] = [];
	const problems: string[] = [];
	if (!existsSync(root) || !statSync(root).isDirectory()) return { items, problems: [`${root}: not a directory`] };
	const groups: Array<[string, string]> = [[DEFAULT_KIND, root]];
	for (const name of readdirSync(root).sort()) {
		const sub = join(root, name);
		if (statSync(sub).isDirectory()) groups.push([name, sub]);
	}
	for (const [kind, dir] of groups) {
		if (!KIND_PATTERN.test(kind)) {
			problems.push(`${dir}: kind folder must match ${KIND_PATTERN}`);
			continue;
		}
		for (const file of svgFiles(dir)) {
			const name = file.slice(0, -4);
			const path = join(dir, file);
			if (!NAME_PATTERN.test(name)) {
				problems.push(`${path}: file name must match ${NAME_PATTERN}`);
				continue;
			}
			const svg = readFileSync(path, 'utf8');
			problems.push(...validateSvg(svg, path));
			items.push({ id: `${kind}/${name}`, kind, title: name, file: path, svg });
		}
	}
	if (items.length === 0 && problems.length === 0) problems.push(`${root}: no .svg files`);
	return { items, problems };
}

// "<" is escaped so no text inside the JSON can close the script element
function jsonForScript(value: unknown): string {
	return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function renderGallery(items: Item[], title: string, template: string): string {
	const data = items.map((i) => ({
		id: i.id,
		kind: i.kind,
		title: i.title,
		uri: `data:image/svg+xml;base64,${Buffer.from(i.svg).toString('base64')}`,
	}));
	return template.replace('{{TITLE}}', escapeHtml(title)).replace('{{DATA}}', () => jsonForScript({ title, items: data }));
}

function readTemplate(): string {
	return readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'gallery.template.html'), 'utf8');
}

export function build(root: string, outDir: string | undefined, title: string): { page: string; count: number } {
	const { items, problems } = loadItems(root);
	if (problems.length > 0) throw new Error(problems.join('\n'));
	const out = outDir ? resolve(outDir) : mkdtempSync(join(tmpdir(), 'afe-logo-'));
	mkdirSync(out, { recursive: true });
	const page = join(out, 'index.html');
	writeFileSync(page, renderGallery(items, title, readTemplate()));
	return { page, count: items.length };
}

function converter(): 'rsvg-convert' | 'magick' | undefined {
	for (const tool of ['rsvg-convert', 'magick'] as const) {
		try {
			execFileSync(tool, ['--version'], { stdio: 'ignore' });
			return tool;
		} catch {
			// not installed: try the next one
		}
	}
	return undefined;
}

export function exportItems(root: string, ids: string[], to: string): string[] {
	const { items, problems } = loadItems(root);
	if (problems.length > 0) throw new Error(problems.join('\n'));
	const tool = converter();
	const written: string[] = [];
	mkdirSync(to, { recursive: true });
	for (const id of ids) {
		const item = items.find((i) => i.id === id);
		if (!item) throw new Error(`unknown id: ${id}`);
		const base = join(to, basename(item.file, '.svg'));
		copyFileSync(item.file, `${base}.svg`);
		written.push(`${base}.svg`);
		if (!tool) continue;
		const png = (size: number, out: string) =>
			tool === 'rsvg-convert'
				? execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '--keep-aspect-ratio', item.file, '-o', out])
				: execFileSync('magick', ['-background', 'none', '-density', '384', item.file, '-resize', `${size}x${size}`, out]);
		if (item.kind === 'icon') {
			const sizes = [16, 32, 48, 64, 128, 256];
			const parts = sizes.map((s) => `${base}-${s}.png`);
			sizes.forEach((s, n) => png(s, parts[n]));
			if (tool === 'magick') execFileSync('magick', [...parts.slice(0, 3), `${base}.ico`]);
			written.push(...parts, ...(tool === 'magick' ? [`${base}.ico`] : []));
		} else if (item.kind === 'cover') {
			if (tool === 'rsvg-convert') execFileSync('rsvg-convert', ['-w', '1280', item.file, '-o', `${base}.png`]);
			else execFileSync('magick', ['-background', 'none', '-density', '192', item.file, '-resize', '1280x', `${base}.png`]);
			written.push(`${base}.png`);
		} else {
			png(512, `${base}.png`);
			written.push(`${base}.png`);
		}
	}
	return written;
}

function openInBrowser(file: string): boolean {
	const [tool, ...args] =
		process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
	try {
		execFileSync(tool, [...args, file], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

function option(args: string[], name: string): string | undefined {
	const at = args.indexOf(name);
	return at === -1 ? undefined : args[at + 1];
}

function main(argv: string[]): number {
	const [command, dir, ...rest] = argv;
	try {
		if (command === 'build' && dir) {
			const { page, count } = build(dir, option(rest, '--out'), option(rest, '--title') ?? 'Logo gallery');
			console.log(`${count} logos checked.\nOpen the gallery:\n${pathToFileURL(page).href}\nFile: ${page}`);
			if (rest.includes('--open') && !openInBrowser(page)) console.log('Could not open a browser: open the file by hand.');
			return 0;
		}
		if (command === 'check' && dir) {
			const { items, problems } = loadItems(dir);
			if (problems.length > 0) throw new Error(problems.join('\n'));
			console.log(`${items.length} logos OK`);
			return 0;
		}
		if (command === 'export' && dir) {
			const to = option(rest, '--to');
			const ids = rest.filter((a, n) => a !== '--to' && rest[n - 1] !== '--to');
			if (!to || ids.length === 0) throw new Error('usage: export <dir> <id>... --to <dir>');
			const written = exportItems(dir, ids, to);
			console.log(written.join('\n'));
			if (!converter()) console.log('No rsvg-convert or ImageMagick found: SVG only.');
			return 0;
		}
		console.error('usage: node logo.ts build|check <dir> | export <dir> <id>... --to <dir>');
		return 2;
	} catch (error) {
		console.error(`ERROR: ${(error as Error).message}`);
		return 1;
	}
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
