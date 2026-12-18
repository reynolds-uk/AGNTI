# Developing

AGNTI is in development. This page is for people working on the repository.

## What you need

- **Node 22.18 or newer.** Node runs the server's TypeScript directly; the server needs no packages.
- **npm**, for the web app's packages: `npm install` at the repository root. Versions are exact and install scripts are off.
- **git.**

## Commands

| Command | Does |
|---|---|
| `npm run check` | The repository checks on every tracked file |
| `npm test` | The tests |
| `npm run build` | Loads every workspace, checks the example manifest, and checks SQLite with full-text search |
| `npm run build:web` | Builds the web app into `apps/web/dist` |
| `npm run typecheck:web` | Type-checks the web app |
| `AGNTI_DATA_DIR=<folder> npm start` | Runs the server and the built app at `http://127.0.0.1:4317`. The folder must be outside every repository |

## The checks

They run before every commit and again on every push to `main`. They fail on:

| Check | Fails on |
|---|---|
| **secrets** | Anything that looks like a key, a token or a private key |
| **names** | Email addresses, private network addresses and host names, home folders, and any name on your private list |
| **vendors** | A vendor or product name outside an adapter. The names are in `tools/checks/vendors.txt` |
| **excluded** | A path on `tools/public-tree-exclusions.txt`: data files, keys, project documents, archives |

## Turn on the checks before your first commit

```
git config core.hooksPath .githooks
git config agnti.denylist /path/to/your/private-list.txt
```

**The private list** holds names that must never appear: people, machines, places. It lives **outside the repository**, and `git config` keeps its location on your machine only.
One name per line. A plain line is matched as a whole word, with case. A line starting `i:` ignores case. Lines starting `#` are notes.
The checks report a match by its line number in your list, never by the name.

In CI the same list comes from the repository secret `AGNTI_DENYLIST`.

## Layout

| Folder | Holds |
|---|---|
| `apps/web` | The wrapper: screens and components |
| `apps/server` | The Record role |
| `apps/helper` | The Workshop role |
| `packages/shared` | The job manifest, its schema, the job stages |
| `packages/engines` | Engine adapters |
| `packages/isolation` | Isolation adapters |
| `packages/checks` | Built-in checks, run outside the agent |
| `packs` | The sample Project Pack |
| `deploy` | Service file templates |
| `docs` | This page, the security policy, the third-party list |
| `tools/checks` | The repository checks and their tests |

<!-- checked against the code: 17th December -->
