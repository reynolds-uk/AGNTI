---
title: Architecture
description: The roles, the apps and packages in the repository, and how a request moves between them.
sidebar:
  order: 1
---

AGNTI is in development. The Record role can be run today. The Workshop role is built and unit-tested against a stand-in for the operating system, but it is not switched on yet. This page explains how the parts in the repository fit together today, and marks anything not built or not switched on yet as **Planned** or says so in words. For what each part depends on and how to replace it, see [Swapping a part](/build/swapping-a-part/).

## Three roles

AGNTI has three roles. Each role holds its own data and does its own work. They can share one machine or sit on separate machines. On one machine, separate users and a firewall do the work a second machine would, which is weaker.

| Role | Holds | Does |
|---|---|---|
| **Record** | The record database and the sign-in code, with saved sign-ins, in a data folder that must sit outside every repository; the built web app from `apps/web/dist` | Serves the app and its API as one Node process. Saves, supersedes and searches items with their sources, keeps Undo for five minutes, builds context packs, keeps jobs, approvals, schedules, passkeys and settings changed in the app, builds the brief, reads model rules, worker profiles and each factory's status file and keeps its tasks and change marks, answers chat messages when `AGNTI_MODEL` is set, sends push notices when `AGNTI_PUSH_URL` is set, offers the record read-only to other AI apps at `POST /mcp` when `AGNTI_MCP` is on with a good key file, and ticks the runner to the helper when the helper link is set. Plain software: no model saves or finds anything. |
| **Workshop** | The manifest of each job it runs, a small pool of job users, leases, job folders, the helper door, the model gateway and, **Planned**, the built-in checks (not switched on yet) | Starts jobs inside the sandbox as a job user, keeps the lease as a hard time limit, masks evidence, then stops the job and proves it stopped. Its helper door has a dry runner and an engine runner. The engine runner is built and tested for one job kind (research from files the owner supplied) through one engine adapter; it is not switched on yet, and other engines and build jobs are **Planned** and not switched on yet. Runs the gateway (built, not switched on yet) and, **Planned**, built-in checks in a second sandbox (not switched on yet). Every step that needs root goes through one program, `agnti-priv`, which checks each call against its own root-owned config; it is under review. |
| **Guard** | Backups | Pulls backups from the other two roles, checks their health and sends alerts (**Planned; not switched on yet**). Runs no agents and no models. |

## The repository

| Folder | What it holds | Which role runs it |
|---|---|---|
| `apps/web` | The wrapper: screens, components, design tokens and the API client | Record, in the browser |
| `apps/server` | The Record process: HTTP server, API, SQLite record, context builder, chat answers when `AGNTI_MODEL` is set, today, brief, jobs, approvals, schedules, passkeys, packs, model rules, worker profiles, factory status, inbox, changes and factories, settings changed in the app, other AI apps at `POST /mcp` when switched on, push notices, the backup and restore commands and the helper link | Record |
| `apps/helper` | The Workshop process: preflight checks, job user pool, dry runner and engine runner, leases, verified stop, recovery of jobs left prepared, the helper door, and `agnti-priv` (`apps/helper/priv`), the one program it may run as root | Workshop (built, unit-tested against a stand-in for the operating system; not switched on yet; privileged steps under review) |
| `apps/gateway` | The model gateway: jobs door, admin door, per-job keys, price table and adapters | Workshop (built, not switched on yet) |
| `packages/shared` | The job manifest, its schema and validator, the job stages, approvals, model rules, schedules and their cost, due dates, worker profiles, and the Project Pack, build and research checks | Shared by every part |
| `packages/engines` | Engine adapters and engine helpers: profiles table, ACP client, protocol and permissions, the launch command for one engine adapter, research from supplied files, build and research job helpers, the judge, redirect and results. The package entry point exports only `part`. | Record (helpers) and Workshop (one engine adapter, built and not switched on yet; other engines and build jobs **Planned** and not switched on yet) |
| `packages/isolation` | macOS isolation adapter: sandbox settings builder, environment and credential masking; Linux **Planned** and not switched on yet | Workshop (built and unit-tested against a stand-in; run on one of the project's own Macs, not switched on yet) |
| `packages/checks` | Built-in checks outside the agent, run in a second sandbox; empty today | Workshop (**Planned; not switched on yet**) |
| `packs` | Project Packs as plain files, with the invented sample pack; imported and exported by command | Record |
| `deploy` | Example launchd service files for the Record and its nightly backup, environment examples and the pack import script; real values are never committed | Not run by a role |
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

The helper is built and unit-tested against a stand-in for macOS, but it is not switched on yet. Its privileged steps are under review. The helper door has a dry runner, which returns steps and a verdict and runs nothing, and an engine runner. The engine runner is built and tested for one job kind today: research from files the owner supplied, through one engine adapter. Other engines and build jobs are **Planned** and not switched on yet. When the helper is switched on, a job goes through these steps in the Workshop role:

1. **Checks, or refuse.** Nothing is made or started if a check fails: the manifest; the pinned sandbox runtime version and the hash of its program; the firewall is on and the job users' anchor holds rules; and a free job user exists that is not root or an administrator. The engine runner also refuses bad input files, an unknown adapter or version, a changed engine program, a model it does not offer, or any network but the gateway door.
2. **One job per job user.** A small pool is shared out. A user whose stop was not verified is held out until a person looks.
3. **Run.** The job runs as its job user inside the sandbox, with settings built by `packages/isolation`, a short environment, and the lease as a hard time limit. The engine runner mints one gateway key for the job through `agnti-priv`; the key reaches the job only through its root-only variables file. The lease is renewed each time the Record asks after the job; with no renewal within the set time, the job is stopped.
4. **Evidence.** Evidence is masked before it is written.
5. **Verified stop.** Always, even after a failure. `agnti-priv stop` closes the job's gateway key first when one was minted, kills every process of the job user, ends the user's launchd session, deletes the job's `home/` and `work/`, then checks all four points: no process, no socket, no file outside the job folder, and both `home/` and `work/` gone. A key it cannot close or a check that cannot run counts as not stopped. The stop must hold within 10 seconds.

## A chat question, start to finish

Today, Chat does two things. If you pick a kind, it keeps what you type in the record. If you leave the kind unset and the setting `AGNTI_MODEL` is set, it asks a model on the same machine and shows the answer. Paid and remote models are **Planned** and not switched on yet.

1. **Screen.** The Chat screen shows what you type at once. You may choose a kind: note, decision, fact or promise. With a kind, the screen sends the text to the server and offers Undo for five minutes. With no kind, it calls the chat route and, when a model is set, shows the answer as it streams.
2. **Server.** The server accepts a change only from the app, as same-origin JSON of at most 64 KB, and only after sign-in. It saves the text with origin "said" under a conversation source titled "Said in AGNTI", then returns the saved item and the time Undo closes. Taking it back calls the undo address; the item is kept and marked, never deleted.
3. **Record.** The item lives in SQLite with its source and dates. The database refuses deletion, word or source changes, a second supersede, a second take-back, and checked records without a passage. Search returns exact words first, then full-text matches, best first, leaving out taken-back items always, and superseded and confidential items unless asked for. The context endpoint builds the pack a model would read within a word budget.
4. **Model.** Chat answers are built and on when `AGNTI_MODEL` is set and its settings are valid. The server reads the chat settings once at start; a wrong setting leaves the server running and Chat off, with the reason shown. It serves `GET` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. A question is JSON of at most 10 MB, its files included, and 1 to 60,000 characters after trimming, 8,000 for the local AI. The Chat screen calls it and shows the answer. The model must be on the same machine: when set, `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are **Planned** and not switched on yet.

## What is not switched on yet

- **Paid and remote models (Planned).** Chat answers use a model on the same machine: `AGNTI_MODEL_URL` must point at this machine. Paid and remote models are not built or switched on yet.
- **Engine adapters (one built, not switched on yet; more Planned).** The helper's engine runner starts one engine over the Agent Client Protocol, for one job kind: research from files the owner supplied. It is built and tested against a stand-in and is not switched on yet. Other engines and build jobs are **Planned** and not switched on yet. The engines package also has the profiles table, ACP client, protocol and permissions, the launch command for that adapter, build and research helpers, the judge, redirect and results; its entry point exports only `part`. Its README describes what is built; names of third-party parts are in the [third-party list](/reference/third-party/).
- **Built-in checks (Planned).** The checks package is empty; it exports only `part`. Its README describes checks that run outside the agent: a brief, a result and evidence in; pass, fail or needs a person out. Nothing here is built or switched on yet; they are planned to run on the Workshop role, in a second sandbox.
- **Project Packs (loaded by command, but for the sample; remote loading Planned).** The packs folder holds the invented sample pack, which Today loads with one tap; its README says only the sample pack belongs in this repository and real packs are never committed. Loading any other pack is a command on the Record machine; the server lists loaded packs at `GET /api/packs` and the Projects screen shows them. Loading another pack from a screen or over the network is **Planned** and not switched on yet.
- **Deployment templates (templates only).** The deploy folder holds example launchd service files for the Record and its nightly backup, environment examples and the pack import script; real values are never committed. AGNTI does not install a service for you: you copy, edit and load the example yourself.
- **Job runner and sandbox (not switched on yet).** The helper is built and unit-tested against a stand-in for macOS, and is not switched on yet; its privileged steps are under review. The helper door has a dry runner and an engine runner; the engine runner runs one adapter for research from supplied files and is not switched on yet. Other engines and build jobs are **Planned** and not switched on yet. The sandbox is built and unit-tested against a stand-in, and has run on one of the project's own Macs. The workshop probe suite has run on one of the project's own Macs. Isolation on Linux is **Planned** and not switched on yet.
- **Gateway (built, not switched on yet).** The gateway runs on the Workshop role and its code and tests exist, but it is not switched on yet. Its README lists work not in code that is required before it is switched on: its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway to the model's host. Its code passed review on 16th December; what remains are the switch-on proofs on the Workshop machine.

## Not yet

- **The morning brief's headline written by a model.** Today serves the brief built from the record; `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `apps/server/src/notify/brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.

## Where this is in the code

- `apps/web/src/App.tsx`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/screens/Projects.tsx`
- `apps/web/src/api.ts`
- `apps/server/src/main.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/http/profiles-routes.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/record/backup-cli.ts`
- `apps/server/src/record/restore-cli.ts`
- `apps/server/src/record/health.ts`
- `apps/server/src/factory/status.ts`
- `apps/server/src/brief/from-record.ts`
- `apps/server/src/brief/brief-notice.ts`
- `apps/server/src/jobs/scheduler.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/jobs/link.ts`
- `apps/server/src/jobs/runner-adapter.ts`
- `apps/server/src/mcp/gate.ts`
- `apps/server/src/mcp/protocol.ts`
- `apps/server/src/mcp/tools.ts`
- `apps/server/src/settings/registry.ts`
- `apps/server/src/settings/store.ts`
- `apps/server/src/settings/status.ts`
- `apps/server/src/settings/parts.ts`
- `apps/server/src/settings/diagnostics.ts`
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
- `apps/helper/src/engine-runner.ts`
- `apps/helper/src/engine-config.ts`
- `apps/helper/src/recover.ts`
- `apps/helper/priv/agnti-priv.ts`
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
- `packages/shared/src/schedule-cost.ts`
- `packages/shared/src/worker-profile.ts`
- `packages/isolation/src/settings.ts`
- `packages/isolation/src/environment.ts`
- `packages/isolation/src/mask.ts`
- `packages/engines/src/index.ts`
- `packages/engines/src/profiles.ts`
- `packages/engines/src/launch.ts`
- `packages/engines/src/acp/client.ts`
- `packages/engines/src/files-research.ts`
- `packages/engines/src/research-prompt.ts`
- `packages/engines/src/build-job.ts`
- `packages/engines/src/judge.ts`
- `packages/engines/src/research-job.ts`
- `packages/engines/src/redirect.ts`
- `packages/engines/src/result.ts`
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
- `brief/`: the morning brief, built from the record and served at `/api/brief`; the Today screen shows it. From seven in the morning on the Record machine's own clock, once a day, when the brief has something in it, the fixed notice `Your morning brief is ready` is sent when phone notices are set up (`AGNTI_PUSH_URL`) and switched on (`AGNTI_NOTICE_BRIEF`); it holds nothing from the record and a tap opens AGNTI, where Today shows the brief. It waits out quiet hours, is not sent after noon, and a restart never sends it twice.
- `chat/`: chat answers: settings read at start, the prompt, route, citations, streamed events and kept conversations; also the check command and the ten-question set.
- `factory/`: the factory status file (`status.ts`, read on each request and served at `/api/factory`), the inbox of queued tasks (`inbox.ts`), waiting changes and their marks (`changes.ts`, `marks.ts`), every factory folder (`places.ts`) and the watch that sends factory notices (`watch.ts`, `watch-run.ts`, `watch-all.ts`). The server never writes the status file or the changes folder; it writes task files and `review-marks.json` in each factory's inbox. The plain-file join with the factory is [The factory contract](/build/factory-contract/).
- `http/`: the server shell, sign-ins kept on disk and the route handlers for chat, records, jobs, approvals, passkeys, schedules, rules, workers, today, brief, factory, settings and system, and `/mcp` for other AI apps. The routes are wired in `server.ts`; `stage4-routes.ts` holds some of them as plain functions for tests. The server counts its own finished requests in memory for the last hour and answers `GET /api/system/requests` with how many there were, how many failed and the slowest one. The counter keeps only the time, status and duration in twelve five-minute steps; it never keeps an address's query, a body or a header, and it is lost on restart.
- `jobs/`: jobs in the record, approvals and their expiry, budgets, profiles, schedules, steps, the runner and its helper link client, the first-job command, and the runner tick. The scheduler, approval expiry and helper link run in the server on timers.
- `mcp/`: the record offered read-only to other AI apps through the Model Context Protocol at `POST /mcp`, off unless `AGNTI_MCP` is `on` and `AGNTI_MCP_KEY_PATH` names a good key file. `gate.ts` reads the key file once, checks the `Authorization: Bearer` key, refuses web-page origins, counts calls a minute and counts reads a day; `protocol.ts` answers the protocol's requests and older handshakes; `tools.ts` lists the four read-only tools and runs them, never offering confidential items, items taken back or older versions of corrected items.
- `model/`: a small client for a local chat model, using Node's own fetch and AbortController, and the list of models the model server offers for the chat model choice.
- `notify/`: push notices for approvals, finished or failed jobs, the morning brief and the factory. The brief's notice is the fixed `Your morning brief is ready`, with nothing from the record; `brief-push.ts` builds a brief push text with counts, which is still called by nothing.
- `packs/`: Project Packs: reading a pack folder, importing into the record, exporting a project and listing packs.
- `record/`: the record's tables, items, context pack, feedback and integrity. `backup.ts` and `backup-cli.ts` make the backup and its command, `restore-cli.ts` restores a backup, and `health.ts` checks the record's tables, schema and integrity for the System status and at start.
- `settings/`: the one list of every setting (`registry.ts`), values changed in the app (`store.ts`), the System status report and reachability checks (`status.ts`), how the parts are put together (`parts.ts`) and the plain diagnostics summary (`diagnostics.ts`).

*Checked against the code on the 28th of December 2026.*
