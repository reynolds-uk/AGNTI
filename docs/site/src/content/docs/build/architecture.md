---
title: Architecture
description: The roles, the apps and packages in the repository, and how a request moves between them.
sidebar:
  order: 1
---

AGNTI is in development. There is nothing to install yet. This page explains how the parts in the repository fit together today, and marks anything not switched on as **Planned**.

## Three roles

AGNTI has three roles. Each role holds its own data and does its own work. They can share one machine or sit on separate machines. On one machine, separate users and a firewall do the work a second machine would, which is weaker.

| Role | Holds | Does |
|---|---|---|
| **Record** | The record database, the sign-in code and the built web app, in a data folder that must sit outside every repository | Serves the app and its API as one Node process. Saves, supersedes and searches items with their sources, keeps Undo for five minutes, and builds context packs. Plain software: no model saves or finds anything. |
| **Workshop** | Job manifests, a small pool of job users, leases and job folders | Starts jobs inside the sandbox as a job user, keeps the lease as a hard time limit, masks evidence, then stops the job and proves it stopped. Uses `sudo -n` for a fixed list of privileged commands on the Workshop machine. |
| **Guard** | The model gateway: one key per job stored only as a hash, the pinned price table, and spend held and settled, all in memory | The Workshop role's only door to a model. Checks the job's key, the model, the request size and the money, forwards the request, counts the cost and refuses everything else. Any error refuses. Its admin door needs the helper's token and is never among a job's doors. |

## The repository

| Folder | What it holds | Which role runs it |
|---|---|---|
| `apps/web` | The wrapper: screens, components, design tokens and the API client | Record, in the browser |
| `apps/server` | The Record process: HTTP server, API, SQLite record, context builder, and chat and model helpers not yet connected | Record |
| `apps/helper` | The Workshop process: preflight checks, job user pool, job runner, leases, verified stop and privileged commands | Workshop |
| `apps/gateway` | The model gateway: jobs door, admin door, per-job keys, price table and adapters | Guard |
| `packages/shared` | The job manifest, its schema and validator, and the job stages | Shared by every part |
| `packages/engines` | Engine adapters; the entry point exports no adapter yet | Workshop (**Planned**) |
| `packages/isolation` | Isolation adapters: sandbox settings builder, environment and credential masking | Workshop |
| `packages/checks` | Built-in checks outside the agent; empty | Guard (**Planned**) |
| `packs` | Project Packs, exported and imported as files; empty | **Planned** |
| `deploy` | Service file and install script templates; empty | **Planned** |
| `docs` | Developer docs, security policy and third-party list; the last two become Reference pages | Not run by a role |
| `tools/checks` | The repository checks (secrets, names, vendors, excluded paths) and their tests | Development only |

## A job, start to finish

A manifest says what one job may do: its engine, model route, environment, authority, budget and deadline. Anything not declared is denied. The shared package checks the manifest, and defines the stages a job moves through in `packages/shared/src/stages.ts`.

Every job starts at `requested`. The stages, in the order the file lists them, are:

| Stage | What may follow |
|---|---|
| `requested` | `shaped`, `needs-you`, `cancelled` |
| `shaped` | `authorised`, `needs-you`, `cancelled` |
| `authorised` | `running`, `needs-you`, `cancelled` |
| `running` | `verifying`, `cancelled`, `failed` |
| `verifying` | `done`, `failed`, `needs-you` |
| `done` | Nothing; the job has ended |
| `needs-you` | `shaped`, `authorised`, `cancelled` |
| `cancelled` | Nothing; the job has ended |
| `failed` | Nothing; the job has ended |

Any move not listed is refused. The same file lists the on-screen words: Capture, Shape, Do, Ship and Learn.

In the Workshop role, a job goes through these steps:

1. **Checks, or refuse.** Nothing is made or started if a check fails: the manifest; the pinned sandbox runtime version and the hash of its program; the firewall is on and the job users' anchor holds rules; and a free job user exists that is not root or an administrator.
2. **One job per job user.** A small pool is shared out. A user whose stop was not verified is held out until a person looks.
3. **Run.** The job runs as its job user inside the sandbox, with settings built by `packages/isolation`, a short environment, and the lease as a hard time limit.
4. **Evidence.** Evidence is masked before it is written.
5. **Verified stop.** Always, even after a failure: kill every process of the job user, end the user's launchd session, delete the job's `home/`, then check all four points. A check that cannot run counts as not stopped. The stop must hold within 10 seconds.

## A chat question, start to finish

Today, a message in Chat is kept in the record and nothing more. Answers from a model are **Planned**.

1. **Screen.** The Chat screen shows what you type at once. You choose a kind: note, decision, fact or promise. The screen sends the text to the server and offers Undo for five minutes.
2. **Server.** The server accepts a change only from the app, as same-origin JSON of at most 64 KB, and only after sign-in. It saves the text with origin "said" under a conversation source titled "Said in AGNTI", then returns the saved item and the time Undo closes. Taking it back calls the undo address; the item is kept and marked, never deleted.
3. **Record.** The item lives in SQLite with its source and dates. The database refuses deletion, refused word or source changes, a second supersede, and checks without a passage. Search returns exact words first, then full-text matches, best first, leaving out superseded and confidential items unless asked for. The context endpoint builds the pack a model would read within a word budget.
4. **Model. Planned.** No model is called from this path today. The Chat screen says answers come next, and the server has no chat answer route. Code exists for a local model client and chat helpers, and the planned flow is written up in `docs/CHAT.md`: the server would find notes in the record, offer them as numbered sources, ask a model on the same machine for an answer, stream it to the screen, and remove any citation that was not offered. The answer would not be kept.

## What is not switched on yet

- **Model answers in Chat (Planned).** The web README says answers come with order A3. The small local model client and chat helpers in the server are not connected to an HTTP route, and the screen only keeps what you say.
- **Engine adapters (Planned).** The engines package entry point exports no adapter. Its README lists planned adapters: one for any engine that speaks the Agent Client Protocol, a one-shot fallback, and one named engine adapter. Names of third-party parts are in the [third-party list](/reference/third-party/).
- **Built-in checks (Planned).** The checks package is empty. Its README describes checks run outside the agent that take a brief, a result and evidence, and give pass, fail or needs a person.
- **Project Packs (Planned).** The packs folder holds no pack. Its README says only the sample pack, with an invented persona, belongs in this repository.
- **Deployment templates (Planned).** The deploy folder is empty. Its README says templates and install scripts are for later, and real values are never committed.
- **Isolation on Linux (Planned).** The isolation README marks Linux as planned. The pinned sandbox runtime and the macOS tests are in code.
- **Gateway prerequisites (Planned).** The gateway code and tests exist, but its README lists work not in code that is required before it is switched on: its own user, a file holding the provider key that only that user can read, outbound traffic limited outside the gateway to the model's host, and its code read by the Review chat.

## Where this is in the code

- `apps/web/src/App.tsx`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/api.ts`
- `apps/server/src/main.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/model/client.ts`
- `apps/helper/src/index.ts`
- `apps/helper/src/job.ts`
- `apps/helper/src/pool.ts`
- `apps/helper/src/preflight.ts`
- `apps/helper/src/stop.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/keys.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/src/adapters/chat-compatible.ts`
- `packages/shared/src/stages.ts`
- `packages/shared/src/manifest.ts`
- `packages/shared/src/manifest.schema.json`
- `packages/isolation/src/settings.ts`
- `packages/isolation/src/environment.ts`
- `packages/isolation/src/mask.ts`
- `packages/engines/src/index.ts`
- `packages/checks/src/index.ts`
- `packs/README.md`
- `deploy/README.md`
- `docs/CHAT.md`
