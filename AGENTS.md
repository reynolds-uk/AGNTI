# AGENTS.md

A person and a coding agent both start here. It says how the code fits together, where to add things, and the rules.
[Developing](docs/DEVELOPING.md) goes from a clone to a running copy and a passing test.

## What AGNTI is

AGNTI is an app that one person runs on their own computer and opens from their phone. It keeps their projects and notes, answers with the AIs they choose, does standing jobs while they are away, and has AIs change their software. The [guide](docs/guide/README.md) says what each part does, and [What works today](docs/guide/what-works.md) how far each one has been proved.

## How it fits together

- **The server** (`apps/server`) is one Node process with no packages. It signs the owner in, answers the API, keeps the notes in one SQLite file, and serves the built web app. It starts at `src/main.ts`, and `src/http/server.ts` puts the parts together.
- **The web app** (`apps/web`) is React. It talks to the server's API and to nothing else.
- **The AI door** (`packages/engines/src/ai-door`) is a second, small process on the same computer. It runs the AI companies' own programs, for a plan the owner already pays for. The server calls it on `127.0.0.1`.
- **`packages/shared`** holds rules that more than one part uses, such as due dates and what a change to code may touch.
- **`setup`** and `tools/setup.mjs` build it, start it and update it.
- **Jobs on a second computer** are `apps/helper`, `apps/gateway` and `packages/isolation`. They are built and not switched on.

| What it does | On the server, in `apps/server/src` | In the web app, in `apps/web/src` |
|---|---|---|
| Notes, search, backup, export | `record/`, `packs/` | `project-page.tsx`, `item-reader.tsx`, `bring-in.tsx` |
| Asking an AI | `chat/`, `ais/`, `model/` | `screens/Chat.tsx`, `ais.tsx` |
| Where each project stands | `brief/` | `project-brief.tsx`, `across.tsx` |
| Standing jobs | `standing/` | `standing.tsx` |
| Building software | `building/`, and `ai-door/build.ts` in the AI door | `building.tsx`, `change-page.tsx` |
| Calendar and mail, for reading only | `calendar/`, `mail/` | `connect-account.tsx`, `accounts.tsx`, `calendar-page.tsx`, `mail-page.tsx` |
| Today and phone notices | `attention/`, `notify/` | `screens/Today.tsx`, `phone-notices.tsx`, `public/sw.js` |
| Jobs on a second computer | `jobs/` | `work.tsx`, `new-job.tsx` |
| Letting another AI app read notes | `mcp/` | `system-notes.tsx` |
| Signing in | `auth/`, `http/sign-in.ts`, `http/sessions.ts` | `screens/SignIn.tsx` |
| Settings | `settings/` | `settings-page.tsx`, `system-settings.tsx` |

Most files say what they are for in their first lines. [How a question is answered](docs/CHAT.md), [How AGNTI runs an agent](docs/ENGINES.md) and [apps/server](apps/server/README.md) say more.

**Old names in the code.** The *Record* is the server and its notes. The *workshop* is the second computer that runs jobs. A *factory* is a program outside AGNTI that builds software from a folder of task files; `factory/` on the server, the `factory*` files in the web app and `tools/factory-*.mjs` read and write that folder. The app shows its screen only where `AGNTI_FACTORY_FILE` or `AGNTI_FACTORIES` is set. Don't use these words for anything new.

## Where to add something

**An AI company that gives out keys.** Add an entry to `apps/server/src/ais/adapters/companies.ts`: its name, its address and the page where a key is made. One that speaks the common chat format (`/chat/completions`) needs no code at all, because its address can be typed in the app. Test: `apps/server/test/ais.test.ts`.

**A company's own program, for a plan.** Add an entry to `TOOLS` in `packages/engines/src/ai-door/tools.ts`, and a reader for what it prints in `readers.ts` beside it. If its own tools can't be switched off for sure, mark it `loose`. Test: `packages/engines/test/ai-door.test.ts`. [The AI tools the door can run](packages/engines/AI-TOOLS.md) says what each run is given, and how to add a program without code.

For either, add the name to `tools/checks/vendors.txt`, and to `docs/guide/connect.md` and `docs/guide/works-with.md`.

**A screen.**

1. Give it an address in `apps/web/src/route-model.ts`.
2. Write the component in a file of its own. If the first screen does not need it, load it through `lazy.tsx`. Show it from `App.tsx`.
3. Put its rules and longer words in a `<name>-model.ts` file. The tests run in Node, which can't load `.tsx`, so what is in a model file can be tested.
4. If it has a raw `<button>` or `<a>`, add the file to the lists in `thumb-newest-sheets.test.ts` and `keys-newest-sheets.test.ts`, in `apps/web/test`.

**An API route.**

1. Add it in `apps/server/src/http/server.ts`, inside `api()` and below the line that answers "sign in first". A group of routes goes in a `routes.ts` in its own folder, as in `standing/`, and `server.ts` passes requests to it.
2. Name the fields a body may hold. Any other field is refused.
3. Add it to the list in `apps/server/test/api-signin-all.test.ts`. The test there fails when one is forgotten.
4. Call it from `apps/web/src/api.ts`, and add the call to `apps/web/test/api-second-reader.test.ts`. A route that no screen uses needs its reason in `routes-have-a-screen.test.ts`, in the same folder.

**A setting.** Add it to `apps/server/src/settings/registry.ts` and to `deploy/record/record.env.example`. Then run `node tools/settings.mjs page > docs/SETTINGS.md`, which makes the page of settings anew.

**A page of the guide.** Add `docs/guide/<name>.md`, and list it under Contents in `docs/guide/README.md`. If the app links to it, add the name to `apps/web/src/guide.ts`.

## How to check your work

One test file, or one test by its name:

```
node --test apps/server/test/record.test.ts
node --test --test-name-pattern="every API route" apps/server/test/api-signin-all.test.ts
```

Before a change is done, each of these must exit 0:

```
npm run check
npm test
npm run typecheck:web
npm run build:web
```

`npm test` leaves out the tests in `tools/`, which `node --test --test-timeout=300000 "tools/*.test.mjs"` runs. While you work, run those of a tool you change, such as `node --test tools/settings.test.mjs`. For the web app, also run `node tools/design-check.mjs --strict` and `node tools/a11y-check.mjs --strict`. After a change to the server, run `node tools/typecheck-server.mjs`; its first lines say what it wants.

## Rules for this repository

1. This is a public project. Never add personal names, email addresses, machine names, network addresses, home folders, secrets or keys. The checks refuse those they can recognise. The owner's own name is allowed in three places, because he asked for it: the copyright line in `NOTICE`, the line in `README.md` that says who created AGNTI, and the author in `CITATION.cff`.
2. Names of AI vendors and their products appear only in `packages/engines/`, `packages/isolation/`, folders named `adapters/`, `docs/guide/`, `docs/THIRD-PARTY.md`, `README.md`, `CITATION.cff` and `NOTICE`. The whole list is `VENDOR_ALLOWED` in `tools/checks/run.mjs`.
3. Do not add a new package without pinning it to an exact version and listing it in `docs/THIRD-PARTY.md`. Prefer no new dependency: use Node's built-in modules first.
4. TypeScript runs with Node's type stripping: no `enum`, no constructor parameter properties, `.ts` extensions in imports, `import type` for types.
5. The web app uses the design system: tokens in `apps/web/src/tokens.css`, components in `apps/web/src/ui.tsx` and `apps/web/src/overlays.tsx`. No raw colours or sizes. Touch targets at least 44 px wide and tall. Every state: rest, hover, pressed, focus, disabled.
6. Dates on screen go through `apps/web/src/dates.ts` (e.g. "the 5th of January").
7. Agents do not commit, push or open pull requests. A person reviews and pushes.
8. Safety code (`apps/helper`, `apps/gateway`, `packages/isolation`) is read by a reviewer before it is switched on. Do not loosen a check to make a test pass.
9. The guide is `docs/guide/`, published at [agnti.ai/docs](https://agnti.ai/docs). A change that alters what a person sees or does updates its page there in the same commit. A page says only what is so, and `docs/guide/what-works.md` says how far each part has been proved.

## Where to read more

- [Developing](docs/DEVELOPING.md)
- [How a question is answered](docs/CHAT.md)
- [How AGNTI runs an agent](docs/ENGINES.md) and [the gateway](docs/GATEWAY.md)
- [Project Packs](docs/PACKS.md), the format for notes in files
- [The factory contract](docs/FACTORY.md), the files between AGNTI and a program that builds software from a list of tasks
- [Every setting](docs/SETTINGS.md)
- [Security policy](docs/SECURITY.md)
- [Third-party software](docs/THIRD-PARTY.md)
