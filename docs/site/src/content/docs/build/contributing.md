---
title: Contributing
description: "How a stranger goes from a clone to a passing change: what to install, trial it, where things live, the checks and rules, and where to start."
sidebar:
  order: 2
---

# Contributing

AGNTI is in development and is a public project. Anyone may propose a change. A person reviews every change before it is pushed to the main line. Agents do not commit, push or open pull requests. Read `AGENTS.md` at the repository root first, then the files it points to.

## What you need and how to install

You need **Node 22.18 or newer** (the `engines.node` field in `package.json`), **npm** and **git**.

Clone the repository from its public home and open a terminal at its root. Install the web app's packages from the repository root:

```
npm install
```

Versions are exact and install scripts are off. Turn on the repository checks before your first commit:

```
git config core.hooksPath .githooks
git config agnti.denylist /path/to/your/private-list.txt
```

The private list holds names that must never appear: people, machines and places. It lives outside the repository, one name per line. The checks report a match by its number in the list, never by the name.

## See it running

Build the web app once, then try AGNTI with an invented record in a temporary folder:

```
npm run build:web
node tools/try-it.mjs
```

The command prints the address to open, a sign-in code and a line saying Ctrl-C stops it and removes the folder. Nothing touches your own data folder or writes inside the repository. See [Try it in a minute](/start/try-it/) for the options. Read [Developing](/reference/developing/) and `docs/DEVELOPING.md` for what each tool does.

## Where things live

One line for each top-level folder, and each folder inside `apps`:

| Folder | Holds |
|---|---|
| `apps` | The app folders below |
| `apps/web` | The wrapper: screens, components, design tokens and the API client |
| `apps/server` | The Record role: HTTP server, API, SQLite record, chat, jobs, approvals, schedules, packs, settings and the helper link |
| `apps/helper` | The Workshop helper: starts and stops jobs in the sandbox, keeps leases and proves the stop |
| `apps/gateway` | The model gateway: the jobs door, the admin door, per-job keys, prices and adapters |
| `packages` | Shared code in the package folders below |
| `packages/shared` | The job manifest, its schema and stages, approvals, model rules, schedules, worker profiles, packs and checks |
| `packages/engines` | Engine adapters, profiles, the Agent Client Protocol client, prompts, the judge and result handling |
| `packages/isolation` | The isolation adapters and sandbox settings |
| `packages/checks` | Built-in checks that run outside the agent (**Planned**; empty today and not switched on yet) |
| `packs` | The invented sample Project Pack |
| `deploy` | Service file templates, environment examples and the pack import script |
| `docs` | The developer docs, security policy and third-party list, with the docs site in `docs/site` |
| `tools` | The repository checks and their tests in `tools/checks`, plus the trial, docs, design, words, accessibility, contrast, settings and size tools |
| `.githooks` | The hook that runs the repository checks before a commit |
| The hidden CI folder at the repository root | The continuous-integration workflow that runs the checks, tests and builds on each push to the main line |

## Run the tests and checks

Run these from the repository root. Every command must exit 0 before you consider the change complete:

```
npm test
npm run typecheck:web
node tools/checks/run.mjs --all
npm run build:web
```

The standing tools run together in one table:

```
node tools/check-all.mjs
```

It runs the design, words, accessibility, contrast, docs-links, docs-commands, settings, web-size and tool-tests checks, prints one line for each with its status and seconds, and exits 1 if any failed. Add `--list` to see every check name or `--only <name>` to run one. See [Checks](/build/checks/) for what each one guards and [Testing](/build/testing/) for the tests.

| What | Run it alone |
|---|---|
| Tests | `npm test` |
| Web types | `npm run typecheck:web` |
| Repository checks (secrets, names, vendors, excluded paths) | `node tools/checks/run.mjs --all` |
| Web build | `npm run build:web` |
| Design system | `node tools/design-check.mjs --strict` |
| Plain words | `node tools/words-check.mjs` |
| Glossary | `node tools/glossary-check.mjs --strict` |
| Accessibility | `node tools/a11y-check.mjs --strict` |
| Contrast | `node tools/contrast-check.mjs` |
| Docs links | `node tools/docs-links.mjs --strict` |
| Docs commands | `node tools/check-all.mjs --only docs-commands` |
| Settings example | `node tools/settings.mjs check --file deploy/record/record.env.example` |
| Web size | `node tools/web-size.mjs` (after `npm run build:web`) |
| Tool tests | `node tools/check-all.mjs --only tools-tests` |

## Rules every change follows

- **Design system only.** Use the tokens in `apps/web/src/tokens.css` and the components in `apps/web/src/ui.tsx`, `apps/web/src/overlays.tsx` and `apps/web/src/work.tsx`. No raw colours or sizes. Touch targets are at least 44 px wide and tall. Every state has rest, hover, pressed, focus and disabled. Dates on screen go through `apps/web/src/dates.ts`.
- **Plain words.** Write on-screen words in plain sentence case: no exclamation marks, and no "please", "sorry" or "oops". Use the app's words, such as "projects" not "workspaces" and "remove" not "delete". The words check guards this.
- **Tests.** Every change that alters behaviour comes with tests that prove it. Tests make their temporary folders under the system temp folder, remove them when done, use no outside network and never sleep. Do not loosen a check to make a test pass.
- **Docs in the same change.** A change that alters behaviour updates its page in `docs/site/src/content/docs/` in the same change. Pages describe only what exists in the main line; anything else is marked **Planned**, with no date.
- **No machine or personal names.** This is a public project. Never add personal names, email addresses, machine names, network addresses, home folders, secrets or keys. Say "the Record machine" or "the workshop machine", never a host name.
- **Vendor names stay in adapters.** Company and product names of AI vendors appear only inside adapters (`packages/engines/`, `packages/isolation/` and folders named `adapters/`), `docs/THIRD-PARTY.md` and `NOTICE`. See [Third-party](/reference/third-party/) for the list.
- **No new packages without a pin.** Pin any package to an exact version and list it in `docs/THIRD-PARTY.md`. Prefer Node's built-in modules first.
- **TypeScript uses Node's type stripping.** No `enum`, no constructor parameter properties, `.ts` extensions in imports, and `import type` for types.
- **Safety code is read by a reviewer.** Code in `apps/helper`, `apps/gateway` and `packages/isolation` is reviewed by a person before it is switched on.
- **Agents do not commit, push or open pull requests.** A person reviews and pushes.

## Out of bounds for outside changes for now

For now, outside changes are out of bounds in these four areas, because they hold sign-in, the spending key or the boundary around a job:

- **Sign-in.** `apps/server/src/auth/` and `apps/server/src/http/sessions.ts` hold passkeys, challenges, sessions and sign-in.
- **The helper.** `apps/helper/` and `apps/helper/priv/` hold the Workshop helper and its privileged steps, which are under review.
- **The gateway.** `apps/gateway/` holds the model gateway and its per-job keys.
- **Isolation.** `packages/isolation/` holds the sandbox settings and credential masking.

For the roles and what each one may do, see [Roles](/run/roles/).

## Report a bug

On the **Status** page of the System screen, use **Copy diagnostics**, then paste the copied text into a bug report. The summary carries the version line, the schema number, the Node version, the platform family, the status lines from the System screen and the settings that differ from their default. Secrets, addresses, host names and key-like values show as `(set)`, and home folders show as `~`. From a terminal on the Record machine, `node tools/settings.mjs diagnostics` prints the same format from the environment alone, without reading the record.

## Report a security problem

Report a security problem privately, not in a public issue or change. Read [Security](/reference/security/) and `docs/SECURITY.md` for how to make a private report and what to expect.

## Where to start

Five real, small things to look at first:

1. Add a date example for a phrase people say: look at `apps/web/test/dates.test.ts` and `apps/web/src/dates.ts`.
2. Add a due-date case for another weekday or month phrase: look at `packages/shared/test/due.test.ts` and `packages/shared/src/due.ts`.
3. Add an invented line to the sample Project Pack: look at `packs/sample/notes.md`.
4. Add a plain-words case for a banned word or mismatched pair: look at `tools/words-check.test.mjs`.
5. Clarify an example setting's comment or invented value: look at `deploy/record/record.env.example`.

*Checked against the code on the 27th of December 2026.*
