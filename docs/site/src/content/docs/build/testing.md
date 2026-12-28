---
title: Testing
description: How tests and checks run
sidebar:
  order: 5
---

# Testing

Tests run from the repository root with Node's built-in test runner. There are no test packages to install.

## Run the tests

Run every test in the full run:

```
npm test
```

Run one test file:

```
node --test tools/web-size.test.mjs
```

The full run covers the check tests in `tools/checks/test`, the package tests in `packages/*/test` and the app tests in `apps/*/test`. Each test has a time limit of 30 seconds.

## The `thumb-*` and `keys-*` tests

The `thumb-*` tests in `apps/web/test` check a screen made for a thumb: every raw button or link carries a design-system tap-size class of at least 44 px.
The `keys-*` tests in `apps/web/test` check a screen that works from the keyboard: controls are real buttons or links, no positive `tabIndex`, and no focus ring is removed without a `focus-visible` class.

## Write tests with care

A test database is a temporary folder, never a real record. Create it under `os.tmpdir()` and remove it at the end of the test. Never use a fixed path.

A secret-looking test value is built at run time, never written out whole in a file. Join the parts in the test, for example `"agk_" + "x".repeat(32)`, so no whole key appears in the source. After a name that contains `token`, `secret`, `passwd`, `password` or an API key name (`api_key`, `api-key` or `apikey`) followed by `:` or `=`, write a short variable name or value under 20 characters, so the secret scan does not mistake the test for a leaked key.

Do not loosen a check to make a test pass.

A test that runs a command-line file uses `apps/server/test/run-cli.ts`, which runs it with `--no-warnings=ExperimentalWarning` so Node's SQLite experimental warning does not pollute the error output that tests check is empty.

## Tests and the date

No test depends on today's date or the time of day. When a test needs a date or time, pass it in or start its own server with a clock (`now`), never read today's date from the machine.

To find tests that pass on the day they were written and break later, run any test command as if the clock were some days ahead:

```
node tools/as-if-later.mjs --days 1,7,370 -- node --test tools/web-size.test.mjs
```

Only `--days <list>` (comma-separated positive whole numbers) is accepted before `--`, where the command to run begins. The default days are 1, 7 and 370. The tool runs the command once with no shift, then again for each day with `tools/as-if-later-shim.mjs` loaded through `NODE_OPTIONS`, and names the tests that pass with no shift but fail when the clock is ahead. It prints `No test depends on the date.` and exits 0 when none fail, names them and exits 1 when any fail, and exits 2 when the command already fails with no shift. A test that starts a child process with a cleaned environment does not carry the shift into the child.

## A `Fault:` comment

When a test finds a fault, mark it with one comment line starting `// Fault:` above the test. The comment records what is broken and why the test is written to show it. A fault is found and written down, not hidden or skipped. Leave the comment in place until the fault is fixed, so the next reader knows the test is deliberate.

## Repository checks

`node tools/checks/run.mjs --all` checks every tracked file for secrets, personal and machine details, vendor names and excluded paths; `npm run check` runs the same command. `node tools/checks/run.mjs --staged` checks only the files about to be committed. See [Checks](/build/checks/) for the tools that check the design, words, accessibility, docs, settings and size.

`node tools/glossary-check.mjs --docs docs/site/src/content/docs` reports glossary slips in the prose of every `.md` file under the folder and exits 0 whatever it finds, unless `--strict` is also given so it exits 1 when there is a finding. It skips front matter, fenced code, inline code, link addresses and heading anchors.

*Checked against the code on the 26th of December 2026.*
