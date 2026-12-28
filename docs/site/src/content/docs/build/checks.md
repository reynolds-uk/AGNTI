---
title: Checks
description: One command for the design, words, accessibility, contrast, docs, settings, size and tool checks.
sidebar:
  order: 7
---

# Checks

Several tools check the repository without needing a server. Run them all with one command from the repository root:

```
node tools/check-all.mjs
```

It runs each check as a child process with its strict option where it has one, collects the exit code, last line and finding count, and prints one row per check with its name, status, findings, seconds and last line, then a last line with the totals. It exits 1 if any check failed. When a check fails, its full output is printed after the summary.

| Check | What it guards |
|---|---|
| `design-check` | Design-system rules in the web app's `.tsx` files, with `--strict` |
| `words-check` | Banned or mismatched words in the web app's text |
| `a11y-check` | Accessibility rules in the web app's `.tsx` files, with `--strict` |
| `contrast-check` | Colour contrast in `apps/web/src/tokens.css` for both themes; it runs without `--strict` while `tools/contrast-check.test.mjs` carries a `// Flagged:` note for a pair under its mark, and with `--strict` otherwise |
| `docs-links` | Links between docs pages that lead nowhere, with `--strict` |
| `docs-commands` | Commands in docs code blocks that name a missing npm script or path, with `--strict` |
| `settings` | The settings check against `deploy/record/record.env.example`, so every setting in the example is valid |
| `web-size` | The built web app's first-load JavaScript size against its budget (648.3 KB from 25th December 2026, with later and gallery chunks kept apart) |
| `tools-tests` | Every `tools/*.test.mjs` file, run with `node --test` |

A check whose script or needed file is missing is reported as `not present: <what is missing>`, not as a failure. For example, `web-size` is not present until `npm run build:web` has made `apps/web/dist`. A tool that runs past the time limit (120 seconds by default) is failed.

Colour contrast can also be run on its own:

```
node tools/contrast-check.mjs
```

It reads `apps/web/src/tokens.css` and prints the WCAG contrast ratio for each colour pair the design system uses, in both the light and dark themes, with the mark it needs. Add `--strict` to exit 1 when any pair is under its mark.

To list the check names:

```
node tools/check-all.mjs --list
```

To run one check only:

```
node tools/check-all.mjs --only docs-links
```

To print the same rows and totals as JSON:

```
node tools/check-all.mjs --json
```

To change the time limit for each tool:

```
node tools/check-all.mjs --timeout 30
```

The tool tests in `tools/*.test.mjs` are not part of `npm test`; the `tools-tests` row runs them. See [Testing](/build/testing/) for the rest of the test and check commands.

*Checked against the code on the 26th of December 2026.*
