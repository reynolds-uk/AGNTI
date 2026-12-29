# AGNTI

**Keep track of everything you run.**

AGNTI is for people with several ventures, clients or products on the go.
It keeps your notes, decisions and promises together, tells you where each project stands, and lets any AI you choose work from them.
It all stays on your own computer, in one file you own.

[Website](https://agnti.ai) · [Install](#install) · [How it works](#how-it-works) · [What works today](#what-works-today) · [Documentation](#documentation)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/projects-dark.webp">
  <img src="docs/images/projects-light.webp" alt="The Projects page. It says that one of three projects needs the owner and one is stuck. Each project has a line for now, for what is stuck and for what comes next.">
</picture>

## What you can do with it

- **See every project on one page.** An AI you choose reads each project and says what is going on, what is stuck and what comes next. It also says when two of your notes do not agree.
- **Ask any AI about your work.** Use a ChatGPT, Claude, Google AI or OpenCode Go plan you already pay for, an AI with a key, or one on your own computer. When you change to another AI, you don't start again.
- **Say a thing once.** Keep a note, a decision or a promise, and it goes with every later question. A promise comes back on the day it is due.
- **Decide who reads what.** Every outside AI starts with no access to your notes. You allow them one at a time.
- **Use it on your phone.** You open it with Face ID, over your own private network.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.webp">
  <img src="docs/images/chat-light.webp" alt="A question in Chat, answered by ChatGPT. The sentences that come from the owner's notes are marked in yellow and numbered, and the notes are listed below.">
</picture>

*In an answer, the marked words come from your own notes, and each number opens the note. The rest is the AI's.*

## Install

You need a Mac or a Linux computer that stays on, with git and [Node](https://nodejs.org) 22.18 or newer. In Terminal:

```
git clone https://github.com/reynolds-uk/AGNTI ~/agnti
~/agnti/setup
```

The second line builds the app, makes a private folder for your notes and opens AGNTI in your browser. Your sign-in code is put on the clipboard: paste it into the sign-in page and nowhere else.

Then, in the app:

1. Open **System**, **Your AIs**, and choose who answers.
2. Open **Projects** and press **Bring in notes** for the text or Markdown files you already have.
3. Press **Read them all** to see where each project stands, or ask a question in **Chat**.

| To | Run |
|---|---|
| Use AGNTI on your phone | `~/agnti/setup phone` |
| Get the newest version | `~/agnti/setup update` |
| Stop it and keep everything | `~/agnti/setup off` |

To look first with made-up data, run `npm ci`, `npm run build:web` and `node tools/try-it.mjs` in the folder. If `setup` stops, [every step is written down](docs/site/src/content/docs/run/by-hand.md).

## How it works

```mermaid
flowchart LR
  you["You, on a phone<br>or at a desk"] -->|a question| agnti
  subgraph computer["Your own computer"]
    agnti["AGNTI finds what<br>bears on the question"]
    record[("Your notes, decisions<br>and promises")]
    ownai["An AI on this computer"]
    record --> agnti
    agnti --> ownai
  end
  agnti -->|"only if you allowed it"| plans["Plans you pay for"]
  agnti -->|"only if you allowed it"| keys["AIs with a key"]
```

Plain software chooses what goes with a question, and it numbers each note, so an answer can show what it rests on. AGNTI runs each company's own official tool, unchanged, and you sign in with the company yourself.

| | The AI on your computer | An AI you allowed | Any other AI |
|---|---|---|---|
| The question you ask it | Yes | Yes | Yes |
| Your notes and projects | Yes | What bears on the question | No |
| Notes marked confidential | No | No | No |

AGNTI sends no usage data. The record is one [SQLite](https://sqlite.org) file, the server has no packages of its own to install, and one command writes everything out as Markdown.

## What works today

AGNTI is in development. One person builds it, and it comes with no support.

| Works | Being built now |
|---|---|
| Chat with any AI you connect, with sources, pictures and files | Building software from Chat: an AI works on a copy, your tests run, and you accept the change or throw it away |
| Notes, decisions, facts and promises, with search and every earlier version | Standing jobs, such as a report every Monday |
| Every project on one page, and a page for each | Research by strong AIs, with checked sources |
| Today, with what is due and what changed | A monthly spending limit that stops at the figure |
| Bringing notes in, and taking everything out | |
| Letting another AI app read your notes, off until you switch it on | |

**What to know before you rely on it:**

- Using a plan you pay for works on a Mac only, for now.
- ChatGPT and OpenCode Go have been used with real accounts. Claude and Google AI have been tested against stand-ins only.
- `setup` is new. Its tests use stand-ins for a Mac's own programs, and it has not yet been run on a clean computer.
- Jobs that run by themselves in a sandbox are built and tested, and are not switched on. Two have run, with a person watching.

[What works today](docs/site/src/content/docs/start/what-works-today.md) has the full list, one task at a time.

## Documentation

| If you want to | Read |
|---|---|
| Get going | [Install](docs/site/src/content/docs/start/install.md), [Your first day](docs/site/src/content/docs/start/first-day.md) |
| Connect your AIs | [Your AIs](docs/site/src/content/docs/run/your-ais.md), [A model on your own computer](docs/site/src/content/docs/run/models.md) |
| Bring in a folder of notes | [Notes from a folder](docs/site/src/content/docs/run/notes-folder-import.md) |
| Keep it safe | [Backups](docs/site/src/content/docs/run/backups.md), [Security](docs/SECURITY.md) |
| Understand it or change it | [How it fits together](docs/site/src/content/docs/start/how-it-fits.md), [Developing](docs/DEVELOPING.md) |

The pages are written for a site that is not live yet, so links inside them may not open from GitHub.

## Taking part

Questions, faults and ideas are welcome as [issues](https://github.com/reynolds-uk/AGNTI/issues). Please open one before a large change. For a security problem, follow the [security policy](docs/SECURITY.md) and do not open an issue.

`npm test` runs every test in about five minutes. Run it as an ordinary user, because some tests of file permissions fail for root. `npm run check` looks for secrets and personal details in every tracked file.

## Licence and credits

[Apache License 2.0](LICENSE). AGNTI is built on other people's open-source work, and the [third-party list](docs/THIRD-PARTY.md) names each project. It is independent, and not affiliated with or endorsed by any company or product it works with. Product names belong to their owners.
