---
title: Checks
description: The standing checks and what a finding looks like.
sidebar:
  order: 7
---

# Checks

Several tools check the repository without needing a server. Run them all with one command from the repository root:

```
node tools/check-all.mjs
```

It runs each check as a child process with the arguments in the table below, prints one row per check with its name, status, findings, seconds and last line, then a totals line. It exits 1 if any check failed, and prints a failed check's full output after the table. A check whose script or needed file is missing gets a `not present: <what is missing>` row instead of a failure; `web-size` is not present until `npm run build:web` has made `apps/web/dist`. By default each tool has a 120-second time limit; `--timeout` changes it.

| Check | Command as run | What it guards |
|---|---|---|
| `design-check` | `node tools/design-check.mjs --strict` | Design-system rules in the web app's `.tsx` files. Errors fail always; warnings fail with `--strict`. |
| `words-check` | `node tools/words-check.mjs` | Banned or mismatched words in the web app's visible text. |
| `a11y-check` | `node tools/a11y-check.mjs --strict` | Accessibility rules in the web app's `.tsx` files. Errors fail always; warnings fail with `--strict`. |
| `contrast-check` | `node tools/contrast-check.mjs` | Colour contrast in `apps/web/src/tokens.css` for both themes. It runs without `--strict` while `tools/contrast-check.mjs` or `tools/contrast-check.test.mjs` carries a `// Flagged:` note for a pair under its mark, and with `--strict` otherwise. |
| `docs-links` | `node tools/docs-links.mjs --strict` | Links between docs pages that lead to a missing page or heading. |
| `docs-commands` | `node tools/docs-commands.mjs <pages> --strict` | Commands in docs code blocks that name a missing npm script or repository path; check-all passes every docs page. |
| `settings` | `node tools/settings.mjs check --file deploy/record/record.env.example` | Every setting in the example file is valid. |
| `web-size` | `node tools/web-size.mjs` | The built web app's first-load JavaScript against its 648.3 KB budget (25th December 2026), with later and gallery chunks kept apart. |
| `tools-tests` | `node --test tools/*.test.mjs` | Every `tools/*.test.mjs` file. These are not part of `npm test`. |

Run any one tool with the command in the table, or use options on the summary:

```
node tools/check-all.mjs --list
node tools/check-all.mjs --only docs-links
node tools/check-all.mjs --json
node tools/check-all.mjs --timeout 30
```

`--only` also accepts the alias `settings-check`; `--json` prints the same rows and totals as JSON.

## What a finding looks like

- `design-check`, `words-check` and `a11y-check` print one `path:line: message` line per finding, with ` (warning)` at the end of warnings in `design-check` and `a11y-check`, then `N findings`. An error, or a warning under `--strict`, exits 1; `words-check` has no warnings and exits 1 on any finding.
- `docs-links` prints `from: link (why)` per broken link, then `N broken link` or `N broken links`. `docs-commands` prints `page:line: command (why)` per missing command, then `N missing command` or `N missing commands`. Both exit 1 with `--strict` when there is a finding.
- `contrast-check` prints one line per theme and pair with the ratio, the mark it needs and `pass` or `FAIL`, then `N pairs under their mark`; `--strict` exits 1 when any pair is under its mark.
- `settings check` prints `problem: ...` per problem and `N problems found`, or `ok: every setting is valid`, exiting 1 when a setting is wrong. For a secret it prints only whether it is set.
- `web-size` prints the first-load, later and gallery sizes and `first load js ... vs budget ...`, exiting 1 when the first-load JavaScript exceeds the budget.
- `tools-tests` uses the Node test runner and reports any failing tests.
- The repository checks in [Testing](/build/testing/), `node tools/checks/run.mjs --all`, print one `FAIL` line per problem with the check, path, line and what, then `N problem(s).`, or `checks: passed`.

## The glossary

The glossary gives one chosen word for each thing a person meets on screen, and lists the words not to use instead. `tools/glossary-check.mjs` reads the same visible text as `words-check` and prints a line for each wrong word with its file, line, the word found and the word to use, then a count line such as `2 findings in 1 file`. It exits 0; with `--strict` it exits 1 when there is a finding, and with `--json` it prints the findings as JSON. The tool is not part of `check-all` yet, and a change must pass `node tools/glossary-check.mjs --strict`.

| Thing | The word | Not these, in words shown on a screen |
|---|---|---|
| A piece of work a worker does | job | task (except in the Factory screen's files, where a factory task is the right word), run (as a noun), mission, ticket |
| Who does a job | worker | agent, bot, assistant |
| One thing in the record | item | entry |
| Everything the person has kept | record | database, vault, knowledge base |
| A group of items | project | workspace, collection |
| A set of items brought in together | pack | bundle |
| A job asking before it spends or acts | approval | permission request, authorisation, sign-off |
| A job that starts by itself at set times | schedule | cron, routine, automation, recurring job |
| The morning summary | brief | digest |
| What answers in Chat | model | LLM, AI model |

*Checked against the code on the 28th of December 2026.*
