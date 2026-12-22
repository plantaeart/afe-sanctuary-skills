#!/usr/bin/env node
// Pictures of a web app's real UI: named scenes driven by Playwright, one PNG per state, theme and screen size.
// Usage: node .agents/skills/afe-screenshots/scripts/web.ts [--list] [scene...] [--variants dark-mobile,light-desktop]
//        [--out <dir>] [--readme] [--config <file>]
// The project owns what is specific to it (.agents/screenshots/config.ts: how to start the app with fake data;
// scenes/*.ts: what to click and snap). This runner only loops, so a skill update never touches either.
// Playwright is the project's own (resolved from the folder the command runs in).
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type Snap = (name: string) => Promise<void>;
/** A scene: a name, what it shows, and the steps that bring the page to each state worth a picture. */
export type Scene<P = unknown> = { name: string; about: string; run: (page: P, snap: Snap) => Promise<void> };
/** A running app: where to open it, and how to stop it. */
export type App = { url: string; stop: () => void | Promise<void> };
export type Config = {
	/** Starts the app (fake data, free port) and gives the address to open. Called once. */
	start: () => Promise<App>;
	/** Waits until the page is usable, before a scene runs. */
	ready?: (page: never) => Promise<void>;
	/** Folder of the scene files, from the project root. Default `.agents/screenshots/scenes`. */
	scenes?: string;
	/** Output folder. Default `<tmp>/screenshots`. */
	out?: string;
	themes?: string[];
	sizes?: Record<string, [number, number]>;
	/** Playwright launch options: `args` for software WebGL (a 3D view, a canvas), `executablePath` for another Chromium. */
	launch?: { args?: string[]; executablePath?: string };
	/** Pause before each picture so popovers and animations finish drawing. Default 400. */
	settleMs?: number;
};

type PageLike = {
	goto: (url: string) => Promise<unknown>;
	on: (event: string, handler: (arg: never) => void) => void;
	waitForTimeout: (ms: number) => Promise<void>;
	screenshot: (options: { path: string }) => Promise<unknown>;
	locator: (selector: string) => { innerText: () => Promise<string> };
};
type BrowserLike = {
	newContext: (options: {
		viewport: { width: number; height: number };
		colorScheme: string;
	}) => Promise<{ newPage: () => Promise<PageLike>; close: () => Promise<void> }>;
	close: () => Promise<void>;
};

const DEFAULT_SIZES: Record<string, [number, number]> = { desktop: [1500, 900], tablet: [820, 1180], mobile: [390, 844] };
const DEFAULT_THEMES = ['dark', 'light'];
const FLAGS_WITH_VALUE = ['--variants', '--out', '--config'];

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const value = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const names = args.filter((a, i) => !a.startsWith('--') && !FLAGS_WITH_VALUE.includes(args[i - 1] ?? ''));

const root = process.cwd();
// The config, the scenes and Playwright belong to the project and are only known at run time, so they are imported
// dynamically (a static import cannot name them).

async function loadScenes(dir: string): Promise<Scene[]> {
	const scenes: Scene[] = [];
	for (const file of readdirSync(dir).filter((f) => /\.(ts|mjs|js)$/.test(f)).sort()) {
		const exported = (await import(pathToFileURL(join(dir, file)).href)).default as Scene | undefined;
		// A helper file (no default scene) is imported by the scenes, not run.
		if (exported?.name && typeof exported.run === 'function') scenes.push(exported);
	}
	return scenes;
}

// require, not import: Playwright is CommonJS, and its named exports are only visible through require.
function loadPlaywright(): { chromium: { launch: (options?: Config['launch']) => Promise<BrowserLike> } } {
	const need = createRequire(join(root, 'package.json'));
	for (const pkg of ['@playwright/test', 'playwright']) {
		try {
			return need(pkg);
		} catch {
			// try the next name
		}
	}
	throw new Error('Playwright is not installed in this project (add @playwright/test as a dev dependency)');
}

async function main() {
	const configFile = resolve(root, value('--config') ?? '.agents/screenshots/config.ts');
	const config = (await import(pathToFileURL(configFile).href)).default as Config;
	const scenes = await loadScenes(resolve(root, config.scenes ?? '.agents/screenshots/scenes'));
	if (flag('--list')) {
		for (const s of scenes) console.log(`${s.name.padEnd(22)} ${s.about}`);
		return;
	}
	const chosen = names.length ? scenes.filter((s) => names.includes(s.name)) : scenes;
	const unknown = names.filter((n) => !scenes.some((s) => s.name === n));
	if (unknown.length) throw new Error(`unknown scene: ${unknown.join(', ')} (see --list)`);

	const sizes = config.sizes ?? DEFAULT_SIZES;
	const readme = flag('--readme');
	// `--variants dark-mobile,light-desktop` narrows them; `--readme` is one dark desktop picture per shot.
	const wanted = readme ? [`${DEFAULT_THEMES[0]}-desktop`] : value('--variants')?.split(',');
	const variants = (config.themes ?? DEFAULT_THEMES)
		.flatMap((theme) => Object.keys(sizes).map((size) => ({ theme, size, id: `${theme}-${size}` })))
		.filter((v) => !wanted || wanted.includes(v.id));
	if (!variants.length) throw new Error(`no variant matches ${wanted?.join(',')}`);

	const out = resolve(root, value('--out') ?? config.out ?? join(tmpdir(), 'screenshots'));
	// Only a folder under the temp dir is emptied first; anywhere else files are overwritten, never deleted.
	if (!readme && out.startsWith(`${tmpdir()}/`)) rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });

	const { chromium } = loadPlaywright();
	const browser = await chromium.launch(config.launch);
	let app: App | undefined;
	const files: string[] = [];
	let failures = 0;
	try {
		app = await config.start();
		for (const scene of chosen)
			for (const v of variants) {
				const [width, height] = sizes[v.size];
				const context = await browser.newContext({ viewport: { width, height }, colorScheme: v.theme });
				const page = await context.newPage();
				const problems: string[] = [];
				page.on('pageerror', ((e: { message: string }) => problems.push(`page error: ${e.message}`)) as never);
				page.on('console', ((m: { type: () => string; text: () => string }) =>
					m.type() === 'error' && problems.push(`console: ${m.text()}`)) as never);
				const dir = readme ? out : join(out, scene.name);
				mkdirSync(dir, { recursive: true });
				try {
					await page.goto(app.url);
					await config.ready?.(page as never);
					await scene.run(page, async (shot) => {
						const file = join(dir, readme ? `${shot}.png` : `${shot}.${v.id}.png`);
						await page.waitForTimeout(config.settleMs ?? 400);
						await page.screenshot({ path: file });
						files.push(file);
					});
				} catch (err) {
					failures++;
					const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 600);
					console.log(
						`FAIL ${scene.name} ${v.id}: ${(err as Error).message.split('\n').slice(0, 6).join(' | ')}\n  page: ${text.replace(/\s+/g, ' ')}`
					);
				}
				// ResizeObserver loops are browser noise, not a problem of the page.
				for (const p of problems.filter((p) => !p.includes('ResizeObserver'))) console.log(`  ${scene.name} ${v.id} ${p}`);
				await context.close();
			}
	} finally {
		await browser.close();
		await app?.stop();
	}
	writeFileSync(join(out, 'index.md'), files.map((f) => `- ${f}`).join('\n') + '\n');
	console.log(`${files.length} pictures in ${out}${failures ? `, ${failures} failed` : ''}. Open every one.`);
	for (const f of files) console.log(f);
	if (failures) process.exitCode = 1;
}

await main();
