---
title: Get started
description: Set AGNTI up on one computer with one command, then do the rest in the browser.
sidebar:
  order: 3
---

AGNTI runs on a Mac or a Linux computer of your own. One command sets it up; the rest is done in the browser. To look at it first with made-up notes, [Try it in a minute](/start/try-it/).

## 1. Get it

You need **Node 22.18 or newer**, from [nodejs.org](https://nodejs.org/en/download) (on a Mac, the macOS Installer there), and **git**. In Terminal:

```
git clone <address of this repository> ~/agnti
~/agnti/setup
```

The address is the one in your browser's address bar when you are on the repository's front page. Keep the folder where it is afterwards: AGNTI runs from it. On a Mac it cannot be inside Documents, Desktop or Downloads, because macOS keeps background programs out of those.

The command never asks for your password. It takes a few minutes the first time, and it:

- builds the app from the code you fetched;
- makes a private folder for your record, `~/.agnti-data`;
- starts AGNTI, and has it start again whenever you sign in to the computer;
- on a Mac, starts the part that can use an AI plan you already pay for;
- opens AGNTI in your browser and puts your sign-in code on the clipboard.

If something is in the way, it stops and says what to do. Running it again is safe. A Mac may tell you that `run.sh` was added as a background item: that is AGNTI, and it has to stay on. When a Mac is set to go to sleep, the command says so and names the setting that keeps it awake. When Terminal finds an old Node first and a newer one is on the computer too, the newer one is used.

To keep your record in another folder, start with `AGNTI_DATA_DIR=<folder> ~/agnti/setup`. It is remembered.

## 2. Sign in

Paste the code into the sign-in page and choose **Sign in**. Anyone who has the code can open your record, so paste it nowhere else. `~/agnti/setup code` puts it on the clipboard again.

## 3. Choose who answers

You can keep notes straight away. To ask questions, open **System**, then **Your AIs**, and pick one:

| You have | What to do |
|---|---|
| A plan with an AI company | Put that company's own tool on this computer and sign in to it. If you already use it in Terminal, AGNTI finds it. On a Mac only, for now |
| A key from an AI company | **Add an AI with a key**. The company bills you for each use |
| Neither, and a computer with memory to spare | Run a [local model](/run/models/). It is free, and nothing leaves the computer |

Press **Try it**, then **Use it for Chat**. An AI other than the local one cannot see your notes until you say so. [Your AIs](/run/your-ais/) explains each choice.

## 4. Use it on your phone

```
~/agnti/setup phone
```

This gives AGNTI an `https` address inside your own private network, never on the open internet. It uses a private network program that is free for one person; the command says where to get it if it is missing, and stops if something else already uses that address. Open the address it prints on your phone, sign in, and add it to your home screen. `~/agnti/setup phone off` undoes it, and says so if it could not. If you had set up Touch ID before, set it up again at the new address.

## Afterwards

| To | Run |
|---|---|
| Get the newest version | `~/agnti/setup update` |
| See what is running | `~/agnti/setup look` |
| Stop AGNTI and keep everything | `~/agnti/setup off` |

When a new version stores your record in a new way, AGNTI copies it first, to a file in the same folder that starts `record-before-update`. That is not a backup plan: [Backups](/run/backups/) is. An update that cannot be built goes back to the version you had.

Settings are kept in `~/.agnti-data/settings.env`. Most can be changed in the app under **System**; for the others, change the file and run `~/agnti/setup`. [Configuration](/run/configuration/) lists them all.

## Good to know

- `./setup` is new. Its tests run it from end to end with stand-ins for a Mac's own programs. **It has not yet been run on a real Mac or a real Linux computer.** If it stops, [Set up by hand](/run/by-hand/) has every step.
- On Linux, AGNTI stops when you sign out unless your computer lets your programs carry on: `loginctl enable-linger` does that.
- Running jobs needs a second computer and is not ready for other people yet. [What works today](/start/what-works-today/) says what is.

## Next

- [Your first day](/start/first-day/): five things to try.
- [Key concepts](/start/concepts/): the parts of AGNTI and how they fit together.

*Checked against the code on the 30th of December 2026.*
