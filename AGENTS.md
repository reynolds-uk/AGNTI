# AGENTS.md

This file is the entry point for any coding agent working on AGNTI.
Read it first, then read the files it points to.

## What AGNTI is

AGNTI is a self-hosted app for people who run several projects.
It keeps your record: knowledge, decisions and commitments, each with its source.
The engines and models underneath are borrowed, and each one can be replaced.

## Layout

| Folder | Holds |
|---|---|
| `apps/web` | The wrapper: screens, components and the design system |
| `apps/server` | The Record role; reads/writes data using Node's built-in SQLite |
| `apps/helper` | The Workshop role; starts and stops jobs |
| `apps/gateway` | The model gateway: the only way a job reaches a model. One key per job with a budget; runs as its own user, outside the sandbox. |
| `packages/shared` | The job manifest, its schema and the job stages |
| `packages/engines` | Engine adapters; vendor-specific code lives here |
| `packages/isolation` | Isolation adapters; vendor-specific code lives here |
| `packages/checks` | Built-in checks that run outside the agent |
| `packs` | The sample Project Pack |
| `deploy` | Service file templates and install scripts |
| `docs` | This project's documentation: developing, security, third-party |
| `docs/site` | The documents area (docs.agnti.ai): its own `package.json` and lockfile, not a workspace. Build: `cd docs/site && npm ci && npm run build` |
| `tools/checks` | The repository checks and their tests |

## How to check your work

Run these in order at the repository root.

```
npm test                    # Runs the test suite.
npm run typecheck:web       # Type-checks the web app (apps/web).
node tools/checks/run.mjs --all   # Runs all repository checks on tracked files.
npm run build:web           # Builds the web app into apps/web/dist.
```

Every command must exit 0 before you consider your change complete.

## Rules for this repository

1. This is a public project. Never add personal names, email addresses, machine names, network addresses, home folders, secrets or keys. The checks refuse them.
2. Company and product names of AI vendors appear only inside adapters (`packages/engines/`, `packages/isolation/`, folders named `adapters/`), `docs/THIRD-PARTY.md` and `NOTICE`.
3. Do not add a new package without pinning it to an exact version and listing it in `docs/THIRD-PARTY.md`. Prefer no new dependency: use Node's built-in modules first.
4. TypeScript runs with Node's type stripping: no `enum`, no constructor parameter properties, `.ts` extensions in imports, `import type` for types.
5. The web app uses the design system: tokens in `apps/web/src/tokens.css`, components in `apps/web/src/ui.tsx`, `apps/web/src/overlays.tsx` and `apps/web/src/work.tsx`. No raw colours or sizes. Touch targets at least 44 px wide and tall. Every state: rest, hover, pressed, focus, disabled.
6. Dates on screen go through `apps/web/src/dates.ts` (e.g. "the 5th", "15th December").
7. Agents do not commit, push or open pull requests. A person reviews and pushes.
8. Safety code (`apps/helper`, `apps/gateway`, `packages/isolation`) is read by a reviewer before it is switched on. Do not loosen a check to make a test pass.
9. A change that alters behaviour updates its page in `docs/site/src/content/docs/` in the same commit. Pages describe only what exists in `main`; anything else is marked **Planned**.

## Where to read more

- Project overview: [README.md](README.md)
- Developing: [docs/DEVELOPING.md](docs/DEVELOPING.md)
- Security policy: [docs/SECURITY.md](docs/SECURITY.md)
- Third-party list: [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md)

<!-- checked against the code: 17th December -->
