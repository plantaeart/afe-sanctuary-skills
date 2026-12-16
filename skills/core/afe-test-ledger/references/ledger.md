# Test ledger reference

## Commands

`node ledger.ts [--root <project>] [--session <name>] [--files] <command>`

| Command | Does |
| --- | --- |
| `status [--json] [--paths a,b] [--base <ref>]` | the rows of every test in scope; exit 0 only when every row is `SKIP`, 1 when work is left, 2 on a usage error |
| `todo [--runner ids\|vitest\|jest\|playwright\|pytest] [--paths a,b] [--base <ref>]` | the tests with action `RERUN` or `RUN`, in the runner's filter form (`vitest`: `<files> -t '(?:T-A-1\|T-A-2)(?!\d)'`, `playwright`: `-g`, `pytest`: `-k 'a_1 or a_2'`, `ids`: the codes) |
| `record <T-code> pass\|fail` | records one result with the fingerprints of what the test depends on now |
| `ingest <report> [--format junit\|vitest\|playwright]` | records every test code a runner report names; a code run twice (two browsers) fails if either run failed; skipped tests are ignored; a code no test defines is listed, not recorded |
| `sessions` | the sessions and how many tests each holds |
| `reset <session>` / `reset --all` | deletes a session folder / the whole `.afe/test-reports/` |

`--paths` replaces git's changed files (useful in scripts and tests); `--files` forces whole-file precision. The session is `--session`, else `AFE_REPORT_SESSION`, else the branch name (slashes become `-`), else `default`.

## What is stored

`.afe/test-reports/<session>/report.json`:

```json
{ "version": 1,
  "tests": { "T-UNIT-014": { "status": "pass", "at": "2026-01-05T10:00:00.000Z", "file": "src/b.test.ts",
    "deps": [ { "unit": "src/b.ts#baz", "role": "use", "own": "9f2c...", "closure": "a41e..." } ] } } }
```

`status` computes dirty at read time by asking `spec.ts units` for the same tests now and comparing each dependency by `role|unit`:

- `own` differs (or the dependency appeared or vanished) -> `file`, except for role `related` -> `link`;
- only `closure` differs -> `link`.

Roles: `own` the test file and the specs naming it, `use` what the test uses, `ref` the refs of its specs (left out when the test already uses that file by symbol), `related` the files and refs of the specs its specs list in `related`.

## Runner recipes

Each writes a machine report into the session folder, then ingests it. Adapt the runner command to the project; `$S` is the session name.

```just
# vitest (jest takes the same flags)
ledger-vitest *args:
    vitest run {{args}} --reporter=json --outputFile=.afe/test-reports/$S/vitest.json || true
    just ledger ingest .afe/test-reports/$S/vitest.json

# playwright
ledger-e2e *args:
    PLAYWRIGHT_JSON_OUTPUT_NAME=.afe/test-reports/$S/pw.json playwright test --reporter=json {{args}} || true
    just ledger ingest .afe/test-reports/$S/pw.json

# pytest
ledger-pytest *args:
    pytest {{args}} --junitxml=.afe/test-reports/$S/junit.xml || true
    just ledger ingest .afe/test-reports/$S/junit.xml
```

The `|| true` keeps the recipe going when tests fail: the ledger is what turns a failure into `RERUN`. Run the filter `ledger todo --runner <runner>` prints as the `{{args}}`.

## Where it stops

- The tool reads text: quoted import paths, and with TypeScript the exported symbols of `.ts .tsx .js .jsx .mjs .cjs` files. Svelte, vue, json and other files are whole-file units.
- No scope analysis: a name that is shadowed locally counts as a use (more tests rerun, never fewer).
- A test with no spec code is invisible; `afe-spec`'s `audit` lists test files without codes.
- Packages are not versioned: after a dependency upgrade, `ledger reset <session>` and run the full gate.
