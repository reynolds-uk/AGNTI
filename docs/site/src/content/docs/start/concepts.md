---
title: Key concepts
description: "Record, item, source, project, pack, job, worker, approval, schedule, brief, model and the factory: the words AGNTI uses, and what each means."
sidebar:
  order: 2
---

AGNTI is in development. These are the words the app uses, each in one or two sentences. What is not switched on yet is under [Not yet](#not-yet).

## Record and Workshop roles

The **Record** role keeps the record, serves the app and answers Chat when a model is set; the **Workshop** role, which the app calls the **job runner**, is built to run jobs in a sandbox and holds the gateway, but it is not switched on yet. A role is a job, not a separate computer: one machine can hold every role, and separate machines are an option.

## Record

The record is the one place that keeps what you know, decided and promised, each item with its source. Plain software saves and finds it, and it never deletes an item: an item taken back with Undo within five minutes, or superseded by a newer one, is kept and left out as current; **Correct** in the item reader replaces a current **Note**, **Decision** or **Fact** with corrected words or kind, and **Earlier versions** shows what it said before. Another AI app you run can read the record, read-only, through the Model Context Protocol at `POST /mcp`, when you switch it on with a key file; it is off by default, and confidential items are never offered.

## Item

An item is one thing kept in the record, with a kind, words, an origin (`said`, `inferred` or `checked`), an optional project and a source. Its kind is **Note**, **Decision**, **Fact** or **Promise** (a commitment, stored as `commitment`, that may carry a due day).

## Source

A source is where an item came from: a conversation, file, web page, pack, job or person, with a title and an optional locator. Sources are never deleted; when a source's content is given, only a 256-bit fingerprint hash is kept, never the content.

## Project

A project groups items under a name and either **Work** or **Personal**; its name is 1 to 80 characters after trimming and must be unique. The Projects screen shows each project's counts, a project's page shows its due promises, recent items and jobs, search can be narrowed to one project, and **Add a note** saves under the **Project** chosen or **No project**. A project's page has **Ask** to open Chat inside that project; the answer and its sources come from that project alone, and what you keep from Chat goes into that project. A job has a project field in the record, but no screen or command sets it yet.

## Pack

A knowledge pack is a folder of plain files: a `pack.json` manifest and the Markdown files it lists. Loading one is a command on the Record machine; it makes one `pack` source per file and saves each list item as an item with origin `said` and the file and line as its passage, and running it again skips unchanged files.

## Job

A job is one piece of work with a title, a lane (`research` or `build`), an ask and a budget in whole pence from 0 to 5000; the record keeps every job and never deletes it. You can start one from **Work** or `POST /api/jobs`, at most 20 jobs may wait at once, and a budget above £0 waits for an approval.

## Worker

A worker is a place a job can run, described by one `.json` profile in the folder named by `AGNTI_WORKERS`: its role, lane, adapter, model, budget, time limit and what it may ask for. Only `.json` files directly in that folder are read; a bad profile is reported and left out, and sending a job to a named worker is not available yet.

## Approval

An approval is a spend that needs your yes: a job with a budget above £0 waits in **Needs you** until you answer one spend request for its whole budget. **Approve** releases the job back to the queue, **Refuse** stops it without spending, and an unanswered request expires after 24 hours and stops the job as **Not approved in time**; you answer with your signed-in session, or with Face ID or Touch ID when one is set up.

## Schedule

A schedule is a job that starts by itself on a rule: `daily HH:MM` or `weekdays HH:MM` on the clock of the computer that AGNTI runs on, or `every Nh` for 1 to 24 real hours, such as `daily 06:30` or `every 2h`. The server checks active schedules every minute, a budget above £0 still waits for your yes, and a schedule can be paused, resumed or ended but never deleted.

## Brief

The brief is the morning summary Today builds from the record when it loads, not by a model: waiting approvals, jobs finished in the last day, jobs run by a schedule in the last day, and promises due today or overdue. Each section shows up to five lines, confidential items never appear, and a brief more than 12 hours old adds `, over 12 hours ago` after its writing time: `Written 26th December, 08:00, over 12 hours ago`. Between seven in the morning and noon on the Record machine's own clock, once a day, a fixed phone notice `Your morning brief is ready` is sent when the brief has something in it; it waits out quiet hours, a restart never sends it twice, it holds nothing from the record, and a tap opens AGNTI, where Today shows the brief.

## Model

A model is the program Chat sends a question and items from the record to; it must run at a local address on the same machine, with the model name in `AGNTI_MODEL` and the address in `AGNTI_MODEL_URL`. Model rules in the file named by `AGNTI_MODEL_RULES`, one sentence per line, pick a model for a job: the first matching rule wins, and a rule can only narrow the allowed models in `AGNTI_JOB_MODELS`, never add one.

## The factory

The factory is the loop described by the JSON status file named by `AGNTI_FACTORY_FILE` on the Record machine; the account sheet shows it under **Factory**, and `AGNTI_FACTORIES` names a folder of further factories. The **Factory** sheet shows what is **Running**, what is **Waiting to be applied** and what **Needs you**, and when `AGNTI_FACTORY_INBOX` is set you can add a task with **New task**; with two or more factories, a picker under the sheet's title chooses one from a list labelled **Factories** and remembers the choice on this device, and `GET /api/factories` lists them.

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/correct-item.ts`
- `apps/server/src/record/project-page.ts`
- `apps/server/src/packs/cli.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/profiles.ts`
- `apps/server/src/brief/from-record.ts`
- `apps/server/src/brief/brief-notice.ts`
- `apps/server/src/factory/status.ts`
- `apps/server/src/factory/places.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/mcp/tools.ts`
- `apps/server/src/mcp/gate.ts`
- `apps/web/src/system-model.ts`
- `apps/web/src/item-correct-model.ts`
- `apps/web/src/item-history-model.ts`
- `apps/web/src/factory-picker.tsx`
- `packages/shared/src/model-rules.ts`
- `packages/shared/src/worker-profile.ts`
- `packages/shared/src/schedule.ts`
- `packages/shared/src/approval.ts`

## Not yet

- **Running jobs in the Workshop role.** The helper link is wired in the Record server, but the helper, its engine runner, the sandbox and the gateway are built and tested against stand-ins and not switched on. The helper's privileged steps are under review, and the workshop probe suite has run on one of the project's own Macs. The engine runner covers one job kind, research from files the owner supplied, through one engine adapter; other engines and build jobs are **Planned**.
- **The gateway.** Built, and its code passed review, but not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway. Its per-job key holds the worst-case cost before forwarding and settles the real cost after; a charge above the hold closes the key but is charged in full.
- **Paid and remote models for jobs.** **Planned** and not switched on yet. In Chat you can connect a company's AI yourself; see [Your AIs](/run/your-ais/).
- **Showing subscription use beside the money.** **Planned**; a spending key cannot cap subscription plans. The [monthly limit](/run/your-ais/#your-monthly-limit) covers what is paid by use and leaves plans out.
- **The morning brief's headline written by a model.** Today serves the brief built from the record; `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `apps/server/src/notify/brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.
- **Loading a pack from the app or over the network.** **Planned**; reloading a pack folder automatically is **Planned**. The command on the Record machine is the only loader.
- **Starting a job from a worker profile or sending it to a named worker.** **Planned**; a job has no worker field yet. Editing model rules or worker profiles from the app is not available; change the file or folder on the Record machine.
- **Built-in checks.** **Planned**; `packages/checks` holds no checks yet.
- **The Guard role.** **Planned** and not switched on yet; it will pull backups, check the other two roles and send alerts.
- **Backups, restore and export are commands on the Record machine only.** No screen runs them, and AGNTI does not install a service for you.

*Checked against the code on the 28th of December 2026.*
