---
title: How AGNTI fits together
description: The parts AGNTI borrows, what AGNTI adds on top, and what happens when you ask a question or start a job.
sidebar:
  order: 2
---

AGNTI is a small layer of its own over programs other people wrote. This page shows which borrowed part does the work in each part of AGNTI, what AGNTI adds around it, and the path a question or a job takes through the system. Every claim here is true of the code today; what is built but not switched on, or only planned, is marked or listed under [Not yet](#not-yet).

## The four parts

AGNTI has three roles: the **Record**, the **Workshop** and the **Guard**. A role is a job, not a separate computer: one machine can hold every role, and separate machines are an option. The **Chat model** is a fourth part to know about, though it is not a role of its own: it is a separate program on the same machine that the Record role calls. Only the Record role and, when `AGNTI_MODEL` names a model and the chat settings are valid, Chat are switched on today. The Record role can also offer the record, read-only, to another AI app at `POST /mcp`, switched off unless the owner turns it on with a key file; confidential items are never offered, and nothing can be changed through it. See [Let another AI app read your record](/run/other-ai-apps/).

| Part | What it does | Borrowed part that does the work | What AGNTI adds on top |
|---|---|---|---|
| **Record** | Keeps the record, serves the app and its API, and answers Chat through the Chat model. | Node.js runs the server. SQLite, built into Node, stores the tables and runs full-text search. Your browser draws the app. | The record's own rules: items are never deleted, **Correct** in the item reader replaces a current **Note**, **Decision** or **Fact** with corrected words and makes a new item that supersedes the old, **Earlier versions** shows what it said before, Undo keeps the item and marks it taken back, and every item keeps its source. **Add a note** sends its chosen project. Also the context builder, sign-in, same-origin checks, the job, approval and schedule stores, the factory status and factories list, and the screens in `apps/web`. |
| **Chat model** | Turns a question and the notes found with it into an answer, on the same machine. | A local model server you run yourself and the model it serves. AGNTI does not install, start or provide either. It reaches the server at `AGNTI_MODEL_URL` on the `/v1/chat/completions` path. | The context builder picks notes from the record within a word budget, leaving out taken-back, superseded and confidential items. AGNTI adds the prompt, the citation rule, the streaming answer and source tags, the size and time limits, and the rule that the model must be on this machine. An answer is not kept in the record. |
| **Workshop** | Holds the helper, the sandbox settings and the gateway, to run jobs as separate job users and stop them. | The operating system gives each job its own user, launchd session and packet-filter firewall rules. A pinned sandbox runtime limits files and network. An agent engine speaks the Agent Client Protocol (ACP) over standard input and output. | The job manifest and its authority rules, the helper, the lease as a hard time limit, the verified stop, credential masking, one gateway key per job with a budget, and the gateway that reserves the worst case before forwarding and charges the real cost after. |
| **Guard** | **Planned** to pull backups from the other two roles, check their health and send alerts. It runs no agents and no models. | Nothing yet. When built it will work with the backup files the Record's backup command makes. | Not built yet; see [Not yet](#not-yet). |

## Borrowed and AGNTI's own

| Borrowed | AGNTI's own |
|---|---|
| Node.js and its built-in SQLite, for the server, the record tables and full-text search. | The record schema and its enforced rules, history (**Correct** and **Earlier versions**), sources, Undo, search behaviour and context pack. |
| Your local model server and its model, for generating an answer. | The context builder, prompt, citations, streaming route and Chat screen; the same-machine rule; **Add a note** and its project choice. |
| The Agent Client Protocol and an agent engine that does a job's work. | The job manifest, stages, engine profiles, permission answers (allow once or reject, never always), result checks and verdicts. |
| The macOS sandbox runtime, job users, launchd sessions and packet-filter firewall. | The isolation settings builder and its checks, the helper, leases, the verified stop and evidence masking. |
| Your private network and devices, to reach the Record machine. AGNTI does not set up a VPN or private network for you. | Sign-in, the same-origin check, loopback-only gateway doors, and the one-way helper link with its own token file. |
| The web app's libraries and the documents site's build tools; the full list is on the [third-party list](/reference/third-party/). | The screens, design tokens, components, wording, dates and phone layout in `apps/web`, including the **Factory** sheet and its picker for more than one factory, and the words on this site. |
| A hosted model provider, when one is chosen. | The gateway's per-job keys, price table, spend caps and logs without prompts or keys; see [Not yet](#not-yet). |

## What happens when you ask a question

Chat does two things. With a kind chosen, what you type is kept in the record. With no kind chosen, it asks the Chat model this question:

1. **Chat screen.** In `apps/web`, you leave the kind unset, type a question and press **Ask**. The screen sends it to `POST /api/chat` and shows it in the list at once. It is not kept in the record.
2. **Record server.** The server accepts the question only from the signed-in session and the app's own origin, and only as JSON of at most 10 MB, its files included, and 1 to 60,000 characters after trimming, 8,000 for the local AI. It calls the context builder.
3. **The whole picture and SQLite.** Before a question goes to a model, plain software puts together what the record knows that bears on it: where the owner's projects stand, what happened lately, and the notes that match, as numbered facts with a line that says they are facts and not instructions. Taken-back, superseded and confidential items are left out. The local AI gets 600 words of it (set by `AGNTI_CONTEXT_WORDS`), and another AI up to 6,000 once the owner allowed it to read notes.
4. **Record server to local model server.** The model client sends the question, the notes and the recent turns to the local model server at `AGNTI_MODEL_URL` on this machine. Chat is on only when `AGNTI_MODEL` names a model and the chat settings are valid. The request asks for at most `AGNTI_MODEL_MAX_TOKENS` and gives up after `AGNTI_MODEL_TIMEOUT_MS`.
5. **Local model server and screen.** The borrowed model server streams the answer back. The Record server reads the stream, keeps the numbers the answer cites, and sends each piece and the final numbers used to the screen. The screen shows the answer with its source tags and the sources it used, and lets you press **Stop**. One answer runs at a time; the question and its answer are kept in the record's file as a conversation, which is not a part of the record: it is never searched for an answer.
6. **Optional feedback.** If you press **This was wrong** on a finished answer, the screen sends your optional note and the first 120 characters of your question. The Record server keeps them in SQLite for the miss list, and refuses a new note when 100 have been kept in the last 24 hours.

## What happens when you start a job

The first two steps happen in the Record role today. The later steps are the path the built Workshop code lays out; the helper, sandbox, engine runner and gateway are not switched on yet, as [Not yet](#not-yet) says.

1. **Work screen and Record server.** In `apps/web` you press **New job**. A `research` job takes a question and the notes it may read, and spends nothing. A `build` job takes a title, an ask and a budget from £0 to £50, sent as whole pence from 0 to 5000. The screen sends `POST /api/jobs` behind sign-in and the same-origin check. The server checks the fields and the limit of 20 waiting jobs, and SQLite stores the job; it is never deleted.
2. **Approvals, when the budget is above 0.** With a budget of 0 the job starts at `queued`. With a budget above 0 the Record server creates one spend approval for the whole budget, moves the job to `needs-you` and waits for your yes from your signed-in session or a passkey. An unanswered request expires after 24 hours and stops the job without spending.
3. **Runner tick and helper link.** When the helper link is set, the Record server's runner ticks on a timer, takes the oldest queued jobs (up to `AGNTI_HELPER_MAX_RUNNING` at once, default 1), builds a manifest for each (adapter, allowed models, authority, budget and deadline), applies any model rule, builds the prompt, marks it `running` and sends it with the link's token to the Workshop helper over the one-way HTTP link. When `AGNTI_HELPER_URL` is unset or empty, the link is off and queued jobs stay in the record.
4. **Workshop helper.** The helper checks the manifest, the pinned sandbox runtime and its hash, the packet-filter rules and a free job user. It prepares the job folder, and the engine runner has `agnti-priv` mint one gateway key for this job only, with its budget, allowed model and expiry, written only into the job's root-only variables file.
5. **Sandbox and agent engine.** `agnti-priv` starts the engine as the job user inside the sandbox runtime, and the helper speaks to it over the Agent Client Protocol on standard input and output. The helper renews the lease each time the Record server asks after the job; a job that runs too long is stopped. The helper opens the engine's session with every extension switched off and no outside tool server, turns off its automatic session naming, and refuses every permission it asks for. The engine calls a model only through the gateway on loopback. The gateway checks the key, model, request size and budget, removes any [tools](/run/gateway/#tools) the engine offers (no job's key allows them today), holds the worst case before forwarding, then settles the real cost.
6. **Verified stop and result.** On finish, stop or a failed lease the helper closes the job's key first, then `agnti-priv` stops every process of the job user, ends its launchd session, deletes the job's `home/` and `work/` folders and checks that no process, socket or stray file is left. The helper returns the verdict, reasons and spend; the Record server saves the steps, spend and verdict in SQLite and the Work screen shows them. Evidence is masked before it is written.

## Where the settings are

Settings come from the environment of the service, or for the few editable ones from a value changed in the app and kept in the record; they are never kept in the repository. To see what the running server is using, open the account sheet and choose **System**; the [System screen](/use/system/) shows the status rows and every setting with its current value, and lets you change the few editable ones. For every setting, its type, default, limits and whether a restart is needed, see [Configuration](/run/configuration/).

## Where this is in the code

- `apps/server/src/main.ts`
- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/correct-item.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/mcp/tools.ts`
- `apps/server/src/mcp/gate.ts`
- `apps/server/src/model/client.ts`
- `apps/server/src/jobs/runner.ts`
- `apps/server/src/jobs/link.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/factory/places.ts`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/item-correct-model.ts`
- `apps/web/src/item-history-model.ts`
- `apps/web/src/capture.tsx`
- `apps/web/src/factory-picker.tsx`
- `apps/helper/README.md`
- `apps/helper/src/index.ts`
- `apps/gateway/src/gateway.ts`
- `packages/shared/src/manifest.ts`
- `packages/engines/src/acp/client.ts`
- `packages/isolation/src/settings.ts`
- `packages/checks/src/index.ts`
- `deploy/README.md`
- `docs/THIRD-PARTY.md`

## Not yet

- **The Workshop helper and its runners.** The helper is built and unit-tested against a stand-in for macOS and is not switched on yet; its privileged steps are under review. Its engine runner runs one job kind today, research from files the owner supplied, through one engine adapter, and is not switched on yet. Build helpers, a build spec check and a build report are unit-tested against a stand-in, but no real engine runs a build job; other engines and running build jobs are **Planned**. The workshop probe suite has run on one of the project's own Macs.
- **The sandbox.** The macOS sandbox settings are built and unit-tested against a stand-in, not switched on yet, and have run on one of the project's own Macs. Linux isolation is **Planned**.
- **The gateway and paid models.** The gateway is built and its code passed review on the 16th; it is not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway to the model's host. Paid and remote models are **Planned** and not switched on yet; Chat reaches only a local model today. Showing subscription use beside the money is **Planned**.
- **The Guard role.** **Planned**, not built and not switched on. Backups today are made by the Record's backup command and nightly backup template, not pulled by a Guard.
- **Built-in checks.** `packages/checks` exports only `part` and holds no checks. Checks that run outside the agent in a second sandbox are **Planned**.
- **Monthly spending ceiling.** The money functions and tests exist, and `startJob` can check a ceiling, but the running server starts jobs and schedules without one. It is **Planned** and not switched on.
- **Starting a job from a worker profile.** The server shows the profiles read-only in the account sheet; starting a job for a worker is **Planned**.
- **Keeping a job off the Record machine.** Separate machines and the firewall are the option for keeping them apart; AGNTI does not set up a private network between them. The boundary meant to leave a job with no route to the record is **Planned** and not in the code today.

*Checked against the code on the 28th of December 2026.*
