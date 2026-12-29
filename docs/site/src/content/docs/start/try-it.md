---
title: Try it in a minute
description: The quickest way to look at AGNTI before installing, with an invented record you can remove when you are done.
sidebar:
  order: 4
---

This is the quickest way to look at AGNTI before installing. It needs no data folder and does not touch your own record or settings. Get the code first (the `git clone` line of [Get started](/start/install/)). Then, from the repository root, install the packages once, build the web app once and run one command:

```
npm ci
npm run build:web
node tools/try-it.mjs
```

The command makes a fresh folder under the system temporary folder, loads the invented sample pack from `packs/sample` into a new record there, and starts the Record role on `127.0.0.1`, on port `4517`. It prints the address, the sign-in line, a line saying how to stop it and a **Things to try** list of eight short suggestions:

```
Open http://127.0.0.1:4517
Sign in with code: <the code it made>
Ctrl-C stops it and removes the folder
Things to try
- On a project's page, open an item, tap "Correct", set "Project" to Holiday plans, then "Save"
- Account sheet, open "Marked wrong", then tap "Settled" on a note
- Use "Add a note" or press n on a desk; pick "Note", set "Confidential" to "On", then "Save"
- On a project's page, tap "Rename", type a new name, then "Save"
- On a desk, press ⌘K or Ctrl+K for the command palette; type a project's name and pick "Project:"
- /today: promises due now and what changed since you last looked
- /projects: four projects with different amounts; open one for its items
- Account sheet, "Factory", then open a change under "Waiting to be applied" for "Review a change"
```

If the code was not newly made, the second line says `Sign in with the code in the temporary folder` instead. Every suggestion names a screen address the app routes, a key the app handles or words a screen shows. Open the address in your browser on the same machine, type that code into the **Sign-in code** field and choose **Sign in**. The temporary record holds the invented sample pack, **Sample garden project with measurements, supplier quotes and joinery notes**, with 4 files and 30 items, so there is something to search at once and its source titles are long enough for the item reader. By default it also holds a demo week: three more invented projects, **Building firm's week** with 20 items, **Family's week** with 14 items and **Holiday plans** with 5 items (one moved from **Family's week**); one confidential item; two notes marked wrong; five promises dated from today (one overdue, two due today and two later); decisions that supersede older ones; a long item and a short note for the item reader; plenty made in the last two days for **Since you last looked**; one schedule; and the editable setting `AGNTI_CONTEXT_WORDS` changed to `900`, so the System screen shows a changed value. The demo also includes two made-up factories, so the **Factory** sheet has two factories to choose between. The first has a status file showing one running task, four waiting, six recent results and three changes waiting to be applied, one task that needs a person, a folder of three made-up changes to review and an empty inbox. The second, **desk-two**, has a status file with different plain made-up work, an empty inbox and two small changes waiting to be applied. Open the gallery address to see every screen in every state with made-up data. Chat is off unless you give the command a model. The command writes nothing to your own data folder or inside the repository, and the temporary folder is removed when you stop it.

## Options

Each option that takes a value accepts either `--option value` or `--option=value`:

| Option | What it does |
|---|---|
| `--demo` | Adds the invented demo week. It is on by default, so this flag only makes that explicit. |
| `--no-demo` | Leaves only the sample pack's Garden room project with its 4 files and 30 items, with no demo week, no schedule, no changed setting and no factory. |
| `--port <n>` | Listens on this port instead of `4517`; must be a whole number from 1 to 65535. A busy port prints `port <n> is already in use` and exits with code 1 without making a folder. |
| `--model-url <address>` and `--model <name>` | Both are needed together to turn on Chat with a model on this same machine. Giving only one prints `pass both --model-url and --model to use a model on this machine` and exits with code 1. |
| `--model-key-file <path>` | Reads the model's key from the absolute path of a plain file, not a link, owned by your user and readable only by your user (mode 600 or stricter), one line and at most 16 KB. Used with `--model-url` and `--model`; without `--model-url` it prints `--model-key-file needs --model-url` and exits with code 1. |
| `--model-header "<Name: value>"` | Sends one extra header to the model; repeat for more, up to 20. `Authorization`, `Content-Type`, `Host` and `Content-Length` are refused. Used with `--model-url` and `--model`; without `--model-url` it prints `--model-header needs --model-url` and exits with code 1. |
| `--help` or `-h` | Prints usage and exits with code 0. |

For another port:

```
node tools/try-it.mjs --port 4518
```

For only the sample pack:

```
node tools/try-it.mjs --no-demo
```

For a local model:

```
node tools/try-it.mjs --model-url http://127.0.0.1:11434 --model <model name>
```

The address must start with `http://`, name `127.0.0.1`, `localhost` or `[::1]` with a port from 1 to 65535, and carry no path (a single trailing slash is allowed), query, fragment, user or password. The command refuses an address for another machine before making a folder and never connects to one. It ignores any `AGNTI_` settings in your environment except the model options you pass here, so your own setup is not used.

If the web app has not been built yet, the command prints `Run npm run build:web first` on standard error and exits with code 1 without making a folder. Any other bad option prints a plain message on standard error and exits with code 1.

## Stopping

Press Ctrl-C (or send SIGTERM) to stop the server and remove the temporary folder. Nothing from the trial stays in your own data folder.

## Next

- [Get started](/start/install/) for a permanent install and your own data folder.
- [Your first day](/start/first-day/) for what to try once you are signed in.
- [Knowledge packs](/use/packs/) to make a pack of your own.

*Checked against the code on the 28th of December 2026.*
