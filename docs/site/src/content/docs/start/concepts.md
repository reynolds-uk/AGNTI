---
title: Key concepts
description: "Record, Chat, Job, Agent, Sandbox, Gateway, Model and Provider: the words AGNTI uses, and what each means."
sidebar:
  order: 2
---

AGNTI is in development. The words below describe what exists in the repository today. Where a part is designed but not built, or built but not switched on, this page says so.

## Record

The Record is what the owner knows, has decided and has promised, each item with its source. It is plain software: no model saves or finds anything in it.

An item has a kind (fact, decision, commitment or note), an origin (said, inferred or checked), a source and a passage. The database itself refuses deleting an item or changing its words: an old item is kept and marked as superseded by a newer one. A checked item needs a passage to show for it, and an item taken back with Undo is kept, marked, and left out of search.

**Where it lives:** the tables and rules are in `apps/server/src/record/schema.ts`; save, supersede, history and search are in `apps/server/src/record/record.ts`; the context pack built for a model is in `apps/server/src/record/context.ts`. The server routes are in `apps/server/src/http/server.ts`.

**State today:** in the code and tested (`apps/server/test/record.test.ts`).

## Chat

Chat is the place where the owner asks a question and gets an answer that cites the Record. What the owner says is saved to the Record at once, with Undo for five minutes; answers from a model are not yet connected to a server route.

The parts of an answer are in the code: recent turns are held in memory only, the messages are built from the Record's context pack, bracketed citation numbers are checked against the sources in the pack, and the model client can stream a reply from a model on this machine.

**Where it lives:** `apps/server/src/chat/turns.ts`, `apps/server/src/chat/prompt.ts`, `apps/server/src/chat/citations.ts`, `apps/server/src/chat/settings.ts`, `apps/server/src/model/client.ts` and the screen in `apps/web/src/screens/Chat.tsx`.

**State today:** built but not switched on. The pieces are in the code and tested, but the running server has no chat route yet, so a model answer cannot be asked for from the app.

## Job

A Job is one piece of work with a manifest that says what it may do. The manifest fixes the engine, the model route, the environment, the authority, the budget and the deadline; anything not declared is denied.

Every job starts at `requested` and moves through fixed stages. The Workshop role's helper checks the manifest, the sandbox runtime and the firewall, leases one job user, runs the job inside the sandbox with a hard time limit, masks its evidence, and always verifies that it stopped.

**Where it lives:** the manifest and its rules are in `packages/shared/src/manifest.ts` and `packages/shared/src/manifest.schema.json`; the stages are in `packages/shared/src/stages.ts`; running and stopping a job are in `apps/helper/src/job.ts` and `apps/helper/src/stop.ts`.

**State today:** in the code and tested. Unit tests run against a stand-in for macOS; the probe suite runs on the Workshop machine.

## Agent

An Agent is the borrowed engine that does a job's work. AGNTI does not trust it: its limits come from the job's manifest, the sandbox, its spending key and checks run outside it.

Engine adapters are meant to live in `packages/engines`, the only place an engine is named. The package README marks this part **Planned** and says nothing is built there yet; some protocol types and permission helpers exist in code, with tests, but no adapter runs an engine yet.

**Where it lives:** `packages/engines/src/acp/protocol.ts`, `packages/engines/src/acp/permissions.ts` and `packages/engines/src/profiles.ts`.

**State today:** Planned. The engine adapters are not built.

## Sandbox

The Sandbox is the restricted environment a job runs in. A job gets its own folder, cannot write elsewhere, cannot bind a local port, and reaches only the local gateway and search ports its manifest allows, or nothing at all.

Settings are built by code and checked before every write. On macOS the sandbox runtime is pinned at version 0.0.83 and its program is checked against a recorded hash before a job starts; the helper then runs the job as a job user inside it. On Linux the sandbox is Planned.

**Where it lives:** `packages/isolation/src/settings.ts`, `packages/isolation/src/environment.ts` and `packages/isolation/src/mask.ts`; the helper uses it in `apps/helper/src/job.ts` and checks it in `apps/helper/src/preflight.ts`.

**State today:** in the code and tested on macOS (`packages/isolation/test/isolation.test.ts`). Linux is Planned.

## Gateway

The Gateway is the Workshop role's only door to a model. It checks the job's key, the allowed model, the request size and the money, holds the worst-case cost before forwarding, settles the real cost afterwards, and refuses everything else.

Its jobs door has one route and sits on loopback; its admin door needs the helper's token and is never open to a job. Logs carry the key id, model, tokens, cost and result, never the prompt or the key.

**Where it lives:** `apps/gateway/src/gateway.ts`, `apps/gateway/src/keys.ts`, `apps/gateway/src/prices.ts` and `apps/gateway/src/main.ts`.

**State today:** built but not switched on. The README lists what is still required before it is switched on: its own user, a provider key in a file only that user can read, outbound traffic limited to the model's host, and the code read by a reviewer.

## Model

A Model is the text service that writes a chat answer or a job reply. AGNTI treats a model as a name on an allowed route and a price in pence per million tokens; a model with no price is refused.

The chat settings accept only a model address on this machine, and the price table is pinned in configuration. A model priced at zero has only the per-request limit, and calls from a job are capped by the job's budget.

**Where it lives:** `apps/gateway/src/prices.ts`, `apps/server/src/model/client.ts`, `apps/server/src/chat/settings.ts` and the model route in `packages/shared/src/manifest.ts`.

**State today:** built but not switched on. The price table and the server's model client are in code and tested, but no server route calls a model yet and the gateway is not switched on.

## Provider

A Provider is an outside service that serves a model. AGNTI reaches it only through the gateway's upstream adapter, which is the only file that names one; the provider key is read from a file only the gateway's own user can read, and is empty for a local model.

For names, see the [third-party list](/reference/third-party/). The safety boundaries around borrowed parts are described in [security](/reference/security/).

**Where it lives:** `apps/gateway/src/adapters/chat-compatible.ts` and `apps/gateway/src/main.ts`; the list of names is `docs/THIRD-PARTY.md`.

**State today:** built but not switched on. The adapter is in code and tested through the gateway tests, but the gateway that uses it is not switched on.

| Word | One-line meaning | State |
|---|---|---|
| Record | What the owner knows, decided and promised, each with its source. | In the code and tested |
| Chat | Asking a question and getting an answer with citations from the Record. | Built but not switched on |
| Job | One piece of work with a manifest, stages and a verified stop. | In the code and tested |
| Agent | The borrowed engine that does a job's work, under limits. | Planned |
| Sandbox | The restricted folder and network a job runs in. | In the code and tested on macOS; Linux Planned |
| Gateway | The single checked door between jobs and models, with money caps. | Built but not switched on |
| Model | A priced text service reached by name on an allowed route. | Built but not switched on |
| Provider | An outside service that serves a model, reached through the gateway adapter. | Built but not switched on |

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/chat/turns.ts`
- `apps/server/src/chat/prompt.ts`
- `apps/server/src/chat/citations.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/model/client.ts`
- `apps/web/src/screens/Chat.tsx`
- `packages/shared/src/manifest.ts`
- `packages/shared/src/manifest.schema.json`
- `packages/shared/src/stages.ts`
- `packages/engines/src/acp/protocol.ts`
- `packages/engines/src/acp/permissions.ts`
- `packages/engines/src/profiles.ts`
- `packages/isolation/src/settings.ts`
- `packages/isolation/src/environment.ts`
- `packages/isolation/src/mask.ts`
- `apps/helper/src/job.ts`
- `apps/helper/src/stop.ts`
- `apps/helper/src/preflight.ts`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/keys.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/src/adapters/chat-compatible.ts`
- `docs/THIRD-PARTY.md`
