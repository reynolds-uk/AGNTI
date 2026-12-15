# Third-party software

AGNTI is built on other people's open-source work. This page lists every outside program and library the repository uses, the exact version it is pinned to, and its licence.

## The rules

1. **Nothing is used unless it is listed here.**
2. **Every entry is pinned** to an exact version or commit. No ranges, no "latest".
3. **The entry is added in the same commit that adds the dependency.**
4. **A pin moves only with a passing test run.** The old pin is kept in the history so it can be rolled back.

## Current list

The server has **no dependencies**: Node and its built-in SQLite. The web app (`apps/web`) has the packages below, each pinned exactly. **Only direct dependencies are listed here; the whole tree, with checksums, is pinned in `package-lock.json`.** Install scripts are off (`.npmrc`).

| Name | Pinned version | Licence | Source | Used for | Used in |
|---|---|---|---|---|---|
| actions/checkout | v7.0.1, commit `3d3c42e5aac5ba805825da76410c181273ba90b1` | MIT | https://github.com/actions/checkout | Fetches the repository in CI | `.github/workflows/ci.yml` |
| actions/setup-node | v7.2.0, commit `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | MIT | https://github.com/actions/setup-node | Installs Node in CI | `.github/workflows/ci.yml` |
| Node.js | 26.13.1 in CI; 22.18 or newer to develop | MIT | https://nodejs.org | Runs the checks, tests and build | Whole repository |
| SQLite | The version built into the Node above (`npm run build` prints it) | Public domain | https://sqlite.org | The record: tables and full-text search, through `node:sqlite` | `apps/server` |
| React | 19.3.1 | MIT | https://react.dev | The app's screens | `apps/web` |
| React DOM | 19.3.1 | MIT | https://react.dev | Puts the screens in the page | `apps/web` |
| Lucide icons (`lucide-react`) | 1.80.0 | ISC | https://lucide.dev | Tab bar icons | `apps/web` |
| Vite | 8.3.8 | MIT | https://vite.dev | Builds the app | `apps/web`, build only |
| `@vitejs/plugin-react` | 6.3.0 | MIT | https://github.com/vitejs/vite-plugin-react | React support for the build | `apps/web`, build only |
| Tailwind CSS | 4.3.5 | MIT | https://tailwindcss.com | Styles from the design tokens | `apps/web`, build only |
| `@tailwindcss/vite` | 4.3.5 | MIT | https://tailwindcss.com | Tailwind in the build | `apps/web`, build only |
| TypeScript | 7.0.2 | Apache-2.0 | https://www.typescriptlang.org | Type check | `apps/web`, check only |
| `@types/react` | 19.3.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | React types | `apps/web`, check only |
| `@types/react-dom` | 19.3.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | React DOM types | `apps/web`, check only |

## What each column means

| Column | Meaning |
|---|---|
| **Name** | The program or library |
| **Pinned version** | The exact release or commit in use |
| **Licence** | Its licence, as stated in its own repository at that version |
| **Source** | Where it is published |
| **Used for** | What it does here, in a few words |
| **Used in** | The folder that depends on it |

AGNTI's own licence is in [`LICENSE`](../LICENSE). Its copyright notice is in [`NOTICE`](../NOTICE).
