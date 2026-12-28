---
title: Testing
description: How tests and checks run
sidebar:
  order: 5
---

# Testing

Tests and checks run from the repository root with Node's built-in test runner. There are no test packages to install.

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

## Run the repository checks

See [Checks](/build/checks/) for the one command that runs the design, words, accessibility, contrast, docs, settings, size and tool-test checks in one table.

Check every tracked file:

```
node tools/checks/run.mjs --all
```

`npm run check` runs the same command. The checks refuse:

- **Secrets**: anything that looks like a key, a token, a password or a private key.
- **Personal and machine details**: email addresses, private network addresses, private network host names, home folders, and any name on the private list. The private list is kept outside the repository: in the `AGNTI_DENYLIST` variable or in the file named by `git config agnti.denylist`. A match is reported by its number in the list, never by the name.
- **Vendor names**: a company or product name of an AI vendor outside the places allowed to hold one: `packages/engines/`, `packages/isolation/`, folders named `adapters/`, `docs/THIRD-PARTY.md`, `NOTICE`, the CI workflow folder, `tools/checks/`, `apps/helper/priv/runtime-env.ts`, `tools/public-tree-exclusions.txt`, the font licence (`apps/web/public/fonts/OFL.txt`) and `package-lock.json` files.
- **Excluded paths**: data files, keys, sign-in codes, environment files other than examples, project documents, release notes and archives on the `tools/public-tree-exclusions.txt` list.

`node tools/checks/run.mjs --staged` checks only the files about to be committed.

## Write tests with care

A test database is a temporary folder, never a real record. Create it under `os.tmpdir()` and remove it at the end of the test. Never use a fixed path.

A secret-looking test value is built at run time, never written out whole in a file. Join the parts in the test, for example `"agk_" + "x".repeat(32)`, so no whole key appears in the source. After a name that contains `token`, `secret`, `passwd`, `password` or an API key name (`api_key`, `api-key` or `apikey`) followed by `:` or `=`, write a short variable name or value under 20 characters, so the secret scan does not mistake the test for a leaked key.

Do not loosen a check to make a test pass.

A test that runs a command-line file uses `apps/server/test/run-cli.ts`, which runs it with `--no-warnings=ExperimentalWarning` so Node's SQLite experimental warning does not pollute the error output that tests check is empty.

## A `Fault:` comment

When a test finds a fault, mark it with one comment line starting `// Fault:` above the test. The comment records what is broken and why the test is written to show it. A fault is found and written down, not hidden or skipped. Leave the comment in place until the fault is fixed, so the next reader knows the test is deliberate.

*Checked against the code on the 26th of December 2026.*
