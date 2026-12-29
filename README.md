# AGNTI

**The layer you own.**

AGNTI is the part of AI that should belong to you.
It is an open-source app that runs on a machine you own, and it keeps five things there.
Any agent engine or model plugs in underneath, and you can swap one for another without losing what AGNTI keeps.
It is made for one person who runs several projects.

The agent work underneath is done by other open-source projects.
[The third-party list](docs/THIRD-PARTY.md#agents-and-tools-agnti-is-built-to-run) names each one and says how far it is connected today.

| Part | What it keeps on your machine |
|---|---|
| Record | Your notes, decisions, facts and promises, each with its source |
| Attention | One short list a day of what needs you |
| Rules | What each agent may read, change and send |
| Money | A budget on every job, and your yes before it spends |
| Verdict | Finished work checked from outside the agent that did it |

## What works today

You can use these parts now. The full list is in [What works today](docs/site/src/content/docs/start/what-works-today.md).

- **Record.** You keep a note, a decision, a fact or a promise. Each item keeps its source and its earlier versions, and no item is ever deleted.
- **Today.** One page shows the promises that are due and what changed since you last looked.
- **Chat.** You ask a question and the answer is written from your own record, with numbered sources. Your conversations are kept, on every device you sign in on, until you delete them. The model runs on your own machine, or you connect another AI under **System**, **Your AIs**, which sees your notes only if you say so. Chat is off until you set one up, as described below.
- **Projects and search.** You keep work and personal projects apart, and you search the whole record or one project.
- **System.** It shows the machine's status, the settings and a set-up checklist.
- **A read-only door for other AI apps.** Another AI app can search and read your record through the Model Context Protocol. The door is off until you switch it on with a key file.

These parts are built and tested. Two research jobs have run on the project's own Macs with a person watching, and the first failed its check. The tests with deliberately bad jobs passed on a Mac on the 29th of December 2026. No job has been left to run without a person watching, and there is no guide to set these parts up yet, so treat them as not ready for you:

- **Jobs run by agents inside a sandbox.** You can write a job down and set its budget. With no second machine set up to run it, it waits in the queue.
- **The spending gate.** It caps what a job may spend on a model. Only a free local model has been used so far.
- **The verdict.** It checks a finished research job against the files or the web pages it read.

## Start here

These steps put AGNTI on one machine. You need a Mac or a Linux machine with a terminal and a web browser.
You also need git, npm and Node 22.18 or newer. The project's own checks run on Node 26.13.1.

Get the code, install the web app's packages and build the screens. The server itself needs no packages.
The address to clone is the one in your browser's address bar when you are on this repository's front page.

```
git clone <address of this repository> agnti
cd agnti
npm ci
npm run build:web
```

Make a private folder for your record, then start the server.
The folder must be outside every git repository, and the server refuses to start if it is inside one.

```
mkdir -p ~/.agnti-data
chmod 700 ~/.agnti-data
AGNTI_DATA_DIR=~/.agnti-data npm start
```

The server prints its address, `http://127.0.0.1:4317`, and keeps running until you press Ctrl+C. Open the address in a browser on the same machine.
If the server says the port is already in use, type `AGNTI_PORT=4318` in front of `npm start` as well and open `http://127.0.0.1:4318`.
Every setting is typed in front of `npm start` on the same line in this way. The server reads no settings file.

### Sign in

The server wrote a sign-in code into the data folder when it first started. Read it in a second terminal:

```
cat ~/.agnti-data/sign-in-code.txt
```

Type the code into the **Sign-in code** field and choose **Sign in**. Anyone who has the code can open your record, so do not paste it anywhere else.
If a step fails, the install doctor prints one `ok:` or `problem:` line for each thing it checks:

```
AGNTI_DATA_DIR=~/.agnti-data npm run doctor
```

To look at AGNTI with made-up data first, run `node tools/try-it.mjs` after the build.
It makes a temporary record, prints an address and a sign-in code, and removes the record when you press Ctrl+C.

### Switch Chat on

Chat needs a model server, which is a program that runs a model on your own machine. AGNTI does not install or start one.
Any model server will do if it listens on this machine and answers the common chat requests at `/v1/models` and `/v1/chat/completions`.
The one AGNTI's own Chat has been run with is named in the [third-party list](docs/THIRD-PARTY.md#model-servers).
Install one, download a model with it and leave it running. Then ask it for the names of its models:

```
curl http://127.0.0.1:11434/v1/models
```

Stop AGNTI with Ctrl+C and start it again with one of those names:

```
AGNTI_DATA_DIR=~/.agnti-data AGNTI_MODEL=<model name> npm start
```

AGNTI looks for the model server at `http://127.0.0.1:11434`. If yours listens on another port, type `AGNTI_MODEL_URL=http://127.0.0.1:<port>` on the same line.
The lines printed at the start then include `Chat model: <model name> answering`. If they say `Chat model: not reachable (<model name>)`, the model server is not running at that address.

The System screen also has a **Chat model** setting, which lists the model server's models and needs no restart.
It accepts a model only while the model server is running at the address above. With none running, it refuses the change and says where it looked.
You can try again as soon as the model server is running. The address cannot be changed in the app.

## Bring your notes in

You can type notes into the app. **Bring in notes** on Projects takes text and Markdown files, and **Look around with the sample** on Today loads a made-up project that you can take out again.
A whole folder of files is loaded with commands. The folder must be outside every git repository.
These three commands load a folder of Markdown notes. Replace `~/notes` with your folder:

```
node apps/server/src/packs/from-folder-cli.ts --folder ~/notes --project "My notes" --write
node apps/server/src/packs/cli.ts check ~/notes
node apps/server/src/packs/cli.ts ~/notes ~/.agnti-data
```

The first of these writes one file, `pack.json`, into the notes folder and changes none of your notes.
With these commands only bullet points and numbered lines become items. Add `--paragraphs` to the first one to bring in paragraphs too, as **Bring in notes** in the app does. Each command says how many lines it left out of each file.

## Docs

The docs site is not live yet, so the pages are files in this repository. Links inside those pages are written for the site and do not open from a file, so use this table.

| Page | File |
|---|---|
| Install, step by step | [start/install.md](docs/site/src/content/docs/start/install.md) |
| Try it in a minute | [start/try-it.md](docs/site/src/content/docs/start/try-it.md) |
| Your first day and key concepts | [start/first-day.md](docs/site/src/content/docs/start/first-day.md), [start/concepts.md](docs/site/src/content/docs/start/concepts.md) |
| Chat models and every setting | [run/models.md](docs/site/src/content/docs/run/models.md), [run/configuration.md](docs/site/src/content/docs/run/configuration.md) |
| Backups and upgrading | [run/backups.md](docs/site/src/content/docs/run/backups.md), [start/upgrade.md](docs/site/src/content/docs/start/upgrade.md) |
| Security and developing | [docs/SECURITY.md](docs/SECURITY.md), [docs/DEVELOPING.md](docs/DEVELOPING.md) |

## Tests

```
npm test
```

This runs Node's test runner over `tools/checks/test`, `packages/*/test` and `apps/*/test`, and takes about five minutes.
Run it as an ordinary user, because nine tests of file permissions fail for root. `npm run check` looks through every tracked file for secrets, personal details and product names.

## Licence

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party parts are listed in [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).
AGNTI is an independent project. It is not affiliated with, endorsed by or sponsored by any company or product it works with.

## Status

In development. One person builds AGNTI, and it comes with no support.

<!-- checked against the code: 28th December -->
