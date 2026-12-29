---
title: Set up by hand
description: Every step of running AGNTI yourself, without ./setup, and the two-machine option for people who want the roles separated.
sidebar:
  order: 9
---

[Get started](/start/install/) sets AGNTI up with one command. This page does the same by hand, for people who want to see each step or whose computer `./setup` does not suit. Everything runs on one machine: the server that keeps your record (these pages call this the Record role), the web app and, if you choose, a model for Chat. Each step names the command, what it does, what you should see when it worked, and the most likely thing that goes wrong and its fix.

## One machine

### 1. Check what you need

- **Node 22.18 or newer** (`node --version`). Node runs the server's TypeScript directly; the server needs no packages.
- **npm** (`npm --version`), for the web app's packages and the repository scripts.
- **git** (`git --version`), to get the source.

What you should see: each command prints a version number, and the Node version is `v22.18` or newer.
If it goes wrong: a command says it was not found, or Node is older than 22.18. Install the missing tool (for Node, a release of 22.18 or newer) and open a new terminal so the new version is on your path.

### 2. Get the code

Go to the folder you want the repository in, then:

```
git clone <address of this repository> agnti
cd agnti
```

The address is the one in your browser's address bar when you are on the repository's front page. This copies the repository and moves you into it.

What you should see: git reports `Cloning into 'agnti'...` and returns to the prompt; `ls` shows `package.json` and the folders of the repository.
If it goes wrong: git says the destination path already exists and is not empty. Pick another folder name, or remove the old folder first, then run the two commands again.

### 3. Install the packages

```
npm ci
```

This installs the exact versions in the lockfile. The repository's `.npmrc` turns install scripts off, so no package can run code while it is installed.

What you should see: npm prints the packages it added and returns to the prompt without an error.
If it goes wrong: npm cannot reach the package registry or stops with a network error. Check your connection and run `npm ci` again from the repository root, the folder with `package.json`.

### 4. Build the web app and run the tests

```
npm run build:web
npm test
```

The first command builds the web app into `apps/web/dist`. The second runs the test suite.

What you should see: the build finishes without an error and creates `apps/web/dist`. The test run takes about five minutes and prints counts for tests, passed and failed, with no failures. Run it as an ordinary user: as root, a few tests of file permissions fail. Both commands exit 0.
If it goes wrong: a command stops because `node_modules` is missing or Node is too old. Check `node --version` is 22.18 or newer, run `npm ci` again, and run both commands from the repository root.

### 5. Make a data folder

Choose a folder **outside** the repository. The server refuses a folder inside a git repository.

```
mkdir -p ~/.agnti-data
chmod 700 ~/.agnti-data
```

This creates the folder and lets only your user read and write it. The record, the sign-in code and saved sign-ins live here.

What you should see: both commands print nothing and return to the prompt. `ls -ld ~/.agnti-data` starts with `drwx------` and shows your user as the owner.
If it goes wrong: the server stops with an error saying the data folder must be outside any repository. Your folder is inside a git working copy; choose a folder outside every repository, make it and restrict it the same way, and use that folder for `AGNTI_DATA_DIR`.

### 6. Start the server

```
AGNTI_DATA_DIR=~/.agnti-data npm start
```

This starts the Record role and serves the built app from the same machine. It prints the address it listens on, by default `http://127.0.0.1:4317`, the path of the sign-in code file, and six lines saying where things stand. Open that address in your browser on the same machine.

What you should see: the address, the sign-in line and the six summary lines, then the server keeps running until you stop it with Ctrl+C:

```
AGNTI is running at http://127.0.0.1:4317
Sign-in code: in <data folder>/sign-in-code.txt
Version: 0.0.0
Record: sound, 0 items
Chat model: not set
Workers: none
Last backup: none yet
Settings: 0 problems
```

The second line gives the path only, not the code. The browser shows the sign-in screen with a **Sign-in code** field and a **Sign in** button.
If it goes wrong: the server stops with an error about the port already being in use. Another program is using 4317; choose another port for the server, for example:

```
AGNTI_DATA_DIR=~/.agnti-data AGNTI_PORT=4318 npm start
```

Then open `http://127.0.0.1:4318` instead. If the server prints `The app is not built` (the browser shows `The app is not built. Run: npm run build:web`), run `npm run build:web` from step 4, stop the server with Ctrl+C, start it again, and reload the page.

If the server does not start, run `AGNTI_DATA_DIR=~/.agnti-data npm run doctor`. It prints one `ok:` or `problem:` line for each thing it checks and says what to do. See [The install doctor](/run/doctor/).

### 7. Sign in

On first start the server writes a sign-in code to `sign-in-code.txt` in the data folder. The line `Sign-in code: in ...` from step 6 gives its path. Read it in your own terminal:

```
cat ~/.agnti-data/sign-in-code.txt
```

The file holds one line: 20 letters and digits in four groups of five, separated by hyphens. Read it without sharing it. Never paste it into a chat, document, message, issue or anyone else's terminal; anyone who has the code can sign in to your record. If it is ever seen by someone else, stop the server, delete `sign-in-code.txt`, start the server again to make a new code, and sign in again. A new code ends every sign-in made with the old one and takes away every Face ID and Touch ID set up here.

Type the code into the **Sign-in code** field on the sign-in screen and choose **Sign in**. That device then stays signed in while you use it. For the next one, a signed-in device can show a short code: see [Signing in](/use/sign-in/).

What you should see: after a correct code you land on **Today**, the sign-in screen closes, and the tab bar shows **Today**, **Chat**, **Projects** and **Work**.
If it goes wrong: a wrong code shows `That code isn't right. Check it and try again.`, and a 6th try in the same minute shows `Too many tries. Wait a minute, then try again.` Check the code with `cat ~/.agnti-data/sign-in-code.txt` again and type it carefully; wait a minute before trying again after five tries. If you changed the file, restart the server, because it reads the code once at start.

### 8. Switch Chat on

Chat needs a model server, which is a program that runs a model on your own machine. AGNTI does not install or start one. Any model server will do if it listens on this machine and answers the common chat requests at `/v1/models` and `/v1/chat/completions`. The part called Model servers in the [third-party list](/reference/third-party/) names the one Chat has been run against. Install one, download a model with it and leave it running.

Ask the model server for the names of its models:

```
curl http://127.0.0.1:11434/v1/models
```

What you should see: a reply with a `data` list, and the name of each model beside `id`.

Stop AGNTI with Ctrl+C and start it again with one of those names:

```
AGNTI_DATA_DIR=~/.agnti-data AGNTI_MODEL=<model name> npm start
```

AGNTI looks for the model server at `http://127.0.0.1:11434`. If yours listens on another port, type `AGNTI_MODEL_URL=http://127.0.0.1:<port>` on the same line.

What you should see: the start lines include `Chat model: <model name> answering`, and a question in Chat is answered with its sources.
If it goes wrong: the start lines say `Chat model: not reachable (<model name>)` and Chat says `The model is not running.` No model server is running at that address. Start it, wait half a minute and open Chat again; AGNTI does not need a restart for that. To test the settings without starting AGNTI, run `AGNTI_MODEL=<model name> node apps/server/src/chat/check.ts`, which prints `chat: on, model <model name>, answered in <n> ms` when it works.

The System screen also has a **Chat model** setting, which needs no restart. It accepts a model only while the model server is running at the address above. With none running it refuses the change, names the address where it looked and asks you to start a model server there; you can try again as soon as it is running. The address cannot be changed in the app.

The other chat settings are listed in [Models and providers](/run/models/) and [Configuration](/run/configuration/).

### 9. Optional settings on the same machine

Each setting listed here is read when the server starts, so restart it after changing one. On one machine there is no settings file: type each setting in front of `npm start` on the same line, as step 6 does with `AGNTI_DATA_DIR`. AGNTI cannot install or start a push service for you.

- **Phone access and Face ID:** the default server listens on `127.0.0.1` only and speaks HTTP, so only the same machine can reach it. To use AGNTI from a phone, put your own HTTPS proxy in front of the server, set `AGNTI_ORIGINS` to that exact `https://` origin, and set `AGNTI_SECURE=1`; if the proxy does not run on the same machine, also set `AGNTI_HOST` to an address it can reach. `AGNTI_RP_ID` defaults to the first allowed origin's host name, or `localhost` when no origin is set. AGNTI does not provide a certificate or change your machine's network and firewall settings. See [Configuration](/run/configuration/) and [Approvals](/use/approvals/). If it goes wrong: the phone cannot load the page; check the proxy, confirm the server is listening on an address the proxy can reach, and check the machine's firewall.
- **Push:** set `AGNTI_PUSH_URL` to an `https://` address with one topic path of 8 to 64 letters, digits, `_` or `-`, and no user, password, query or fragment. The server sends a fixed phone notice when a job asks for your yes and when a job passes or fails; it carries no text from the record, only a fixed title and a link to the item in Work. See [Configuration](/run/configuration/) and [Approvals](/use/approvals/). If the address is wrong: the server prints `push off: <reason>` and keeps running with push off; fix the address and restart.

### 10. Keep it running as a service

On Linux, `./setup` writes a service for you. By hand there is no template; leave `npm start` running in a terminal.

On a Mac you can start the Record role at sign-in and keep it running with a launchd user agent. `deploy/record/agnti-record.plist.example` is the template. Copy it to a private file, change every `/Users/example` path in it to match your repository, data folder and log files, and load it as your own user, never with `sudo`. This uses your Mac's own launchd settings, which AGNTI does not change for you. See [Keeping it running](/run/record-service/) for the full file and the load, check and stop commands.

What you should see: the `launchctl print` command on that page shows the job is loaded and running, and the address from step 6 opens the sign-in screen.
If it goes wrong: the service does not start. Read `record.err.log` in the data folder; the usual cause is a path in your copied file still pointing at the example folder or not matching the repository and data folder from steps 2 and 5.

## Two machines

People who want the record and the place jobs run kept apart, with walls between them, can run the two-machine setup instead: the Record role on one machine and the Workshop role on a second machine.

Complete steps 1 to 10 above on the machine that runs the Record role. The Workshop role is built and tested but not switched on yet. The helper link in the Record server is built and tested and off unless set; with it off, a job started in Work stays queued. These are the parts the two-machine option uses and the settings it reads:

- **On the machine that runs the Record role:** to turn the helper link on, set `AGNTI_HELPER_URL` to the helper's address, set `AGNTI_HELPER_TOKEN_PATH` to the absolute path of a token file on this machine readable only by the server's user, and set the other helper link settings from `deploy/record/record.env.example`, then restart the server. The token file holds the same 20 to 200 characters as the helper's token file. The link is off when `AGNTI_HELPER_URL` is unset or empty; a wrong value prints `helper link off: <reason>` and the server keeps running with the link off. The Record role opens the connection to the helper's door; the helper never calls back. See [The helper link](/run/helper-link/).
- **On the machine that runs the Workshop role:** clone the repository and run `npm ci` there. Keep the helper token file readable only by the helper's user, as a regular file rather than a link, holding 20 to 200 characters, and a helper config file with the fields in `apps/helper/README.md`. Open the helper's door with:

  ```
  node apps/helper/src/serve.ts <config.json>
  ```

  Start the gateway with the settings listed under [Gateway and spending caps](/run/gateway/):

  ```
  node apps/gateway/src/main.ts
  ```

- **What you should see:** on the Workshop role's machine the helper prints `helper door open at <url>` and the gateway prints `gateway: jobs at <url>, admin at <url>`. On the Record role's machine the server keeps running; with the helper link off, a job started in Work stays queued. If it goes wrong: the helper or gateway exits with status 1 and names the setting or file to fix; on the Record role's machine `helper link off: <reason>` means the named helper setting or token file needs fixing before you restart.

The walls between the two machines are the owner's to set up: AGNTI does not change your machine's firewall settings, and it does not provide the provider key file, the gateway's own user or DNS. The boundary meant to leave a job with no route to the record is **Planned** and not switched on yet. The gateway is built and not switched on yet; before it is, it needs its own user, a provider key in a file only that user can read, and outbound traffic limited to the model's host. See [Architecture](/build/architecture/) and [Security and permissions](/run/security/).

## Next

- [Try it in a minute](/start/try-it/) to see AGNTI with an invented record and no setup.
- [Your first day](/start/first-day/) to sign in and try the app.
- [Key concepts](/start/concepts/) for the parts of AGNTI and how they fit together.
- [Configuration](/run/configuration/) for every setting the server reads.
- [Using Chat](/use/chat/) to use the app.

## Not yet

The Workshop role and the Guard role are not switched on yet, on one machine or on two. Today the one-machine setup runs the Record role, with an optional local Chat model and optional phone notices and factory files when their settings are set. The Workshop role's helper, engine runner, sandbox and gateway are built and tested, but not switched on yet; the helper's privileged steps are under review. The Guard role is **Planned** and not switched on yet.

*Checked against the code on the 28th of December 2026.*
