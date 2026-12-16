---
title: Models and providers
description: Which models AGNTI can use, local and hosted, and how a model is reached.
sidebar:
  order: 2
---

AGNTI uses a model in two places: in Chat and inside a job. This page explains what each path expects, what leaves the machine, and how to add an engine.

## Two ways a model is used

Chat answers a question from your record. A job runs an engine, and that engine does the job's work.

| Use | Part of the code that reaches the model | Switched on today |
|---|---|---|
| Chat | The local model client in `apps/server/src/model/client.ts` | Yes, when a local model is set. Chat is off while no model is named. |
| Jobs | The gateway in `apps/gateway/` | Not yet. The gateway is built but still needs its own user, a protected provider key, limited outbound traffic and a security review before it is switched on. |

Chat is described on `/use/chat/` and in `docs/CHAT.md`. Jobs and engines are described on `/build/architecture/` and in `docs/ENGINES.md`.

## Local models

Chat talks to a local chat server of the common shape, at a base address on the same machine. It sends requests to the chat completions path and expects a reply in the usual streamed or whole form.

The client takes four settings:

| Setting | What it is |
|---|---|
| Base address | Where the local server listens. It must be on this machine: `127.0.0.1`, `localhost` or `[::1]`. Any other address is refused and Chat says why. |
| Model name | The model's name, as the local server knows it. Chat does not guess one. |
| Time limit | How long a reply may take in total, and how long the server may pause between pieces. |
| Token limit | The most tokens the model may write in one answer. |

Nothing leaves the machine on this path: the address must be local, no key is needed, and the model runs here, so no money is spent. No message and no copy of the messages is logged by the client.

Chat is off while the model name is not set. Settings come from the environment, never from the repository. The full list of settings and limits is in `docs/CHAT.md`.

## Hosted models

A hosted model is reached only through the gateway, never directly from Chat or a job. Each job gets its own key with a budget. Before a request is forwarded, the gateway holds the worst case against that key's budget; after the reply it charges the real cost and releases the rest. A request that would pass the budget is refused. The gateway also checks the model, the request's size and the money, and refuses on any error.

Anything sent to a hosted model leaves the machine. Do not send records or text you would not share with that provider.

Subscription plans: their use can be shown, not capped. A model priced at zero has only the per-request token limit; its cost does not count against the key's budget.

The gateway is not switched on yet and is **Planned** for release after review. Read more on `/run/gateway/`.

## Engines

An engine is a program that does a job's work, such as one that speaks the Agent Client Protocol (ACP). AGNTI starts the engine for one job inside the sandbox, as the job user, with a capped key that can only do what the job allows. AGNTI stops it when the job ends. The engine does not run as the service user and does not have its own key.

To add an engine, add one row to the profiles table in `packages/engines/src/profiles.ts`, with its command and protocol. Pin its version exactly, and add the tests that cover its start, permissions, result and stop. An engine that speaks ACP uses the protocol messages; an engine without ACP uses one-shot mode, which sends one prompt and waits for exit. The full steps are on `/build/architecture/` and in `docs/ENGINES.md`.

## Choosing a model

| What to weigh | What to ask |
|---|---|
| Where the data goes | Will the work stay on this machine with a local model, or leave it for a hosted model through the gateway? |
| Cost | A local model costs nothing to run here. A hosted model is charged per token against the job's budget. |
| Speed | How fast the local server answers, or how long a hosted provider takes, against the job's time limit. |

The programs AGNTI borrows, and their licences, are listed on `/reference/third-party/`.

## Where this is in the code

- `docs/CHAT.md`
- `docs/ENGINES.md`
- `apps/server/src/model/client.ts`
- `packages/engines/src/profiles.ts`
- `apps/gateway/README.md`
