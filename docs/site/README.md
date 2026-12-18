# The AGNTI documents area

The source of `docs.agnti.ai`. **Not live yet.**

Astro with Starlight: static pages, built-in search that runs in the browser with no outside service, light and dark. Not part of the app's npm workspaces: it has its own `package.json` and lockfile, so the app's installs and CI stay small.

| Path | What it is |
|---|---|
| `src/content/docs/` | The pages, in Markdown. One folder per sidebar group: `start`, `use`, `run`, `build` |
| `src/content/docs/reference/` | Made at build time from the published list of `../*.md` (the repository's developer docs). Not committed |
| `public/fonts/` | Made at build time from `apps/web/public/fonts`. Not committed |
| `scripts/sync.mjs` | Runs before the build and before `dev`: the two copies above |
| `scripts/llms.mjs` | Runs after the build: every page as `.md`, `/llms.txt` and `/llms-full.txt` |
| `src/styles/agnti.css` | The app's design tokens, mapped onto Starlight |
| `src/components/PageTitle.astro` | The title, plus "This page as Markdown" and a copy button |
| `wrangler.jsonc` | Cloudflare settings: `dist/` as static assets, no Worker code |

## Build

```
npm ci
npm run build
```

`npm run dev` runs the copies, then starts the local dev server. `npm run sync` runs only the copies. `npm run preview` serves `dist/` locally.

## Writing rules

- Describe only what exists in `main`. Mark anything planned **Planned**, with no date.
- One kind of page each: tutorial, how-to, reference or explanation.
- No machine names, addresses, personal names or private details. Roles only.
- No vendor or product names of AI companies: the repository's checks refuse them here. Say what a part does, and link to the third-party list in Reference.
- Dates as "the 5th" or "15th December".
- A change that alters behaviour updates its page in the same commit.

<!-- checked against the code: 17th December -->
