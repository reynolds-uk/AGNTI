---
title: Get started
description: A clean install of the Record role on one Mac, step by step.
sidebar:
  order: 3
---

These are the steps for a clean install of the Record role on one Mac. Each step names the command, what it does and what you should see.

## 1. What you need

- **Node 22.18 or newer** (`node --version`). Node runs the server's TypeScript directly; the server needs no packages.
- **npm** (`npm --version`), for the web app's packages and the repository scripts.
- **git** (`git --version`), to get the source.

## 2. Get the code

Go to the folder you want the repository in, then:

```
git clone <repository> agnti
cd agnti
```

This copies the repository and moves you into it. Your prompt now shows the `agnti` folder.

## 3. Install the packages

```
npm ci
```

This installs the exact versions in the lockfile. The repository's `.npmrc` turns install scripts off, so no package can run code while it is installed. It ends without an error and the prompt returns.

## 4. Build the web app and run the tests

```
npm run build:web
npm test
```

The first command builds the web app into `apps/web/dist`. The second runs the test suite. All tests should pass and the commands should exit 0.

## 5. Make a data folder

Choose a folder **outside** the repository. The server refuses a folder inside a git repository.

```
mkdir -p ~/.agnti-data
chmod 700 ~/.agnti-data
```

This creates the folder and lets only your user read and write it. The record and the sign-in code live here.

## 6. Start the server

```
AGNTI_DATA_DIR=~/.agnti-data npm start
```

This starts the Record role and serves the built app. It prints the address it listens on, by default `http://127.0.0.1:4317`. Open that address in your browser.

## 7. Sign in

On first start the server writes a sign-in code to `sign-in-code.txt` in the data folder. Read it from there:

```
cat ~/.agnti-data/sign-in-code.txt
```

Type the code into the sign-in screen once. The session lasts 12 hours. Never paste the code anywhere else.

## 8. Optional

- **Local chat model:** set `AGNTI_MODEL` to a model name your local model server runs; the other chat settings are in `deploy/record/chat.env.example`. One line each. See [Configuration](/run/configuration/).
- **Push:** set `AGNTI_PUSH_URL` to an `https://` push address. See [Configuration](/run/configuration/).
- **Workshop link:** set `AGNTI_HELPER_URL` to the helper's address (and the other helper settings); the link is off when it is unset. See [The helper link](/run/helper-link/).

All of these are read at start, so restart the server after changing them.

## 9. Keep it running as a service

Keeping the server running as a service is **Planned** and is not available yet. Until then, leave the command from step 6 running in a terminal.

## Next

- [Concepts](/start/concepts/) for the parts of AGNTI and how they fit together.
- [Configuration](/run/configuration/) for every setting the server reads.
- [Chat](/use/chat/) to use the app.

<!-- checked against the code: 17th December -->
