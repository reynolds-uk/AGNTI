---
title: Architecture
description: The roles, the apps and packages in the repository, and how a request moves between them.
sidebar:
  order: 1
---

AGNTI is in development. The Record role can be installed and run today; the Workshop role is built but not switched on. This page explains how the parts in the repository fit together today, and marks anything not built yet as **Planned**.

## Three roles

AGNTI has three roles. Each role holds its own data and does its own work. They can share one machine or sit on separate machines. On one machine, separate users and a firewall do the work a second machine would, which is weaker.

| Role | Holds | Does |
|---|---|---|
| **Record** | The record database and the sign-in code, with saved sign-ins, in a data folder that must sit outside every repository; the built web app from `apps/web/dist` | Serves the app and its API as one Node process. Saves, supersedes and searches items with their sources, keeps Undo for five minutes, builds context packs, keeps jobs, approvals, schedules, passkeys and the brief, answers chat messages when a model is set, and ticks the runner to the helper when the helper link is set. Plain software: no model saves or finds anything. |
| **Workshop** | Job manifests, a small pool of job users, leases, job folders, the helper door, the model gateway and, **Planned**, the built-in checks | Starts jobs inside the sandbox as a job user, keeps the lease as a hard time limit, masks evidence, then stops the job and proves it stopped. Opens the helper door for the Record machine; only a dry runner exists behind it, and real engines are **Planned**. Runs the gateway (built, not switched on) and, **Planned**, the built-in checks (the judge) in a second sandbox. Every step that needs root goes through one program, `agnti-priv`, which checks each call against its own root-owned config; it is under review. |
| **Guard** | Backups | Pulls backups from the other two roles, checks their health and sends alerts. Runs no agents and no models. |

## The repository

| Folder | What it holds | Which role runs it |
|---|---|---|
| `apps/web` | The wrapper: screens, components, design tokens and the API client | Record, in the browser |
| `apps/server` | The Record process: HTTP server, API, SQLite record, context builder, chat answers when `AGNTI_MODEL` is set, jobs, approvals, schedules, brief, passkeys, packs, push notices, the backup command and the helper link | Record |
| `apps/helper` | The Workshop process: preflight checks, job user pool, job runner, leases, verified stop, the helper door and dry runner, and `agnti-priv` (`apps/helper/priv`), the one program it may run as root | Workshop (built, unit-tested against a stand-in for macOS, not switched on; privileged steps under review) |
| `apps/gateway` | The model gateway: jobs door, admin door, per-job keys, price table and adapters | Workshop (built, not switched on) |
| `packages/shared` | The job manifest, its schema and validator, the job stages, approvals, model rules, schedules, worker profiles, and the Project Pack, build and research checks | Shared by every part |
| `packages/engines` | Engine adapters and engine helpers: profiles table, ACP client, protocol and permissions, build and research job helpers, the judge, redirect and results; the entry point exports no adapter yet | Record (helpers) and Workshop (**Planned** adapters) |
| `packages/isolation` | Isolation adapters: sandbox settings builder, environment and credential masking | Workshop (built, unit-tested against a stand-in; not yet run on a Mac) |
| `packages/checks` | Built-in checks outside the agent (the judge), run in a second sandbox | Workshop (**Planned**) |
| `packs` | Project Packs as plain files, with the invented sample pack; imported and exported by command | Record |
| `deploy` | Service, environment and install script templates for the Record role; real values are never committed | Not run by a role |
| `docs` | Developer docs, security policy and third-party list; copied into the Reference section of the docs site on build | Not run by a role |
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

Today, Chat does two things. If you pick a kind, it keeps what you type in the record. If you leave the kind unset and the setting `AGNTI_MODEL` is set, it asks a model on the same machine and shows the answer. Paid and remote models are **Planned**.

1. **Screen.** The Chat screen shows what you type at once. You may choose a kind: note, decision, fact or promise. With a kind, the screen sends the text to the server and offers Undo for five minutes. With no kind, it calls the chat route and shows the answer as it streams.
2. **Server.** The server accepts a change only from the app, as same-origin JSON of at most 64 KB, and only after sign-in. It saves the text with origin "said" under a conversation source titled "Said in AGNTI", then returns the saved item and the time Undo closes. Taking it back calls the undo address; the item is kept and marked, never deleted.
3. **Record.** The item lives in SQLite with its source and dates. The database refuses deletion, refused word or source changes, a second supersede, and checks without a passage. Search returns exact words first, then full-text matches, best first, leaving out superseded and confidential items unless asked for. The context endpoint builds the pack a model would read within a word budget.
4. **Model.** Chat answers are built and on when `AGNTI_MODEL` is set. The server reads the chat settings once at start; a wrong setting leaves the server running and Chat off, with the reason shown. It serves `GET` and `POST /api/chat` behind sign-in and the same-origin check. A question is JSON of at most 16 KB. The Chat screen calls it and shows the answer. The model must be on the same machine: `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are **Planned**.

## What is not switched on yet

- **Paid and remote models (Planned).** Chat answers use a model on the same machine: `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are not built.
- **Engine adapters (Planned).** The engines package has protocol, permission and profile code, build and research job helpers, and the judge, all built and tested, but no engine runs yet: the entry point exports no adapter. Its README lists planned adapters: one for any engine that speaks the Agent Client Protocol, a one-shot fallback, and one named engine adapter. Names of third-party parts are in the [third-party list](/reference/third-party/).
- **Built-in checks (Planned).** The checks package is empty. Its README describes checks run outside the agent that take a brief, a result and evidence, and give pass, fail or needs a person. The judge is planned to run on the Workshop role, in a second sandbox.
- **Project Packs (loaded by command; remote loading Planned).** The packs folder holds the invented sample pack; its README says only the sample pack belongs in this repository and real packs are never committed. Loading a pack is a command on the Record machine; the server lists loaded packs at `GET /api/packs` and the Projects screen shows them. Loading a pack from a screen or over the network is **Planned**.
- **Deployment templates (templates only).** The deploy folder holds service, environment and install script examples for the Record role; real values are never committed. Keeping the server running as a service is still **Planned**.
- **Job runner and sandbox (not switched on).** The helper is built and unit-tested against a stand-in for macOS, and is not switched on; its privileged steps are under review. The helper door and its dry runner are built; real engines behind it are **Planned**. The sandbox is built and unit-tested against a stand-in, and has not yet run on a Mac. The workshop probe suite is written and has not run. Isolation on Linux is **Planned**.
- **Gateway (built, not switched on).** The gateway runs on the Workshop role and its code and tests exist, but it is not switched on. Its README lists work not in code that is required before it is switched on: its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway to the model's host. Its code passed review on 16th December; what remains are the switch-on proofs on the Workshop machine.

## Where this is in the code

- `apps/web/src/App.tsx`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/screens/Projects.tsx`
- `apps/web/src/api.ts`
- `apps/server/src/main.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/record/backup-cli.ts`
- `apps/server/src/brief/from-record.ts`
- `apps/server/src/jobs/scheduler.ts`
- `apps/server/src/packs/cli.ts`
- `apps/server/src/model/client.ts`
- `apps/helper/src/index.ts`
- `apps/helper/src/job.ts`
- `apps/helper/src/pool.ts`
- `apps/helper/src/preflight.ts`
- `apps/helper/src/stop.ts`
- `apps/helper/src/api.ts`
- `apps/helper/src/serve.ts`
- `apps/helper/src/dry-runner.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/keys.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/src/adapters/chat-compatible.ts`
- `packages/shared/src/stages.ts`
- `packages/shared/src/manifest.ts`
- `packages/shared/src/manifest.schema.json`
- `packages/shared/src/model-rules.ts`
- `packages/shared/src/pack.ts`
- `packages/shared/src/schedule.ts`
- `packages/shared/src/worker-profile.ts`
- `packages/isolation/src/settings.ts`
- `packages/isolation/src/environment.ts`
- `packages/isolation/src/mask.ts`
- `packages/engines/src/index.ts`
- `packages/engines/src/profiles.ts`
- `packages/engines/src/acp/client.ts`
- `packages/engines/src/build-job.ts`
- `packages/engines/src/judge.ts`
- `packages/engines/src/research-job.ts`
- `packages/engines/src/redirect.ts`
- `packages/checks/src/index.ts`
- `packs/README.md`
- `packs/sample/pack.json`
- `deploy/README.md`
- `deploy/record/record.env.example`
- `docs/CHAT.md`
- `docs/ENGINES.md`
- `docs/GATEWAY.md`
- `docs/PACKS.md`

### The server, folder by folder

- `attention/`: what needs attention today, read from the record with plain SELECTs; served at `/api/today`.
- `auth/`: passkeys in the record (retired, never deleted), with challenges and CBOR verification.
- `brief/`: the morning brief, built from the record and served at `/api/brief`; the Today screen shows it.
- `chat/`: chat answers: settings read at start, the prompt, route, citations, streamed events and recent turns; also the check command and the ten-question set.
- `http/`: the server shell, sign-ins kept on disk and the route handlers for chat, records, jobs, approvals, passkeys, schedules, rules, workers, today and brief. The stage 4 routes are wired in `server.ts`; `stage4-routes.ts` holds the same routes as plain functions for tests.
- `jobs/`: jobs in the record, approvals, budgets, profiles, schedules, steps, and the runner that moves jobs to the workshop when the helper link is set. The scheduler runs in the server on a timer.
- `model/`: a small client for a local chat model, using Node's own fetch and AbortController.
- `notify/`: push notices for approvals and finished or failed jobs; `brief-push.ts` builds the brief's push text but nothing sends it yet (**Planned**).
- `packs/`: Project Packs: reading a pack folder, importing into the record, exporting a project and listing packs.
- `record/`: the record's tables, items, context pack, feedback and integrity. `backup.ts` and `backup-cli.ts` make the backup and its command. `health.ts` is **Planned: not yet wired.**

<!-- checked against the code: 17th December -->
