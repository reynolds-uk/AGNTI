---
title: Key concepts
description: "Record, notes and kinds, sources, packs, jobs, approvals, schedules, rules and workers: the words AGNTI uses, and what each means."
sidebar:
  order: 2
---

AGNTI is in development. These are the words the app and server use today, each in plain terms. What is not switched on yet is listed under [Not yet](#not-yet).

## Roles

AGNTI has three roles: the **Record** role keeps the record, serves the app and answers Chat when a model is set; the **Workshop** role is built to run jobs in a sandbox and holds the gateway; the **Guard** role is **Planned** to pull backups, check the other two roles and send alerts. A role is not a separate computer: one machine can hold every role, and separate machines are an option for people who want the record and the place jobs run kept apart.

For the borrowed parts behind each role and what AGNTI adds on top, see [How AGNTI fits together](/start/how-it-fits/).

## Record

The record is the one place that keeps what you know, decided and promised, each item with its source. Plain software saves and finds it, and the database never deletes an item: a newer item can supersede an old one in the record store (no screen does this yet; see [Not yet](#not-yet)), and an item taken back with Undo within five minutes is kept and marked as taken back.

## Notes and kinds

Record items are also called notes. Each note has a kind (`fact`, `decision`, `commitment`, shown as **Promise** in the app, or `note`) and an origin (`said`, `inferred` or `checked`).

## Sources

Every note has a source: where it came from, with a title and an optional locator. A source can be a conversation, a file, a web page, a pack, a job or a person (`conversation`, `file`, `web`, `pack`, `job`, `person`); sources are never deleted, and when a source's content is given only a 256-bit fingerprint hash is kept, never the content.

## Packs

A knowledge pack is a folder of plain files: a `pack.json` manifest and the Markdown files it lists. Loading a pack is a command in the Record role: it checks the manifest, makes one `pack` source for each file and saves each list item as an item with origin `said` and the file and line as its passage. Running it again skips unchanged files.

## Jobs

A job is one piece of work with a title, a lane (`research` or `build`), an ask and a budget in whole pence from 0 to 5000, kept in the record and never deleted. You can start a job from Work or `POST /api/jobs`; at most 20 jobs may wait at once.

## Approvals

An approval is a spend that needs your yes: a job with a budget above £0 waits in **Needs you** until you approve or decline one spend request for its whole budget, and an unanswered request expires after 24 hours and stops the job without spending. Approving releases the job back to the queue; declining stops it without spending. You answer with your signed-in session, or approve with Face ID or Touch ID when one is set up.

## Schedules

A schedule is a job that starts by itself on a rule: `daily HH:MM` or `weekdays HH:MM` in UK time, or `every Nh` for 1 to 24 real hours, such as `daily 06:30`, `weekdays 07:00` or `every 2h`. The server checks active schedules every minute and starts a job for each due one; a job with a budget above £0 still waits for your yes. A schedule can be paused, resumed or ended and is never deleted.

## Rules

Model rules pick a model for a job from the allowed models (listed in `AGNTI_JOB_MODELS`), written one sentence per line in the file whose path is in `AGNTI_MODEL_RULES`, such as `research jobs under £2 use local-model`. The first matching rule wins, and a rule can narrow the allowed list but never add to it. The account sheet shows the rules read from that file; the server reads the file once at start and passes its rules to job dispatch when the helper link is set. A line that is not a rule is reported with its line and reason, and the server keeps running with rules off.

## Workers

A worker profile is one `.json` file in the folder whose path is in `AGNTI_WORKERS`, describing a worker's role, lane, adapter, model, budget, time limit and what it may ask for. Only `.json` files directly in that folder are read; the account sheet shows the profiles read from that folder. A bad profile is reported and left out while the others still show.

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/packs/cli.ts`
- `apps/server/src/packs/import.ts`
- `apps/server/src/packs/list.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/scheduler.ts`
- `apps/server/src/jobs/profiles.ts`
- `apps/server/src/http/rules-routes.ts`
- `apps/server/src/http/profiles-routes.ts`
- `apps/server/src/http/schedule-routes.ts`
- `packages/shared/src/model-rules.ts`
- `packages/shared/src/worker-profile.ts`
- `packages/shared/src/schedule.ts`
- `packages/shared/src/approval.ts`

## Not yet

- **Running jobs in the Workshop role.** The helper link is wired in the Record server, but the helper, its engine runner, the sandbox and the gateway are built and tested against stand-ins and not switched on yet. The helper's privileged steps are under review, and the workshop probe suite is written and has not run. The engine runner covers one job kind, research from files the owner supplied, through one engine adapter; other engines and build jobs are **Planned**.
- **The gateway.** Built, and its code passed review on the 16th of December; not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway. Its per-job key holds the worst-case cost before forwarding and settles the real cost after; a charge above the hold closes the key but is charged in full.
- **Paid and remote models.** **Planned** and not switched on yet. Chat reaches only a model address on this machine; a local bridge you run at that address can forward to a hosted provider.
- **Showing subscription use beside the money.** **Planned**; a spending key cannot cap subscription plans.
- **The monthly spending ceiling.** **Planned** and not checked by the running server.
- **Loading a pack from the app or over the network.** **Planned**; reloading a pack folder automatically is **Planned**. The command on the Record machine is the only loader.
- **Starting a job from a worker profile or sending it to a named worker.** **Planned**; a job has no worker field yet.
- **Replacing or superseding an item from the screens.** **Planned**; only the record store supersedes an item.
- **Built-in checks.** **Planned**; `packages/checks` is empty so far.
- **The Guard role.** **Planned** and not switched on yet.

*Checked against the code on the 26th of December 2026.*
