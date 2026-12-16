---
title: Get started
description: There is nothing to install yet. How to build AGNTI from source and try it with made-up data.
sidebar:
  order: 3
---

## Nothing to install yet

AGNTI is in development. There is no release, no installer and no supported version.

What follows is for people who want to build it from source and look around.

## What you need

- **Node 22.18 or newer.** Node runs the server's TypeScript directly; the server needs no packages.
- **npm**, for the web app's packages.
- **git**, to get the source.

These come from `docs/DEVELOPING.md` and the root `package.json`.

## Build from source

1. Get the source from the public repository.

   ```
   git clone <repository> agnti
   cd agnti
   ```

2. Install the packages at the repository root. Versions are exact and install scripts are off.

   ```
   npm install
   ```

3. Build the web app.

   ```
   npm run build:web
   ```

4. Run the tests.

   ```
   npm test
   ```

The repository checks run on every tracked file with `npm run check`. Type-checking the web app is `npm run typecheck:web`.

## Run it with made-up data

Start the server with a data folder **outside every repository**. The server refuses a folder inside a git repository. Use `AGNTI_DATA_DIR` to name that folder.

```
AGNTI_DATA_DIR=<folder> npm start
```

The server and the built app open at `http://127.0.0.1:4317`. On first start the server writes a sign-in code to `sign-in-code.txt` in the data folder; type it once to sign in.

Use made-up data only. It is not ready for a real record.

## Turn on the checks before your first commit

The checks run before every commit and again on every push to `main`. Turn on the repository hooks and point the list at a file outside the repository:

```
git config core.hooksPath .githooks
git config agnti.denylist /path/to/your/private-list.txt
```

The private list holds names that must never appear: people, machines, places. One name per line. The checks report a match by its line number in your list, never by the name.

## Next

- [Concepts](/start/concepts/) for the parts of AGNTI and how they fit together.
- [Chat](/use/chat/) to use the app.
- [Developing](/reference/developing/) for the commands and the repository layout.

## Where this is in the code

- `docs/DEVELOPING.md`
- `package.json`
- `apps/server/README.md`
- `apps/server/src/main.ts`
- `tools/checks/run.mjs`
