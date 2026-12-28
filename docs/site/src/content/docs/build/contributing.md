---
title: Contributing
description: "How changes are made: the checks, the tests, the rules for agents and people, and docs in the same change."
sidebar:
  order: 2
---

# Contributing

AGNTI is run by one person and comes with no support. Anyone may propose a change. A person reviews every change before it is pushed to the main line.

## Get set up

You need Node 22.18 or newer, npm and git. Read [Developing](/reference/developing/) and `docs/DEVELOPING.md` for what each tool does.

Install the web app's packages from the repository root:

```
npm install
```

Versions are exact and install scripts are off. Turn on the repository checks before your first commit:

```
git config core.hooksPath .githooks
git config agnti.denylist /path/to/your/private-list.txt
```

The private list lives outside the repository. Put one name per line. The checks report a match by its number in the list, never by the name.

## Run the checks and tests

The standing checks run in one command from the repository root:

```
node tools/check-all.mjs
```

It runs the design, words, accessibility, contrast, docs, settings, web-size and tool tests checks, prints one line for each with its status and seconds, and exits 1 if any failed. Add `--list` to see every check name or `--only <name>` to run one. See [Checks](/build/checks/) for what each one guards.

Run these commands in order from the repository root. Every command must exit 0 before you consider the change complete.

```
npm test
npm run typecheck:web
node tools/checks/run.mjs --all
npm run build:web
```

`npm run check` runs the repository checks on every tracked file. The checks fail on:

| Check | Fails on |
|---|---|
| **secrets** | Anything that looks like a key, a token, a password or a private key |
| **names** | Email addresses, private network addresses, private network host names, home folders and names on your private list |
| **vendors** | A vendor or product name outside an adapter or another allowed place. The names are in `tools/checks/vendors.txt` |
| **excluded** | A path on `tools/public-tree-exclusions.txt`: data files, keys, sign-in codes, environment files other than examples, project documents, release notes and archives |

## Rules every change follows

- This is a public project. Never add personal names, email addresses, machine names, network addresses, home folders, secrets or keys.
- Company and product names of AI vendors appear only inside adapters (`packages/engines/`, `packages/isolation/` and folders named `adapters/`), `docs/THIRD-PARTY.md` and `NOTICE`. See [Third-party](/reference/third-party/) for the list.
- Do not add a package without pinning it to an exact version and listing it in `docs/THIRD-PARTY.md`. Prefer Node's built-in modules first.
- TypeScript runs with Node's type stripping: no `enum`, no constructor parameter properties, `.ts` extensions in imports and `import type` for types.
- The web app uses the design system: tokens in `apps/web/src/tokens.css` and components in `apps/web/src/ui.tsx`, `apps/web/src/overlays.tsx` and `apps/web/src/work.tsx`. No raw colours or sizes. Touch targets are at least 44 px wide and tall. Every state has rest, hover, pressed, focus and disabled.
- Dates on screen go through `apps/web/src/dates.ts`.
- Safety code in `apps/helper`, `apps/gateway` and `packages/isolation` is read by a reviewer before it is switched on. Do not loosen a check to make a test pass.
- Agents do not commit, push or open pull requests. A person reviews and pushes.
- A change that alters behaviour updates its page in `docs/site/src/content/docs/` in the same change. Pages describe only what exists in the main line. Anything else is marked **Planned**, with no date.

## What is switched on today

| Part | State today |
|---|---|
| Chat answers | Built and on when `AGNTI_MODEL` is set and the chat settings are valid. The model must be on the same machine. Paid and remote models are **Planned**. |
| Gateway on the Workshop role | Built, not switched on. |
| Helper on the Workshop role | Built and unit-tested against a stand-in for the operating system, not switched on. Its privileged steps are under review. |
| Sandbox in `packages/isolation` | Built and unit-tested against a stand-in, not yet run on a Mac. |
| Workshop probe suite | Written, has not run. |
| Built-in checks | **Planned**; the package is empty and not switched on yet. |
| Guard role | **Planned** and not switched on yet. Will pull backups, check the other two roles and send alerts. It runs no agents and no models. |

For the roles and what each one may do, see [Roles](/run/roles/).

## Report a security problem

Report a security problem privately, not in a public issue or change. Read [Security](/reference/security/) and `docs/SECURITY.md` for how to make a private report and what to expect.

## Where this is in the code

| Path | Holds |
|---|---|
| `apps/web` | The wrapper, screens, components and design system |
| `apps/server` | The Record role |
| `apps/helper` | The Workshop helper that starts and stops jobs |
| `apps/gateway` | The model gateway, on the Workshop role |
| `packages/shared` | The job manifest, its schema and job stages, approvals, model rules, schedules, worker profiles, packs and the research and build checks |
| `packages/engines` | Engine adapters (one built for research from supplied files, not switched on yet; more **Planned**) |
| `packages/isolation` | Isolation adapters and the sandbox |
| `packages/checks` | Built-in checks that run outside the agent (**Planned**; the package is empty today) |
| `packs` | The sample Project Pack |
| `deploy` | Service file templates, environment examples and the pack import script |
| `docs` | The developer docs, security policy and third-party list |
| `docs/site` | The documents area, with its own package files and lockfile |
| `tools/checks` | The repository checks and their tests |
| `.githooks` | Hook that runs the checks before a commit |

The rules for agents and people are in `AGENTS.md` at the repository root. Read it first, then the files it points to.

*Checked against the code on the 25th of December 2026.*
