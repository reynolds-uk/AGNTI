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
| **Record** | The record database, the sign-in code and the built web app, in a data folder that must sit outside every repository | Serves the app and its API as one Node process. Saves, supersedes and searches items with their sources, keeps Undo for five minutes, builds context packs, and answers chat messages when a model is set. Plain software: no model saves or finds anything. |
| **Workshop** | Job manifests, a small pool of job users, leases, job folders, the model gateway and the built-in checks | Starts jobs inside the sandbox as a job user, keeps the lease as a hard time limit, masks evidence, then stops the job and proves it stopped. Runs the gateway (built, not switched on) and the built-in checks (the judge), in a second sandbox. Every step that needs root goes through one program, `agnti-priv`, which checks each call against its own root-owned config; it is under review. |
| **Guard** | Backups | Pulls backups from the other two roles, checks their health and sends alerts. Runs no agents and no models. |

## The repository

| Folder | What it holds | Which role runs it |
|---|---|---|
| `apps/web` | The wrapper: screens, components, design tokens and the API client | Record, in the browser |
| `apps/server` | The Record process: HTTP server, API, SQLite record, context builder, and chat answers when `AGNTI_MODEL` is set | Record |
| `apps/helper` | The Workshop process: preflight checks, job user pool, job runner, leases, verified stop, and `agnti-priv` (`apps/helper/priv`), the one program it may run as root | Workshop (built, unit-tested against a stand-in for macOS, not switched on; privileged steps under review) |
| `apps/gateway` | The model gateway: jobs door, admin door, per-job keys, price table and adapters | Workshop (built, not switched on) |
| `packages/shared` | The job manifest, its schema and validator, and the job stages | Shared by every part |
| `packages/engines` | Engine adapters; the entry point exports no adapter yet | Workshop (**Planned**) |
| `packages/isolation` | Isolation adapters: sandbox settings builder, environment and credential masking | Workshop (built, unit-tested against a stand-in; not yet run on a Mac) |
| `packages/checks` | Built-in checks outside the agent (the judge), run in a second sandbox | Workshop (**Planned**) |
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

The helper is built and unit-tested against a stand-in for macOS, but it is not switched on. Its privileged steps are under review. Once switched on, a job goes through these steps in the Workshop role:

1. **Checks, or refuse.** Nothing is made or started if a check fails: the manifest; the pinned sandbox runtime version and the hash of its program; the firewall is on and the job users' anchor holds rules; and a free job user exists that is not root or an administrator.
2. **One job per job user.** A small pool is shared out. A user whose stop was not verified is held out until a person looks.
3. **Run.** The job runs as its job user inside the sandbox, with settings built by `packages/isolation`, a short environment, and the lease as a hard time limit.
4. **Evidence.** Evidence is masked before it is written.
5. **Verified stop.** Always, even after a failure: kill every process of the job user, end the user's launchd session, delete the job's `home/`, then check all four points. A check that cannot run counts as not stopped. The stop must hold within 10 seconds.

## A chat question, start to finish

Today, Chat keeps a message in the record and, when the setting `AGNTI_MODEL` is set, also shows an answer from a model on the same machine. Paid and remote models are **Planned**.

1. **Screen.** The Chat screen shows what you type at once. You choose a kind: note, decision, fact or promise. The screen sends the text to the server and offers Undo for five minutes. It calls the chat route and shows the answer.
2. **Server.** The server accepts a change only from the app, as same-origin JSON of at most 64 KB, and only after sign-in. It saves the text with origin "said" under a conversation source titled "Said in AGNTI", then returns the saved item and the time Undo closes. Taking it back calls the undo address; the item is kept and marked, never deleted.
3. **Record.** The item lives in SQLite with its source and dates. The database refuses deletion, refused word or source changes, a second supersede, and checks without a passage. Search returns exact words first, then full-text matches, best first, leaving out superseded and confidential items unless asked for. The context endpoint builds the pack a model would read within a word budget.
4. **Model.** Chat answers are built and on when `AGNTI_MODEL` is set. The server reads the chat settings once at start and serves `GET` and `POST /api/chat` behind sign-in and the same-origin check. The Chat screen calls it and shows the answer. The model must be on the same machine: `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are **Planned**.

## What is not switched on yet

- **Paid and remote models (Planned).** Chat answers use a model on the same machine: `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are not built.
- **Engine adapters (Planned).** The engines package entry point exports no adapter. Its README lists planned adapters: one for any engine that speaks the Agent Client Protocol, a one-shot fallback, and one named engine adapter. Names of third-party parts are in the [third-party list](/reference/third-party/).
- **Built-in checks (Planned).** The checks package is empty. Its README describes checks run outside the agent that take a brief, a result and evidence, and give pass, fail or needs a person. The judge is planned to run on the Workshop role, in a second sandbox.
- **Project Packs (Planned).** The packs folder holds no pack. Its README says only the sample pack, with an invented persona, belongs in this repository.
- **Deployment templates (Planned).** The deploy folder is empty. Its README says templates and install scripts are for later, and real values are never committed.
- **Job runner and sandbox (not switched on).** The helper is built and unit-tested against a stand-in for macOS, and is not switched on; its privileged steps are under review. The sandbox is built and unit-tested against a stand-in, and has not yet run on a Mac. The workshop probe suite is written and has not run. Isolation on Linux is **Planned**.
- **Gateway (built, not switched on).** The gateway runs on the Workshop role and its code and tests exist, but it is not switched on. Its README lists work not in code that is required before it is switched on: its own user, a file holding the provider key that only that user can read, outbound traffic limited outside the gateway to the model's host, and its code read by a reviewer.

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

### The server, folder by folder

- `attention/`: what needs attention today, read from the record with plain SELECTs.
- `auth/`: passkeys in the record (retired, never deleted), with challenges and CBOR verification.
- `brief/`: the morning brief, built from the record. **Planned: not yet wired.**
- `chat/`: chat answers: settings read at start, the prompt, route, citations, streamed events and recent turns.
- `http/`: the server shell, sign-ins kept on disk and the route handlers. The stage 4 handlers are **Planned: not yet wired.**
- `jobs/`: jobs in the record, approvals, budgets, profiles, schedules, steps, and the runner that moves jobs to the workshop. The scheduler is **Planned: not yet wired.**
- `model/`: a small client for a local chat model, using Node's own fetch and AbortController.
- `notify/`: push notices for the brief and the app.
- `packs/`: Project Packs: reading a pack folder, importing into the record, exporting a project and listing packs.
- `record/`: the record's tables, items, context pack, feedback and integrity. `backup.ts` and `health.ts` are **Planned: not yet wired.**
