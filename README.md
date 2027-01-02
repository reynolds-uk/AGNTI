<img src="apps/web/public/icon.svg" alt="" width="72" height="72">

# AGNTI

**An AI chief of staff you run yourself.**

You run several things at once. AGNTI knows where each one stands, tells you what needs you, and gets work done while you are away.
It uses the AIs you already pay for, on your own computer. What they learn about you is kept there, in one file.

1. **You tell it what you run.** Bring in your notes, and what ChatGPT or Claude knows about you. AGNTI sorts them into your projects. Then connect your calendar and your mail.
2. **It tells you what needs you.** What is stuck, what you promised, who is waiting, and where two of your own notes do not agree.
3. **You hand over the work.** A question, a check every Monday, a change to one of your products. The result waits for your yes or no.

[Website](https://agnti.ai) · [Documentation](docs/guide/README.md) · [Install](docs/guide/install.md) · [What works today](#what-works-today)

Created by [David Reynolds](https://www.valuecreator.io).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/projects-dark.webp">
  <img src="docs/images/projects-light.webp" alt="The Projects page. It says that one of five projects needs the owner and two are stuck. Each project has a line: what is going on now, what is stuck and what comes next.">
</picture>

## What you can do with it

- **See every project on one page.** An AI you choose reads each project and says what is going on, what is stuck and what comes next. It also says when two of your notes do not agree.
- **See your day and who is waiting.** Today has your meetings and the mails that wait for an answer from you. AGNTI only reads them.
- **Ask any AI about your work.** Use a ChatGPT, Claude, Google AI or OpenCode Go plan you already pay for, an AI you pay by use, with a key, or one on your own computer. When you change to another AI, you don't start again. Before a decision, ask a second one the same question.
- **Keep all your AIs on one page.** [Routes](https://routes.sh) stands at the top: what is left of each plan, when it starts again, and whether another AI takes over when one runs out.
- **Record a meeting.** AGNTI writes down what is said on your own computer, and finds what was decided and who promised what. You choose what to keep.
- **Have work done while you are away.** Set a standing job, such as "every Monday at seven, tell me what changed at these three competitors". What it writes waits for you on Today.
- **Ask about your code.** How does the checkout work, and what would a change touch? An AI from your plan looks in the project and tells you in plain words.
- **Build software.** Say what should change in one of your own products. An AI makes the change on a copy, your own checks run on it, and you put it in or throw it away.
- **Bring in what you have, unsorted.** AGNTI works out which project each note is about, with a model on your own computer where there is one. You see the result first and move what is wrong.
- **Say a thing once.** Keep a note, a decision or a promise, and it goes with every later question. A promise comes back on the day it is due.
- **Decide who reads what.** Every outside AI starts with no access to your notes. You allow them one at a time.
- **Work from a desk or from your phone.** On a computer your projects, your conversations and your AI stand beside every page. On a phone you open it with Face ID, over your own private network.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.webp">
  <img src="docs/images/chat-light.webp" alt="The page of a project, with a question about it answered by ChatGPT beside it. The sentences that come from the owner's notes are marked in yellow and numbered, and the notes are listed below.">
</picture>

*In an answer, the marked words come from your own notes, and each number opens the note. The rest is the AI's.*

## What it works with

You can keep the agents you use now. Codex, OpenCode and Goose do the task in front of them. AGNTI knows what the task is for, hands it out, and brings the result back to you. You can change any of them and keep your notes.

| | |
|---|---|
| **Plans you pay for** | ChatGPT, Claude, Google AI, OpenCode Go |
| **AIs with a key** | OpenAI, Anthropic, Google, Mistral, OpenRouter, and any other in the common format |
| **On your own computer** | [Ollama](https://ollama.com), and other model servers like it |
| **Agents** | [Codex](https://github.com/openai/codex) and [OpenCode](https://github.com/anomalyco/opencode) in use. [Claude Code](https://code.claude.com/docs) and [Goose](https://github.com/aaif-goose/goose), with a model of your own, tested with stand-ins |
| **Files and other apps** | Markdown in and out, and any AI app that speaks the [Model Context Protocol](https://modelcontextprotocol.io) |

[What it works with](docs/guide/works-with.md) says what each one does, and how far it has been tested.

## How it compares with the ChatGPT or Claude app

AGNTI uses the same AIs. The difference is that what they learn about you stays with you.

| | AGNTI | An AI company's app |
|---|---|---|
| Which AIs you can use | Any you connect | Their own |
| What it knows about you | In a file on your computer | In your account with them |
| If you change to another AI | It carries on where you were | You move your history yourself |
| Getting started | A computer that stays on, and two lines in Terminal | You sign up and it works |
| Updates and backups | A command for an update, and a backup every night | They look after them |
| Recording a meeting | On your own computer: the words, what was decided, who promised what | Sometimes, in their cloud |
| Talking by voice, video and making pictures | No | Often |

It is made for one person. It does not suit a team, or anyone without a computer that can stay on.

## Install

You need a Mac or a Linux computer that stays on, with git and [Node](https://nodejs.org) 22.18 or newer. In Terminal:

```
git clone https://github.com/reynolds-uk/AGNTI ~/agnti
~/agnti/setup
```

The second line builds the app, makes a private folder for your notes and opens AGNTI in your browser. Your sign-in code is put on the clipboard: paste it into the sign-in page and nowhere else.

Then, in the app:

1. Open **System**, **Your AIs**, and choose who answers.
2. Open **Projects** and press **Bring in notes**. Under **Files**, choose text or Markdown files. **Another AI** in the same place brings over what ChatGPT or Claude knows about your work: you copy a question, and bring back the answer. [The guide](docs/guide/bring-in.md) has the shape of a file that needs no sorting.
3. See where each project stands on **Projects**, or ask a question in **Chat**.

| To | Run |
|---|---|
| Use AGNTI on your phone | `~/agnti/setup phone` |
| Get the newest version | `~/agnti/setup update` |
| Stop it and keep everything | `~/agnti/setup off` |

To look first with made-up data, run `npm ci`, `npm run build:web` and `node tools/try-it.mjs` in the folder. If `setup` stops, [When something is wrong](docs/guide/trouble.md) says what to do, and [Developing](docs/DEVELOPING.md#run-it-by-hand-with-notes-that-stay) says how to run it by hand.

## Where it runs

- **On one computer.** A Mac or a Linux computer that stays on is enough.
- **On a rented Linux server.** Use AIs that need a key, because plans you pay for need a Mac. The company that rents the server to you can reach its disk.
- **On several.** Notes on one computer and jobs on another. This is built and tested, and is not switched on yet.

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
| Your calendar, a week of it | Yes | Only an account you switched on for that | No |
| Your mail: who waits, and a few mails you ask about | Yes | Only an account you switched on for that | No |
| Notes marked confidential | No | No | No |

AGNTI sends no usage data. When you connect ChatGPT or Claude it also fetches [Routes](https://routes.sh), a free program by the same maker that sees how much of your plan is left. You can leave it out. The record is one [SQLite](https://sqlite.org) file, the server has no packages of its own to install, and one command writes everything out as Markdown.

## What works today

This is version 0.1, the first release.

| Version | What it brings |
|---|---|
| **0.1** | Notes with search and every earlier version. Chat with any AI you connect. Every project on one page. Today. Bringing notes in and taking them out. Letting another AI app read your notes |
| **0.1, still being proved in real use** | Where each project stands, written by an AI. Bringing in what another AI knows about you. A second opinion from another AI, and keeping an answer as a note. [Your calendar](docs/guide/calendar.md) and [your mail](docs/guide/mail.md), for reading only. Standing jobs, a monthly limit for AIs you pay by use, building software, and `setup` on a clean Mac |
| **0.2** | Jobs on a second computer, and an agent you built with a framework |

[What works today](docs/guide/what-works.md) has the state of each part.

**What to know before you rely on it:**

- Using a plan you pay for works on a Mac only, for now. So do building software and looking at the web, which need such a plan.
- ChatGPT and OpenCode Go have been used with real accounts, and ChatGPT has looked things up on the web with one. Claude has answered in Chat with one. The program of Google AI starts as AGNTI asks it to, but an answer from a real account has not been seen yet.
- Your calendar and your mail have been tested with a calendar and a mail server made for it, and not with real ones yet.
- Building software is new. Two real AIs built this way in a test, and no real project has been changed with it yet.
- `setup` is new. It has run on its maker's Mac, and on a clean one at GitHub, where it is tried again whenever it changes. Both had git and Node already. No other person has run it yet.
- Jobs that run by themselves in a sandbox are built and tested, and are not switched on. Two have run, with a person watching.

[What works today](docs/guide/what-works.md) has the full list.

## Documentation

The [guide](docs/guide/README.md) is short and in plain words. The same pages are on [agnti.ai/docs](https://agnti.ai/docs).

| If you want to | Read |
|---|---|
| Get going | [Install](docs/guide/install.md), [Your first day](docs/guide/first-day.md), [On your phone](docs/guide/phone.md) |
| Connect your AIs | [Connect an AI](docs/guide/connect.md), [What each AI may see](docs/guide/privacy.md), [Your monthly limit](docs/guide/limit.md) |
| Put it to work | [Work](docs/guide/work.md), [Standing jobs](docs/guide/standing-jobs.md), [Bring in what you have](docs/guide/bring-in.md) |
| Keep it safe | [Backups](docs/guide/backups.md), [Security](docs/guide/security.md) |
| Change it | [Developing](docs/DEVELOPING.md), [Technical reference](docs/guide/reference.md) |

## Taking part

Questions, faults and ideas are welcome as [issues](https://github.com/reynolds-uk/AGNTI/issues). Please open one before a large change. [Helping with AGNTI](CONTRIBUTING.md) has the rest. For a security problem, follow the [security policy](docs/SECURITY.md) and do not open an issue.

`npm test` runs the tests of the app in about five minutes, and `node --test --test-timeout=300000 "tools/*.test.mjs"` those of `setup` and the other tools in about three. Run them as an ordinary user, because some tests of file permissions fail for root. `npm run check` looks for secrets and personal details in every tracked file.

## Licence and credits

[Apache License 2.0](LICENSE). AGNTI is built on other people's open-source work, and the [third-party list](docs/THIRD-PARTY.md) names each project. It is independent, and not affiliated with or endorsed by any company or product it works with. Product names belong to their owners. If you use AGNTI in your work, [CITATION.cff](CITATION.cff) says how to credit it.
