---
title: Checks
description: One command for the design, words, accessibility, docs, size and tool tests.
sidebar:
  order: 7
---

# Checks

Several tools check the repository without needing a server. Run them all with one command from the repository root:

```
node tools/check-all.mjs
```

It runs each tool as a child process with its strict option where it has one, collects the exit code, last line and finding count, and prints one table. The last line gives the totals. It exits 0 only when nothing failed.

| Tool | What it checks |
|---|---|
| `design-check` | Design-system rules in the web app's `.tsx` files, with `--strict` |
| `words-check` | Banned or mismatched words in the web app's text |
| `a11y-check` | Accessibility rules in the web app's `.tsx` files, with `--strict` |
| `docs-links` | Links between docs pages that lead nowhere, with `--strict` |
| `docs-commands` | Commands in docs code blocks that name a missing npm script or path, with `--strict` |
| `web-size` | The built web app's JavaScript size against its baseline |
| `tools-tests` | Every `tools/*.test.mjs` file, run with `node --test` |

A tool that needs something that is not there is reported as `skipped: <what is missing>`, not as a failure. For example, `web-size` is skipped until `npm run build:web` has made the built web app. A missing tool script is also skipped. A tool that runs past the time limit of 120 seconds is failed.

Colour contrast is checked on its own by `contrast-check`:

```
node tools/contrast-check.mjs
```

It reads `apps/web/src/tokens.css` and prints the WCAG contrast ratio for each colour pair the design system uses, in both the light and dark themes, with the mark it needs. Add `--strict` to exit 1 when any pair is under its mark.

To run one tool only:

```
node tools/check-all.mjs --only docs-links
```

To print the same rows and totals as JSON:

```
node tools/check-all.mjs --json
```

The tool tests in `tools/*.test.mjs` are not part of `npm test`; the `tools-tests` row runs them. See [Testing](/build/testing/) for the rest of the test and check commands.

*Checked against the code on the 25th of December 2026.*
