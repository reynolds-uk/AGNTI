# The AI tools the door can run

The AI door (`packages/engines/src/ai-door/`) asks a question of a company's own tool, signed in by you, so that a plan you already pay for can answer in Chat. The tool is the company's own program, unmodified. AGNTI never asks for, reads or keeps its sign-in.

| In AGNTI | The tool | Sign in | Company's page |
|---|---|---|---|
| ChatGPT | `codex` | In the app, with a code, or `codex login` | https://learn.chatgpt.com/docs |
| Claude | `claude` | `claude auth login`, on the computer itself | https://code.claude.com/docs |
| Google AI | `agy` | `agy login`, on the computer itself | https://antigravity.google/docs |
| OpenCode Go | `opencode` | `opencode auth login`, on the computer itself | https://opencode.ai/docs |

Install a tool as its own page says, as the user the door runs as: with `./setup`, that is you. Read that company's terms: a plan is for your own use.

After a change to how a tool is started, try it with the companies' real programs: `AGNTI_REAL_PROGRAMS=<a folder with them> node --test packages/engines/test/real-programs.test.ts`. It starts each one signed in to nothing, and sees that it understood what it was asked. It asks no company anything.

## The program for a model of your own

`GET /v1/model-program` says whether Ollama is on the computer. `POST` has the door get it, on a Mac, with its makers' own installer from `https://ollama.com/install.sh`, behind the same wall as the tools, and then open it. It stands outside the wall from then on: it is the owner's program, as if he had opened it himself. `DELETE` stops the getting.

## Routes, beside them

[Routes](https://routes.sh) is no AI, and the door never asks it for work. Where the owner turned it on, `GET /v1/routes/now` has the door run `routes now --json --alone` and passes the answer on, or a few words on why there is none; AGNTI keeps only the numbers (`packages/shared/src/routes-now.ts`). `POST /v1/routes/install` fetches its installer from `https://routes.sh/install` when the first plan it knows is connected, unless the owner left it out, or when the owner presses for it. Every program that the door starts is given `ROUTES_LISTEN=off`, so that Routes does not ask about work that AGNTI started.

## What each run is given

- A folder that is empty but for the pictures that go with the question, and is taken away afterwards, and a short list of environment names. Keys in the door's own environment are not passed on.
- The question on its input, never in the words of a command, where another user of the computer could read it.
- Its own tools turned off, by the switches the company gives. A run that still starts a command, changes a file or calls another tool is stopped, with everything it started.
- Its words with every `@` that could name a file broken by a mark that is not seen. Some tools open such a file and send it.
- For OpenCode from version 2 on, a server of its own for that one run. Left to itself it works through a server that it leaves running for every window of yours, which was started with other rules.

**What this does not do:**

- `codex` looks things up on the web, through OpenAI, only when it is asked to. AGNTI asks it to only for a question with no notes and no files. One that looks something up all the same is stopped.
- `codex` is started without the apps you connected to ChatGPT, plugins and hooks. A call to one stops it.
- The tools of `agy` are refused by its own rules for that one run, but can't be switched off for sure. It is stopped once it says that it used one, and it is never told of your mail.
- `agy` and `opencode` keep a history of their own in the door user's folder. AGNTI has no switch for that.
- The switches differ from one company to another, and a tool runs with the rights of the door's user. Run the door as a user that cannot open AGNTI's data folder and has nothing private of its own.
- A run is stopped by looking up what it started. A helper that hides both who started it and its environment may not be found.

## Changing a project's code

`POST /v1/build` has a tool change a project (`build.ts`). It is given the code packed, the owner's words and the checks. It gives back whole files and how each check went, and puts nothing anywhere.

- **Codex** puts the system's sandbox round each command it runs, with no network and nothing written outside the folder it is given. That sandbox cannot stand inside another one, so for a change to a project the door puts no wall of its own round Codex. Where the door runs as a person, as `./setup` has it, Codex is given a closer sandbox: its commands read the project, Node's own folders and those of the whole computer's programs. The door tries that sandbox with `codex sandbox` on real files before each change, among them the sign-ins of the other tools where they are there, and Codex does not build where it does not hold. Where an organisation keeps settings for Codex on the Mac, it does not build either. Settings that come from an organisation with the sign-in are not looked for.
- **Claude Code and OpenCode** are given their file tools and no way to run a command, inside a wall of ours (`walls.ts`). One that ran a command all the same is stopped.
- **Checks** run in `/bin/sh` on a copy, inside a wall with no network. Packages are fetched with `--ignore-scripts`, without the project's own choice of a program for git, yarn or pnpm to run, in a wall that leaves the home folder unread. Nothing uses a copy twice.
- Files that steer a tool (`.claude`, `.codex`, `opencode.json` and the like) are taken out of the copy first.
- Without the Mac's sandbox nothing is built.

**What this does not do:** a check can ask the system's own services for things that its wall does not know about. A tool's own program reaches the internet, because it must reach its company. Where the door has a user of its own, the commands Codex runs can read what that user can read, its sign-in and the door's password file among it, and what they read goes to the company as part of the work. Give the door a user with nothing private of its own.

## Asking about a project's code

`POST /v1/read-code` has a tool answer a question about code (`read-code.ts`). It is given the code packed, the instructions and the question, and gives back words. The code is unpacked behind the same walls as for a change, and the copy goes away with whatever was done to it, so nothing of it can come back.

- **Claude Code** is given its tools to read and to search, and none to write.
- **OpenCode** is allowed to read, list and search, and refused everything else.
- **Codex** is started as for a change, in its own wall, because that is the wall that was tried.
- **Goose** answers no questions here. It only builds.

## Start it

On a Mac, `./setup` in AGNTI's folder starts the door for you, as you. The door puts the Mac's own sandbox round each tool (`tools/setup/files.mjs` has the wall). By hand:

```
AGNTI_AI_DOOR_TOKEN_PATH=/path/to/password node packages/engines/src/ai-door/main.ts
```

| Name | What it is | Default |
|---|---|---|
| `AGNTI_AI_DOOR_TOKEN_PATH` | A file only the door's user can read, with a password of 32 letters or more | Required |
| `AGNTI_AI_DOOR_PORT` | The port on `127.0.0.1` | `4910` |
| `AGNTI_AI_DOOR_FOLDERS` | Folders to look for the tools in, separated by `:` | The usual places |
| `AGNTI_AI_DOOR_TOOLS` | A file that names further tools | None |
| `AGNTI_AI_DOOR_WALL` | A file with the wall to put round each tool | None |
| `AGNTI_AI_DOOR_CLOSED` | Folders that nothing built or checked may open, separated by `:` | None |

The AGNTI server needs its own copy of the password, in a file only its user can read, and two settings: `AGNTI_AI_DOOR_URL` and `AGNTI_AI_DOOR_TOKEN_PATH`.

## Add a tool without code

Any program that reads a question on its input and prints the answer as text can be added in the file named by `AGNTI_AI_DOOR_TOOLS`. The file must be writable by its owner only. Give a different program a new `id`: what you allowed for an `id` stays with it. A program can never be added from the app.

```json
[{ "id": "my-ai", "name": "My AI", "company": "Example", "program": "/opt/my-ai/bin/my-ai", "words": ["ask", "--plain"], "signIn": "my-ai login" }]
```
