---
title: Jobs
description: A job's states, approvals and the runner
sidebar:
  order: 2
---

A job is one row in the record, kept for good. It records what was asked, how much it may spend and what happened. This page explains the job store, starting a job with a budget, approvals, one tick of the runner, the manifest built for each lane, and the monthly money ceiling. Code that exists today is described as it is; anything not switched on is marked **Planned**.

## States and allowed moves

A job starts at `queued` when it is created. The seven states are `queued`, `running`, `needs-you`, `stopping`, `passed`, `failed` and `stopped`. The last three are finished states: once a job has finished, it cannot restart or finish again.

| State | May move to | By |
|---|---|---|
| `queued` | `running` | `start` |
| `queued` | `needs-you` | `waitFor` |
| `queued` | `stopping` | `stopping` |
| `queued` | `passed`, `failed`, `stopped` | `finish` |
| `running` | `needs-you` | `waitFor` |
| `running` | `stopping` | `stopping` |
| `running` | `passed`, `failed`, `stopped` | `finish` |
| `needs-you` | `queued` | `release` |
| `needs-you` | `stopping` | `stopping` |
| `needs-you` | `passed`, `failed`, `stopped` | `finish` |
| `stopping` | `passed`, `failed`, `stopped` | `finish` |
| `passed`, `failed`, `stopped` | Nothing; the job has ended | — |

Any move not listed is refused with an error. `waitFor` also records why the job needs you in `lastStep`, cut to 200 characters. `step` records a progress line. `spend` adds whole, non-negative pence to `spentPence`. `finish` stores the verdict and the end time.

The lists in the record group the states like this:

| Filter | States included |
|---|---|
| `running` | `queued`, `running`, `stopping` |
| `needs-you` | `needs-you` |
| `finished` | `passed`, `failed`, `stopped` |

## Starting a job with a budget

`startJob` makes the job row first. It takes a title, a lane (`research` or `build`), an ask and a whole number of pence from 0 to 5000. The new job starts at `queued` with the given budget.

- **Budget of 0.** No approval is made. The job stays `queued` and `startJob` returns `approvalId: null`.
- **Budget above 0.** An approval is made with id `<jobId>-spend`, kind `spend`, the full budget as its amount, and a reason of the form `Spend up to £<amount> on: <title>`. It expires 24 hours after the start time. The job then moves to `needs-you` with the line `Waiting for your yes to spend`, and its approval id is returned.

## Approvals

An approval is for one spend. It has four states: `waiting`, `approved`, `declined` and `expired`.

An approval is created at `waiting`. Answering it records `approve` or `decline` and how it was answered (`passkey` or `session`). The move follows the shared `decide` rules:

- If it is no longer `waiting`, its state is left as it is.
- If the answer arrives at or after `expiresAt`, it becomes `expired`.
- Otherwise `approve` makes it `approved` and `decline` makes it `declined`.

An answered approval never changes. `answer` refuses an approval that is not `waiting` with "this was already answered", and `decide` returns the current state unchanged for any state other than `waiting`. The list of waiting approvals leaves out anything whose expiry has passed; it does not rewrite the row.

## One tick of the runner

The runner has a `tick` that can be called at any time. It takes the job store side, a dispatch to the Workshop, a function that builds each job's manifest and prompt, and a limit on how many jobs may run at once (1 by default). One tick does this, in order:

1. **Look at every job in the running list** (`queued`, `running` and `stopping`).
   - If the job is `stopping`, ask the Workshop to stop it. On success, finish it as `stopped` with no verdict. On failure, finish it as `failed` with `the workshop could not be reached: <message>`.
   - Otherwise ask for its status. If the Workshop cannot be reached, finish it as `failed` with that reason and move on.
   - If the status carries a `lastStep`, save it on the job.
   - If it is still `running`, count it as active and move on.
   - Ask for its result. If the Workshop cannot be reached, finish it as `failed`.
   - If there is a result, add its spend to the job and finish it with the result's verdict and its reasons joined by `; `. If there is no result, finish it with the reported state and no verdict.
2. **Start queued jobs while there is room.** While the active count is below the limit and a queued job exists, take the next queued job, build its manifest and prompt, mark it `running`, and send it to the Workshop. If the start call fails, finish it as `failed` with the workshop-unreachable reason; if it succeeds, count it as active.

Each action returns a short line saying what happened to which job.

## What goes in a manifest for each lane

`manifestFor` builds a manifest from the job and from the chosen adapter, adapter version, allowed models, time limit and current time. It checks the result with the shared manifest checker and throws if the manifest is invalid. Everything not declared in it is denied.

Both lanes share the same frame: manifest version 1, the job id, engine adapter and version, model route with the allowed models, read authority over `workspace` and `context`, write authority over `workspace` and `output`, no tools, the budget in GBP with the job's budget in minor units, and a deadline of the current time plus the time limit plus 10 minutes.

The lanes differ in two places:

| Field | `research` | `build` |
|---|---|---|
| Environment network | `gateway-and-search` | `gateway` |
| `mayAskFor` | `more-time`, `a-decision` | `more-time`, `more-budget`, `a-decision` |

## The monthly ceiling

The money functions work in whole pence and refuse negative or non-whole amounts with a `TypeError`.

- `monthKey(date)` gives the UTC month as `YYYY-MM` and refuses an invalid date.
- `available(ceiling, reserved, spent)` returns `max(0, ceiling - reserved - spent)`.
- `canReserve(ceiling, reserved, spent, ask)` says `{ ok: true }` when the ask fits in what is left, or `{ ok: false, short }` with how many pence the ask is short. What is left is never below 0.
- `settle(reserved, held, actual)` releases the held amount from reserved, adds the actual spend, and reports whether the actual was more than was held. The returned reserved and spend figures never go below 0.

## Worker profiles

A worker profile is one JSON file per worker. Each profile has these fields:

- `profileVersion`: must be `1`.
- `id`: 3 to 40 lower-case letters, digits and dashes. It must be unique in the folder.
- `role`: 1 to 40 characters on one line.
- `lane`: `research` or `build`.
- `adapter`: 1 to 40 lower-case letters, digits and dashes.
- `model`: a model name, or `null` to use the model chosen by rule.
- `budgetPence`: a whole number from 0 to 5000.
- `timeLimitSeconds`: a whole number from 60 to 7200.
- `mayAskFor`: a list of distinct requests from `more-time`, `more-budget` and `a-decision`.

`loadProfiles` reads only `*.json` files directly in a folder, never sub-folders. Symbolic links and anything that is not a regular file are skipped with an error, as is any file over 64 KB. A file that is not valid JSON or fails the profile checks is skipped with an error line of the form `<file name>: <reason>`. If two profiles share an `id`, the second is left out with an error. Profiles are returned sorted by `id`. A missing folder returns no profiles and the error `the profiles folder cannot be read`.

The loader is code with tests. **The running server does not load profiles yet; loading them into the server is Planned.**

## What is wired and what is planned

- **Job store, approvals, start, manifest building, runner tick and money functions.** These are in the code with tests. The job store and approvals keep their rows in the record database.
- **The helper link.** The runner and the dispatch client are code with tests. **The running server does not call them yet,** so no job leaves the record. **Planned.**
- **Real engines behind the helper (Planned).** The engines package exports no adapter yet, so a job run through the runner would have no real engine to run. Real engines come after Review.
- **Built-in checks (Planned).** The checks package is empty.

## Where this is in the code

- `apps/server/src/jobs/jobs.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/runner.ts`
- `apps/server/src/jobs/manifest-for.ts`
- `apps/server/src/jobs/money.ts`
- `apps/server/src/jobs/dispatch.ts`
- `apps/server/src/jobs/profiles.ts`
- `packages/shared/src/approval.ts`
- `packages/shared/src/manifest.ts`
- `packages/shared/src/worker-profile.ts`
