---
title: Try it in a minute
description: Start AGNTI on one machine with an invented record and remove it when you are done.
sidebar:
  order: 4
---

To see AGNTI quickly on one machine, without touching your own record or settings, build the web app once and run one command:

```
npm run build:web
node tools/try-it.mjs
```

The command makes a fresh folder under the system temporary folder, loads the invented sample pack from `packs/sample` into a new record there, and starts the Record role on `127.0.0.1`, on port `4517`. It prints three lines: the address to open, the sign-in code it made, and what Ctrl-C does:

```
Open http://127.0.0.1:4517
Sign in with code: <the code it made>
Ctrl-C stops it and removes the folder
```

Open the address in your browser on the same machine and type that code into the sign-in screen. The temporary record holds the sample garden project, so there is something to search and ask about at once. Nothing is written outside the temporary folder, and the folder is removed when you stop the command.

If the web app has not been built yet, the command prints `Run npm run build:web first` and exits with status 1 without making a folder. If port `4517` is already in use, choose another:

```
node tools/try-it.mjs --port 4518
```

## Optional local model

The command sets no helper link and no model by default. To use a model running on this same machine, pass both its address and its name:

```
node tools/try-it.mjs --model-url http://127.0.0.1:11434 --model <model name>
```

The address must be `http://` on `127.0.0.1`, `localhost` or `[::1]` with a port, and no path. The command refuses an address for another machine and never connects to one. It also ignores any `AGNTI_` settings in your environment, so your own setup is not used.

When you press Ctrl-C, the server stops and the temporary folder is removed. Nothing from the trial stays in your own data folder.

## Next

- [Get started](/start/install/) for a permanent install and your own data folder.
- [Your first day](/start/first-day/) for what to try once you are signed in.
- [Knowledge packs](/use/packs/) to make a pack of your own.

<!-- checked against the code: 23rd December -->
