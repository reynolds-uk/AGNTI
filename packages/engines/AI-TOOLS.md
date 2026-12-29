# The AI tools the door can run

The AI door (`packages/engines/src/ai-door/`) asks a question of a company's own tool, signed in by you, so that a plan you already pay for can answer in Chat. The tool is the company's own program, unmodified. AGNTI never asks for, reads or keeps its sign-in.

| In AGNTI | The tool | Sign in | Company's page |
|---|---|---|---|
| ChatGPT | `codex` | In the app, with a code, or `codex login` | https://learn.chatgpt.com/docs |
| Claude | `claude` | `claude auth login`, on the computer itself | https://code.claude.com/docs |
| Google AI | `agy` | `agy login`, on the computer itself | https://antigravity.google/docs |
| OpenCode Go | `opencode` | `opencode auth login`, on the computer itself | https://opencode.ai/docs |

Install a tool as its own page says, as the user the door runs as: with `./setup`, that is you. Read that company's terms: a plan is for your own use.

## What each run is given

- An empty folder that is taken away afterwards, and a short list of environment names. Keys in the door's own environment are not passed on.
- The question on its input, never in the words of a command, where another user of the computer could read it.
- Its own tools turned off, by the switches the company gives. A run that still starts a command, changes a file or calls another tool is stopped, with everything it started.
- Its words with every `@` that could name a file broken by a mark that is not seen. Some tools open such a file and send it.

**What this does not do:**

- `codex` may still look things up on the web by itself, through OpenAI.
- `agy` and `opencode` keep a history of their own in the door user's folder. AGNTI has no switch for that.
- The switches differ from one company to another, and a tool runs with the rights of the door's user. Run the door as a user that cannot open AGNTI's data folder and has nothing private of its own.
- A run is stopped by looking up what it started. A helper that hides both who started it and its environment may not be found.

## Start it

On a Mac, `./setup` in AGNTI's folder starts the door for you, as you and behind the Mac's own sandbox (`tools/setup/files.mjs` has the wall). By hand:

```
AGNTI_AI_DOOR_TOKEN_PATH=/path/to/password node packages/engines/src/ai-door/main.ts
```

| Name | What it is | Default |
|---|---|---|
| `AGNTI_AI_DOOR_TOKEN_PATH` | A file only the door's user can read, with a password of 32 letters or more | Required |
| `AGNTI_AI_DOOR_PORT` | The port on `127.0.0.1` | `4910` |
| `AGNTI_AI_DOOR_FOLDERS` | Folders to look for the tools in, separated by `:` | The usual places |
| `AGNTI_AI_DOOR_TOOLS` | A file that names further tools | None |

The AGNTI server needs its own copy of the password, in a file only its user can read, and two settings: `AGNTI_AI_DOOR_URL` and `AGNTI_AI_DOOR_TOKEN_PATH`.

## Add a tool without code

Any program that reads a question on its input and prints the answer as text can be added in the file named by `AGNTI_AI_DOOR_TOOLS`. The file must be writable by its owner only. Give a different program a new `id`: what you allowed for an `id` stays with it. A program can never be added from the app.

```json
[{ "id": "my-ai", "name": "My AI", "company": "Example", "program": "/opt/my-ai/bin/my-ai", "words": ["ask", "--plain"], "signIn": "my-ai login" }]
```
