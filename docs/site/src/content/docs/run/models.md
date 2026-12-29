---
title: Models and providers
description: Which models AGNTI can use, how Chat reaches a model at a local address, and what is not switched on yet.
sidebar:
  order: 2
---

AGNTI uses a model in Chat today. Jobs that use a model through the gateway are not switched on yet. This page explains what Chat expects, what leaves the machine and what is not switched on yet.

## Two ways a model is used

| Use | Part of the code that reaches the model | Switched on today |
|---|---|---|
| Chat | The chat route in `apps/server/src/chat/route.ts`, the settings in `apps/server/src/chat/settings.ts` and the client in `apps/server/src/model/client.ts` | Yes, when `AGNTI_MODEL` names a model and the other chat settings are valid. Chat is off while no model is named. |
| Jobs | The gateway in `apps/gateway/` | No. The gateway is built and tested, but not switched on. |

The server reads the chat settings when it starts and again when an editable chat setting changes in the app. It serves `GET` and `POST /api/chat` behind sign-in; a `POST` also passes the same-origin check. The Chat screen calls that route and shows the answer.

Chat is described on `/use/chat/` and in `docs/CHAT.md`. Jobs and engines are described on `/build/architecture/` and in `docs/ENGINES.md`.

## Local models

This part is about the local AI. To have a plan you already pay for, or any AI with a key, answer Chat, see [Your AIs](/run/your-ais/).

The local AI is only ever asked at an address on the same machine: `127.0.0.1`, `localhost` or `[::1]`. Any other address in `AGNTI_MODEL_URL` is refused: the server keeps running, Chat stays off, and the Chat screen says why. The server sends requests to the chat completions path (`/v1/chat/completions`). It asks for the list of models at `/v1/models` on the same address with the same key and headers, and keeps the answer for 30 seconds; any failure gives an empty list, which is kept for one second only. Chat streams the reply; the install doctor and the ten-question test ask for one whole reply. Once the model has responded, 30 seconds with no data also stops the reply.

Chat needs no key file and no money is spent when the model runs on this machine. The server can also use a local bridge to a hosted provider, with a key file and extra headers as described below; the bridge forwards each request, so what Chat sends leaves the machine and the provider may charge for it.

### What a model server must answer

AGNTI asks the model server two things, both at the address in `AGNTI_MODEL_URL`:

| Request | What AGNTI expects back |
|---|---|
| `GET /v1/models` | A JSON object whose `data` is a list of models, each with its name in `id` |
| `POST /v1/chat/completions` | The answer, streamed as `data:` lines that end with `data: [DONE]`, or as one JSON reply when the doctor or the check command asks |

A model server that answers these two requests on this machine works with Chat. AGNTI sends the model's name, the messages, `stream`, `max_tokens` and `reasoning_effort`. The part called Model servers in the [third-party list](/reference/third-party/) names the one Chat has been run against.

### Chat settings

Settings come from the service environment, except that the model and three numbers can also be changed in the app and kept in the record. A kept app value wins over the environment, then the default. None comes from the repository. The full list of settings is on `/run/configuration/`.

| Setting | What it is | Limit | Default |
|---|---|---|---|
| `AGNTI_MODEL` | The model's name, as the model server knows it. Chat is off when this is empty or unset. Can be changed in the app. | When changed in the app: a model the model server lists; the current value stays among the choices | None |
| `AGNTI_MODEL_URL` | Where the model server listens. It must be `http` on this machine, with a port and no path, query, fragment, user or password. | `127.0.0.1`, `localhost` or `[::1]`; port 1 to 65535; a single trailing slash is allowed | `http://127.0.0.1:11434` |
| `AGNTI_MODEL_KEY_PATH` | The absolute path of a plain file that holds the model key. Read at each server start when a model is named, when an editable chat setting changes in the app and when the model list is asked for; its surrounding white space is removed. | Owned by the service user, readable only by its owner (mode 600 or stricter), and not a symbolic link, missing, empty, over 16 KB or more than one line. The key is never put in the environment, a command line or a log. | None |
| `AGNTI_MODEL_HEADERS` | Extra headers sent to the model, as `Name: value` pairs separated by semicolons. | Up to 20 headers. `Authorization`, `Content-Type`, `Host` and `Content-Length` are refused, and names or values with line breaks are refused. | None |
| `AGNTI_MODEL_TIMEOUT_MS` | How long a reply may take, in milliseconds. Can be changed in the app. | Whole number from 1000 to 300000 | `60000` |
| `AGNTI_MODEL_MAX_TOKENS` | The most tokens the model may write in one answer. Can be changed in the app. | Whole number from 16 to 4000 | `800` |
| `AGNTI_CONTEXT_WORDS` | How many words of context are sent with a question. Can be changed in the app. | Whole number from 100 to 3000 | `600` |

An empty number or address falls back to its default; an empty `AGNTI_MODEL` leaves Chat off. When `AGNTI_MODEL` names a model, a value outside its limit does not stop the server: Chat stays off, and the Chat screen names the setting and why it was refused. A change to an editable chat setting in the app is read at once and applies to the next chat.

To switch the chat model, open System, choose **Edit** beside `AGNTI_MODEL`, and pick one of the models the model server lists (a list with models in it is kept for 30 seconds); the current model also appears among the choices, and only a listed model is accepted. If the model server does not answer, or the list is empty, the change is refused and nothing changes. The refusal says where AGNTI looked and what to do: `AGNTI asked for a list of models at <address> and did not get one. Start a model server on this machine, with at least one model in it, then try again.` An empty list is kept for one second only, so the change can be tried again as soon as the model server is running. When `AGNTI_MODEL_URL`, the key file or the extra headers cannot be used, the refusal names that setting instead. No reply repeats an address that names a user or a password. With no model named yet, this setting works only when a model server is already running at `AGNTI_MODEL_URL`; the route that always works is to name the model when the server starts, as step 8 of [Set up by hand](/run/by-hand/) shows. The chosen model is kept in the app and takes effect on the next question without a restart, while **Back to default** puts it back to the configuration file value.

### Keys and extra headers

When `AGNTI_MODEL_KEY_PATH` is set, the server reads the file when it starts with a model named, when an editable chat setting changes in the app and when the model list is asked for, trims space and line endings around the key, and sends `Authorization: Bearer <key>` to the model. A relative path, or a missing, unreadable, empty, symbolic-link, non-plain, wrongly owned, group- or world-readable, oversized or multi-line file makes Chat stay off with a plain message that does not print the key. The key is not written anywhere else and never appears in an error, a log line, `GET /api/about` or `GET /api/system`.

`AGNTI_MODEL_HEADERS` adds headers some providers require. Each pair is `Name: value`, and pairs are separated by `;`. The server sets `Content-Type` itself; an extra header named `Authorization`, `Content-Type`, `Host` or `Content-Length` is refused when the settings are read, as is a name or value with a line break.

A worked example for a hosted provider behind a local address, with made-up values:

```
# made-up example values
AGNTI_MODEL=example-chat-model
AGNTI_MODEL_URL=http://127.0.0.1:8787
AGNTI_MODEL_KEY_PATH=/Users/example/.agnti/model-key
AGNTI_MODEL_HEADERS=X-Example-Project: demo-project; X-Example-Region: eu-west
```

Put the key alone in `/Users/example/.agnti/model-key` with mode 600. The address must still be a local address as described above. A hosted model sees whatever Chat sends it: the question, the words chosen from your record and the source list. Do not send a hosted model records or text you would not share with that provider.

## Model rules

A rule names a model for some jobs, one sentence per line (a full stop at the end is allowed), such as `research jobs under £2 use <model>` or `any jobs use <model>`. Blank lines and lines starting with `#` are ignored. The model name may use letters, digits and `. _ : / -`, up to 80 characters.
The first match wins.
A rule only picks among the allowed models; it can narrow the list, never add to it.
If the model a rule names is not allowed, the rule changes nothing.
Set `AGNTI_MODEL_RULES` to the path of the rules file. At start the server reads the file and parses its rules for the helper link's job dispatch; it does not apply the 16 KB limit there. If the file cannot be read or has a line that is not a rule, the server prints `model rules off: <reason>` and keeps running without rules. `GET /api/rules` reads the file when called and reports whether it is set, the rules and any errors, including a file it cannot read, a file over 16 KB, or a line that is not a rule. See [Configuration](/run/configuration/).

## Choosing a model

| What to weigh | What to know today |
|---|---|
| Where the data goes | The local AI is asked only at a local address. A model that runs there keeps the data on this machine; a local bridge to a hosted provider sends it on. What an AI you connect is sent is on [Your AIs](/run/your-ais/). |
| Cost | A local model costs nothing to run here. A hosted provider may charge. |
| Speed | How fast the local server or bridge answers. |

A model at a remote address is connected under [Your AIs](/run/your-ais/). The gateway is not switched on for Chat. See [Not yet](#not-yet). The programs AGNTI borrows, and their licences, are listed on `/reference/third-party/`.

## Where this is in the code

- `docs/CHAT.md`
- `docs/ENGINES.md`
- `apps/server/src/chat/route.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/model/client.ts`
- `apps/server/src/model/list.ts`
- `apps/server/src/settings/registry.ts`
- `apps/server/src/settings/store.ts`
- `apps/server/src/http/rules-routes.ts`
- `packages/engines/src/profiles.ts`
- `apps/gateway/README.md`

## Not yet

- **Models at a remote address, for jobs**: **Planned**. In Chat they are connected under [Your AIs](/run/your-ais/). The local AI is asked only at a local address; a local bridge to a hosted provider with a key and extra headers is supported as described above. Paid routing through the gateway is covered below. Anything sent to a hosted model leaves the machine. A hosted model sees whatever Chat sends it: the question, the words chosen from your record and the source list. Do not send it records or text you would not share with that provider. Read more on `/run/gateway/`.
- **The gateway**: built and tested, not switched on. It belongs to the Workshop role. When switched on, a job will reach a hosted model only through the gateway. Each job will get its own key with a budget. Before a request is forwarded, the gateway holds the worst case against that key's budget; after the reply it charges the real cost and releases the rest. When no cost can be read, it charges the whole hold. If the real cost is above the hold, the key is closed. A request that would pass the budget is refused. The gateway also checks the model, the request's size and the money, and refuses on any error.
- **Subscription plans**: cannot be capped. Showing their use beside the money is **Planned**. A model priced at zero has only the per-request token limit; its cost does not count against the key's budget.
- **The helper, sandbox, engine runner and running an engine**: built and tested, not switched on. The helper is built and unit-tested against a stand-in for a Mac; its privileged steps are under review and the workshop probe suite has run on one of the project's own Macs. The sandbox is built and unit-tested against a stand-in and has run on one of the project's own Macs. Running an engine is not switched on yet. When it is switched on, AGNTI will start the engine for one job inside the sandbox, as the job user, with a capped key that can do only what the job allows, and stop it when the job ends. The engine will not run as the service user or hold a provider key. The engine runner runs one job kind, research from files the owner supplied, through one engine adapter; other engines and build jobs are **Planned**. One-shot mode for an engine without ACP is **Planned**.
- **Adding an engine**: add one row to the profiles table in `packages/engines/src/profiles.ts`. A profile holds the adapter name, the ACP arguments (or `null` when the engine has no ACP), the one-shot arguments and the version command. The helper requires the engine binary to be an absolute path. Pin its version exactly, and add the tests that cover its start, permissions, result and stop. An engine that speaks ACP uses the protocol messages. The full steps are in `docs/ENGINES.md`.
- **The Guard role**: **Planned** and not switched on. When built, it will pull backups, check the other two roles and send alerts. It runs no agents and no models. Roles are described on `/run/roles/`.

*Checked against the code on the 28th of December 2026.*
