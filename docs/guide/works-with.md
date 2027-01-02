# What it works with

AGNTI is a layer over other people's work. It keeps your notes, the rules and the budget. The models and the agents can be replaced.

## Models and plans

| | Which |
|---|---|
| **Plans you pay for** | ChatGPT, Claude, Google AI, OpenCode Go |
| **Plans that come with a key** | NanoGPT Pro, Ollama Pro or Max, Synthetic, Vercel Token Pass |
| **Companies, with a key** | OpenAI, Anthropic, Google, Mistral |
| **Many companies, with one key** | Kilo, OpenRouter |
| **Anything else with a key** | Any address that speaks the common chat format (`/chat/completions`) |
| **On your own computer** | Ollama, or any model server with the same kind of address |

[Connect an AI](connect.md) has the steps for each.

## Agents

An agent is a program that lets a model do things: run commands, change files, look something up. AGNTI runs other people's agents and keeps them inside limits.

| Agent | What it does in AGNTI | State |
|---|---|---|
| [Codex](https://github.com/openai/codex) | Answers in Chat and does standing jobs on a ChatGPT plan, looks at the web, and [builds software](building.md) | In use for Chat. Building is new |
| [OpenCode](https://github.com/anomalyco/opencode) | Answers in Chat on an OpenCode Go plan, and [builds software](building.md) | In use for Chat. Building is new |
| [Claude Code](https://code.claude.com/docs) | Answers in Chat on a Claude plan, and [builds software](building.md) | The real program starts as AGNTI asks it to. An answer from a real account has not been seen yet |
| [Antigravity](https://antigravity.google/docs) | Answers in Chat on a Google AI plan | The real program starts as AGNTI asks it to. An answer from a real account has not been seen yet |
| [Goose](https://github.com/aaif-goose/goose) | [Builds software](building.md) with a model on your own computer. Also research jobs on a second computer, inside a sandbox | Building is tested with a stand-in. The second computer has run two jobs with a person watching, and is not switched on |

On a Mac you can add a program of your own without code: any that reads a question and prints an answer. The [technical reference](reference.md) says how.

## Your calendar and mail

For reading only.

| | Which |
|---|---|
| [**Calendars**](calendar.md) | Google, Apple, Fastmail and Yahoo with your account. Outlook and any other by a private address |
| [**Mailboxes**](mail.md) | Gmail, iCloud, Yahoo, Fastmail, and any other that lets a program in with an app password. Not Outlook or Microsoft 365, which don't |

## Open standards

| | Used for |
|---|---|
| [Model Context Protocol](https://modelcontextprotocol.io) | Letting other AI apps read your notes, if you switch it on |
| [Agent Client Protocol](https://agentclientprotocol.com) | Talking to an agent such as Goose |
| Markdown and [SQLite](https://sqlite.org) | Your notes, in and out |
| Git, through GitHub | The code of your projects, when you have something built |
| iCalendar, CalDAV and IMAP | Reading your calendars and your mail |
| Passkeys | Signing in with Face ID or Touch ID |

## Where its facts come from

What a plan costs, gives and allows, and which models end when, comes from [Routes](https://routes.sh), an open list under CC BY 4.0. AGNTI also uses the Routes program, unless you leave it out, to [see what is left of a plan](proof.md#see-what-is-left-with-routes). It tells AGNTI what companies say. Whether an AI is good enough is for [AGNTI's own test](proof.md) to show.

## What it is built with

[Node](https://nodejs.org) and its built-in SQLite, with no other packages in the server. [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com), [Vite](https://vite.dev), [Lucide](https://lucide.dev) and [Geist](https://github.com/vercel/geist-font) in the app. [sandbox-runtime](https://github.com/anthropics/sandbox-runtime) and [SearXNG](https://github.com/searxng/searxng) for jobs on a second computer. [Tailscale](https://tailscale.com) carries your phone's connection.

The [third-party list](../THIRD-PARTY.md) has every one, with its version and licence. AGNTI is independent and is not endorsed by any of them.
