# Web driver: the project files

Three small things, all in the project: how to start the app, one scene, and a command to run it.

## `.agents/screenshots/config.ts`

```ts
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const freePort = () =>
	new Promise<number>((ok, fail) => {
		const s = createServer().listen(0, '127.0.0.1', () => {
			const { port } = s.address() as { port: number };
			s.close(() => ok(port));
		});
		s.on('error', fail);
	});

export default {
	// Start the app on a free port with fake data and a temp data folder; give back where to open it and how to stop it.
	async start() {
		const data = mkdtempSync(join(tmpdir(), 'app-shots-'));
		const port = await freePort();
		const child = spawn('node', ['server.js'], {
			stdio: 'ignore',
			env: { ...process.env, PORT: String(port), DATA_DIR: data, API_KEY: '' } // blank the real keys
		});
		// Wait until it answers before returning (poll the address; the runner does not).
		return { url: `http://127.0.0.1:${port}/`, stop: () => { child.kill(); rmSync(data, { recursive: true, force: true }); } };
	},
	// Optional: wait until the page is usable before a scene runs.
	async ready(page) {
		await page.getByRole('heading', { name: 'Home' }).waitFor({ timeout: 20_000 });
	}
	// Optional: scenes (default '.agents/screenshots/scenes'), out (default <tmp>/screenshots), themes, sizes, settleMs,
	// launch (Playwright launch options). A 3D view needs WebGL: launch: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }.
};
```

## `.agents/screenshots/scenes/home.ts`

```ts
export default {
	name: 'home',
	about: 'the home page',
	run: async (page, snap) => {
		await snap('home');
		await page.getByRole('button', { name: 'Menu' }).click();
		await page.getByRole('dialog').waitFor();
		await snap('menu-open');
	}
};
```

## Run it

`node .agents/skills/afe-screenshots/scripts/web.ts` (a justfile recipe or package script `shots` that passes its arguments is handy). Playwright's browser must be installed for the project (`npx playwright install chromium`, or the project's own dev shell).

Starting the app needs network-free fake data: a recorded backend, a stub server or fixtures. If the app talks to a real service, put a fake in front of it in `start()`.
