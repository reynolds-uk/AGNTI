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
| sandbox-runtime (`@anthropic-ai/sandbox-runtime`) | **0.0.83 exactly**, npm integrity `sha512-yEusORnVJrNseF/9fvjVYyk6tr79/aFbIB3T/X8p2puLZdaaiGNeYN50v0CE+1DT70v7XuzKOAnTivh1f5cksA==` | Apache-2.0 | https://github.com/anthropics/sandbox-runtime | The isolation adapter on macOS (R1). **Not a dependency of this repository:** installed on the workshop machine by its owner; the helper refuses any other version, and any program whose sha256 differs from the one recorded at install | `packages/isolation`, `apps/helper` |
| Geist (font) | 1.10.0, variable woff2, SHA-256 `67bf41ef…b6b7c2ef` | SIL OFL 1.1 (`apps/web/public/fonts/OFL.txt`) | https://github.com/vercel/geist-font | The app's typeface, served by the app | `apps/web/public/fonts` |
| Geist Mono (font) | 1.10.0, variable woff2, SHA-256 `a3046bc7…b6f84c6e` | SIL OFL 1.1 | https://github.com/vercel/geist-font | Numbers, money, times and code | `apps/web/public/fonts` |
| Astro | 7.5.2 | MIT | https://astro.build | Builds the documents area into static pages | `docs/site` only, its own lockfile, not an app workspace |
| Starlight (`@astrojs/starlight`) | 0.43.3 | MIT | https://starlight.astro.build | The documents area's layout, search (Pagefind, runs in the browser) and code blocks | `docs/site` only |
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

## Model servers

Chat talks to a model server that you install and run yourself. AGNTI does not include, install or start one, so it is not in the list above. This table names only what Chat has been run against.

| Name | Source | What was run |
|---|---|---|
| Ollama | https://ollama.com | Chat on the author's own machine, at the default address `http://127.0.0.1:11434`, with the model `qwen3.5:4b-q4_K_M` |

## Agents and tools AGNTI is built to run

AGNTI is a layer over other people's projects: they do the agent work, and AGNTI keeps the record, the rules, the budget and the check. The owner installs each one on the Workshop machine. None is included in this repository, and **none is switched on for normal use yet**: two research jobs have run through them on the project's own Macs, with a person watching.

| Name | Pinned version | Licence | Source | What it is for | Where it stands |
|---|---|---|---|---|---|
| Goose | 1.63.0 | Apache-2.0 | https://github.com/aaif-goose/goose | The agent for research and general work, over the Agent Client Protocol | It has run inside the sandbox on the author's own machine, on a local model. The launch code is in `packages/engines`. |
| OpenCode | 2.0.22 | MIT | https://github.com/anomalyco/opencode | The agent for writing code | It has a row in the engine profiles and no launch code yet. The author used it outside the app to write part of this repository. |
| SearXNG | Not pinned yet | AGPL-3.0-or-later | https://github.com/searxng/searxng | Private web search for research jobs | It passed one test inside the sandbox. The helper is built to ask it for a research job; the engine never reaches it. Not switched on yet. |

The sandbox these agents run in, sandbox-runtime, is in the list above.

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

<!-- checked against the code: 17th December -->
