// The sanctuary's run of the guard-rails (guard.ts) on everything it ships: `node scripts/check-guard.ts [root]`.
// Reviewed `rm-ok:` / `guard-ok:` notes are honoured here (CODEOWNERS review them); AFE honours none.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guard } from './guard.ts';

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');
const findings = guard(
	root,
	{
		code: ['skills', 'scripts'],
		text: [],
		// These hold the patterns as data.
		skip: [
			'scripts/guard.ts',
			'scripts/guard.test.ts',
			'scripts/scripts-gate.test.sh',
			'scripts/private-patterns.txt'
		]
	},
	true
);
for (const { file, line, rule } of findings)
	console.error(`ERROR: ${file}${line ? `:${line}` : ''}: ${rule}`);
if (findings.length) process.exit(1);
console.log('check-guard: OK');
