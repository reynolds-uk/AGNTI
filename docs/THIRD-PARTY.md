# Third-party software

AGNTI is built on other people's open-source work. This page lists what the repository uses, with the exact version and the licence, and then the programs that AGNTI works with and does not include.

## The rules

1. **Nothing is used unless it is listed here.**
2. **What the repository uses is pinned** to an exact version or commit. No ranges, no "latest". SQLite comes with Node.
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
| sandbox-runtime (`@anthropic-ai/sandbox-runtime`) | **0.0.83 exactly**, npm integrity `sha512-yEusORnVJrNseF/9fvjVYyk6tr79/aFbIB3T/X8p2puLZdaaiGNeYN50v0CE+1DT70v7XuzKOAnTivh1f5cksA==` | Apache-2.0 | https://github.com/anthropics/sandbox-runtime | The sandbox round a job on a second computer, on macOS. Not switched on. **Not a dependency of this repository:** whoever sets that computer up installs it there. The helper refuses any other version, and a program whose sha256 differs from the one recorded at install | `packages/isolation`, `apps/helper` |
| Geist (font) | 1.10.0, variable woff2, SHA-256 `67bf41ef…b6b7c2ef` | SIL OFL 1.1 (`apps/web/public/fonts/OFL.txt`) | https://github.com/vercel/geist-font | The app's typeface, served by the app | `apps/web/public/fonts` |
| Geist Mono (font) | 1.10.0, variable woff2, SHA-256 `a3046bc7…b6f84c6e` | SIL OFL 1.1 | https://github.com/vercel/geist-font | Numbers, money, times and code | `apps/web/public/fonts` |
| Facts about AI plans | Routes, the copy of the 1st of January 2027; newer ones are fetched once a day | CC BY 4.0; some of its second-hand prices came from projects under MIT, each named beside the price | https://routes.sh | Prices, allowances and rules of the plans, and which models end when. A part of the registry, not changed | `apps/server/src/ais/adapters/plan-facts.json` |
| Prices of models paid by use | models.dev, as Routes passed them on, read on the 31st of December 2026 | MIT | https://models.dev | Fills in what a model costs, so that the monthly limit can work. Shown with their day, and the owner can change them | `apps/server/src/ais/adapters/model-prices.json` |
| React | 19.3.1 | MIT | https://react.dev | The app's screens | `apps/web` |
| React DOM | 19.3.1 | MIT | https://react.dev | Puts the screens in the page | `apps/web` |
| Lucide icons (`lucide-react`) | 1.80.0 | ISC | https://lucide.dev | Icons | `apps/web` |
| Vite | 8.3.8 | MIT | https://vite.dev | Builds the app | `apps/web`, build only |
| `@vitejs/plugin-react` | 6.3.0 | MIT | https://github.com/vitejs/vite-plugin-react | React support for the build | `apps/web`, build only |
| Tailwind CSS | 4.3.5 | MIT | https://tailwindcss.com | Styles from the design tokens | `apps/web`, build only |
| `@tailwindcss/vite` | 4.3.5 | MIT | https://tailwindcss.com | Tailwind in the build | `apps/web`, build only |
| TypeScript | 7.0.2 | Apache-2.0 | https://www.typescriptlang.org | Type check | `apps/web`, check only |
| `@types/react` | 19.3.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | React types | `apps/web`, check only |
| `@types/react-dom` | 19.3.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | React DOM types | `apps/web`, check only |
| `@types/node` | 26.6.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped | Node's types, to check those of the server | `.github/workflows/ci.yml`, check only. Not kept in `package.json` |

## Programs that AGNTI works with and does not include

You install these yourself, from their own pages, and each has its own licence and terms. AGNTI does not choose their version unless one is named here. [What it works with](guide/works-with.md) says how far each has been tested.

| Name | Source | What it is for |
|---|---|---|
| Codex | https://github.com/openai/codex | Answers and changes code on a ChatGPT plan |
| Claude Code | https://code.claude.com/docs | Answers and changes code on a Claude plan |
| Antigravity | https://antigravity.google/docs | Answers on a Google AI plan |
| OpenCode | https://github.com/anomalyco/opencode | Answers and changes code on an OpenCode Go plan |
| Ollama | https://ollama.com | Runs a model on your own computer. Any other model server with the same kind of address works too |
| TinyASR, commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` | https://github.com/dkaraush/tinyasr | Turns speech into words. AGNTI fetches it when you first record, and uses each file only when its sha256 is the one named in `apps/server/src/recordings/adapters/speech.ts`. Apache-2.0, its models too; they were trained mostly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3), CC BY 3.0. It has Silero VAD (MIT) in it |
| Tailscale | https://tailscale.com | Carries your phone's connection, when you run `setup phone` |

Jobs on a second computer are not switched on. They would also use:

| Name | Version | Licence | Source | What it is for |
|---|---|---|---|---|
| Goose | 1.63.0 | Apache-2.0 | https://github.com/aaif-goose/goose | The agent for research. The helper runs only the program whose version and sha256 its settings name |
| SearXNG | Not pinned yet | AGPL-3.0-or-later | https://github.com/searxng/searxng | Private web search. The helper asks it, and the agent never reaches it |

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
