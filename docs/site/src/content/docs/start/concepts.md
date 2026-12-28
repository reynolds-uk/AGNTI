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

The record is the one place that keeps what you know, decided and promised, each item with its source. Plain software saves and finds it, and the database never deletes an item: a newer item supersedes an old one, and an item taken back with Undo is kept and marked.

## Notes and kinds

Record items are also called notes. Each note has a kind (`fact`, `decision`, `commitment`, shown as **Promise** in Chat, or `note`) and an origin (`said`, `inferred` or `checked`).

## Sources

Every note has a source: where it came from, with a title and an optional locator. A source can be a conversation, file, web page, pack, job or person; sources are never deleted, and one that carries content keeps only a fingerprint hash of it.

## Packs

A knowledge pack is a folder of plain files: a `pack.json` manifest and the Markdown files it lists. Loading a pack is a command in the Record role that copies its list items into the record with a pack source.

## Jobs

A job is one piece of work with a title, a lane (`research` or `build`), an ask and a budget in whole pence, kept in the record and never deleted. You can start a job from Work or `POST /api/jobs`.

## Approvals

An approval is a spend that needs your yes: a job with a budget above £0 waits in **Needs you** until you approve or decline one spend request for its whole budget, and an unanswered request expires after 24 hours and stops the job without spending. You answer with your signed-in session or with Face ID on a set-up phone.

## Schedules

A schedule is a job that starts by itself on a rule such as `daily 06:30`, `weekdays 07:00` or `every 2h`. The server checks active schedules every minute and starts a job for each due one, with a priced job still waiting for your yes; a schedule can be paused or ended and is never deleted.

## Rules

Model rules pick a model for a job from the allowed list, written one sentence per line in the file whose path is in `AGNTI_MODEL_RULES`, such as `research jobs under £2 use local-model`. The account sheet shows the rules read from that file, and the server passes them to job dispatch when the helper link is set.

## Workers

A worker profile is one JSON file in the folder whose path is in `AGNTI_WORKERS`, describing a worker's role, lane, adapter, model, budget, time limit and what it may ask for. The account sheet shows the profiles read from that folder.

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

- Running jobs in the Workshop role through the helper: the helper link is wired in the Record server, but the helper, its engine runner and the sandbox are built and tested, not switched on yet. The engine runner runs one job kind, research from files the owner supplied, through one engine adapter. Other engines and build jobs are **Planned**.
- The gateway: built, not switched on yet.
- Loading a pack from the app or over the network: **Planned**.
- The monthly spending ceiling: **Planned**.
- Starting a job from a worker profile: **Planned**.
- Built-in checks: **Planned**.
- The Guard role: **Planned**.

*Checked against the code on the 24th of December 2026.*
