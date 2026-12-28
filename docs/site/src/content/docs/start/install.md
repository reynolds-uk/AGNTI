---
title: Get started
description: A clean install of the Record role on one Mac, step by step.
sidebar:
  order: 3
---

These are the steps for a clean install of the Record role on one Mac. Each step names the command, what it does, what you should see when it worked, and the most likely thing that goes wrong and its fix.

To try AGNTI first with an invented record and no setup, see [Try it in a minute](/start/try-it/).

## 1. Check what you need

- **Node 22.18 or newer** (`node --version`). Node runs the server's TypeScript directly; the server needs no packages.
- **npm** (`npm --version`), for the web app's packages and the repository scripts.
- **git** (`git --version`), to get the source.

What you should see: each command prints a version number, and the Node version starts at `v22.18` or a higher major version.
If it goes wrong: a command says it was not found, or Node is older than 22.18. Install the missing tool (for Node, a release of 22.18 or newer) and open a new terminal so the new version is on your path.

## 2. Get the code

Go to the folder you want the repository in, then:

```
git clone <repository> agnti
cd agnti
```

Replace `<repository>` with the repository's address. This copies the repository and moves you into it.

What you should see: git reports `Cloning into 'agnti'...` and returns to the prompt; `ls` shows `package.json` and the folders of the repository.
If it goes wrong: git says the destination path already exists and is not empty. Pick another folder name, or remove the old folder first, then run the two commands again.

## 3. Install the packages

```
npm ci
```

This installs the exact versions in the lockfile. The repository's `.npmrc` turns install scripts off, so no package can run code while it is installed.

What you should see: npm prints the packages it added and returns to the prompt without an error.
If it goes wrong: npm cannot reach the package registry or stops with a network error. Check your connection and run `npm ci` again from the repository root, the folder with `package.json`.

## 4. Build the web app and run the tests

```
npm run build:web
npm test
```

The first command builds the web app into `apps/web/dist`. The second runs the test suite.

What you should see: the build finishes without an error and creates `apps/web/dist`. The test run prints counts for tests, passed and failed, with no failures. Both commands exit 0.
If it goes wrong: a command stops because `node_modules` is missing or Node is too old. Check `node --version` is 22.18 or newer, run `npm ci` again, and run both commands from the repository root.

## 5. Make a data folder

Choose a folder **outside** the repository. The server refuses a folder inside a git repository.

```
mkdir -p ~/.agnti-data
chmod 700 ~/.agnti-data
```

This creates the folder and lets only your user read and write it. The record, the sign-in code and saved sign-ins live here.

What you should see: both commands print nothing and return to the prompt. `ls -ld ~/.agnti-data` starts with `drwx------` and shows your user as the owner.
If it goes wrong: the server stops with an error saying the data folder must be outside any repository. Your folder is inside a git working copy; choose a folder outside every repository and run the two commands there.

## 6. Start the server

```
AGNTI_DATA_DIR=~/.agnti-data npm start
```

This starts the Record role and serves the built app. It prints the address it listens on, by default `http://127.0.0.1:4317`, and the path of the sign-in code file. Open that address in your browser on the same Mac.

What you should see: two lines, then the server keeps running until you stop it with Ctrl+C:

```
AGNTI is running at http://127.0.0.1:4317
Sign-in code: in <data folder>/sign-in-code.txt
```

The second line gives the path only, not the code. The browser shows the sign-in screen with a **Sign-in code** field and a **Sign in** button.
If it goes wrong: the server stops with an error about the port already being in use. Another program is using 4317; choose another port for the server, for example:

```
AGNTI_DATA_DIR=~/.agnti-data AGNTI_PORT=4318 npm start
```

Then open `http://127.0.0.1:4318` instead. If the browser says the app is not built, run `npm run build:web` from step 4, stop the server with Ctrl+C, start it again, and reload the page.

## 7. Sign in

On first start the server writes a sign-in code to `sign-in-code.txt` in the data folder. The line `Sign-in code: in ...` from step 6 gives its path. Read it in your own terminal:

```
cat ~/.agnti-data/sign-in-code.txt
```

The file holds one line: 20 letters and digits in four groups of five, separated by hyphens. Read it without sharing it. Never paste it into a chat, document, message, issue or anyone else's terminal; anyone who has the code can sign in to your record. If it is ever seen by someone else, delete `sign-in-code.txt`, restart the server to make a new code, and sign in again.

Type the code into the **Sign-in code** field on the sign-in screen and choose **Sign in**. Your session lasts 12 hours on that device.

What you should see: after a correct code you land on **Today**, the sign-in screen closes, and the tab bar shows **Today**, **Chat**, **Projects** and **Work**.
If it goes wrong: a wrong code shows `That code isn't right. Check it and try again.`, and a 6th try in the same minute shows `Too many tries. Wait a minute, then try again.` Check the code with `cat ~/.agnti-data/sign-in-code.txt` again and type it carefully; wait a minute before trying again after five tries. If you changed the file, restart the server, because it reads the code once at start.

## 8. Optional settings

Each setting is plain text given to the server when it starts. The server reads these once at start, so restart it after changing them. AGNTI cannot install or start a model, a push service or the Workshop role for you.

- **Local chat model:** run a model server on the same machine yourself, then set `AGNTI_MODEL` to the model name that server lists. Set `AGNTI_MODEL_URL` too if the server does not listen at the default `http://127.0.0.1:11434`. The other chat settings are in `deploy/record/chat.env.example`. See [Models and providers](/run/models/) and [Configuration](/run/configuration/). What you should see: after a restart, Chat answers questions. If it goes wrong: the Chat screen says `The model is not running.`; start your local model server at `AGNTI_MODEL_URL`, or fix the name or address, and restart the server.
- **Phone access and Face ID:** the default server listens on `127.0.0.1` only and speaks HTTP, so only this Mac can reach it. To use AGNTI from a phone, put your own HTTPS proxy in front of the server, set `AGNTI_ORIGINS` to that exact `https://` origin, and set `AGNTI_SECURE=1`; if the proxy does not run on this Mac, also set `AGNTI_HOST` to an address it can reach. `AGNTI_RP_ID` defaults to that origin's host name. AGNTI does not provide a certificate or change your Mac's network and firewall settings. See [Configuration](/run/configuration/) and [Approvals](/use/approvals/). If it goes wrong: the phone cannot load the page; check the proxy, confirm the server is listening on an address the proxy can reach, and check the Mac's firewall.
- **Push:** set `AGNTI_PUSH_URL` to an `https://` address with one topic path. See [Configuration](/run/configuration/). If it goes wrong: the server prints `push off: <reason>` and keeps running with push off; fix the address and restart.
- **Workshop link:** set `AGNTI_HELPER_URL` to the helper's address and the other helper settings; the link is off when it is unset. The Workshop role is not switched on yet; the helper's door runs against a stand-in today and real engines are **Planned**. See [The helper link](/run/helper-link/). If it goes wrong: the server prints `helper link off: <reason>` and keeps running with the link off; fix the named setting and restart.

## 9. Keep it running as a service

On a Mac you can start the Record at sign-in and keep it running with a launchd user agent. `deploy/record/agnti-record.plist.example` is the template. Copy it to a private file, change its repository folder and data folder paths, and load it as your own user, never with `sudo`. This uses your Mac's own launchd settings, which AGNTI does not change for you. See [Keeping it running](/run/record-service/) for the full file and the load, check and stop commands.

What you should see: the `launchctl print` command on that page shows the job is loaded and running, and the address from step 6 opens the sign-in screen.
If it goes wrong: the service does not start. Read `record.err.log` in the data folder; the usual cause is a path in your copied file still pointing at the example folder or not matching the repository and data folder from steps 2 and 5.

## Next

- [Try it in a minute](/start/try-it/) to see AGNTI with an invented record and no setup.
- [Your first day](/start/first-day/) to sign in and try the app.
- [Concepts](/start/concepts/) for the parts of AGNTI and how they fit together.
- [Configuration](/run/configuration/) for every setting the server reads.
- [Using Chat](/use/chat/) to use the app.

*Checked against the code on the 23rd of December 2026.*
