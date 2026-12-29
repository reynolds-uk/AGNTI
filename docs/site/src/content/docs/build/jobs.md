---
title: Jobs
description: A job's states, approvals and the runner
sidebar:
  order: 2
---

A job is one row in the record, kept for good. It records what was asked, how much it may spend and what happened. This page explains the job store, starting a job with a budget, approvals, one tick of the runner, the manifest built for each lane, schedules, worker profiles and the monthly money ceiling. Code that exists today is described as it is; anything not built or not switched on yet is marked **Planned** or said in words.

## What runs today

The Record server can create jobs in both lanes, `research` and `build`, take a spend approval, run schedules and keep job steps. It sends a job to a worker only when the helper link is set up (`AGNTI_HELPER_URL` and its settings and token file are good): with the link off, queued jobs stay in the record. Tests use a stand-in worker: the helper's dry runner returns steps and a verdict and runs nothing. No real engine job runs today. The one engine runner in the code is built for one job kind only, research, through one engine adapter, and it is not switched on yet. It reads files the owner supplied, or pages the helper finds on the web. A research job that is given items from the record is that kind: the server sends the items as its files and keeps its checked answer (see [A job that is given items](#a-job-that-is-given-items)); the New job sheet makes this kind of job, and the kind that [reads the web](#a-job-that-reads-the-web). A `build` job can be created, approved and queued, but no worker runs it; running build jobs is **Planned**.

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

Any move not listed is refused with an error. `waitFor` also records why the job needs you in `lastStep`, cut to 200 characters. `spend` adds whole, non-negative pence to `spentPence`. `finish` stores the verdict and the end time.

`step` sets `lastStep` to a progress line and also adds that line to the job's steps in the record. A step line that is empty or only spaces is refused. A line longer than 300 characters is cut to 299 characters and `…` in the step list. Steps are kept forever, oldest first, and are never changed or deleted. `forJob` returns up to a limit (200 by default) of the most recent steps, oldest first; a limit of 0 or less returns nothing.

The lists in the record group the states like this:

| Filter | States included |
|---|---|
| `running` | `queued`, `running`, `stopping` |
| `needs-you` | `needs-you` |
| `finished` | `passed`, `failed`, `stopped` |

## Starting a job with a budget

`checkStart` checks a start request before it is used: it allows only `title`, `lane`, `ask`, `budgetPence`, `items`, `itemsPublic` and `web`. A title is 1 to 120 characters on one line, an ask is 1 to 4000 characters, a lane is `research` or `build`, and a budget is a whole number of pence from 0 to 5000. The two `items` fields are for a job that is given items from the record and have rules of their own, below.

`startJob` checks the waiting limit and any monthly ceiling, then makes the job row. It expects a request already checked by `checkStart`: a title, a lane (`research` or `build`), an ask and a whole number of pence from 0 to 5000, and optionally a model. The new job starts at `queued` with the given budget.

`startJob` also refuses when 20 jobs are already waiting: the count is queued jobs plus jobs in `needs-you`, and the error says `20 jobs are already waiting. Let some finish or stop them first.` The server's `POST /api/jobs` route answers that refusal with `400` and the same message. When a monthly ceiling is given, it also needs the database and checks the new budget against the ceiling. It counts the budgets of jobs created in the current UTC month as reserved, except `stopped` jobs whose verdict is `Not approved` or `Not approved in time`; if the budget does not fit, it throws a message giving the ceiling and what is left.

- **Budget of 0.** No approval is made. The job stays `queued` and `startJob` returns `approvalId: null`.
- **Budget above 0.** An approval is made with id `<jobId>-spend`, kind `spend`, the full budget as its amount, and a reason of the form `Spend up to £<amount> on: <title>` with the amount in pounds to two decimal places. It expires 24 hours after the start time. The job then moves to `needs-you` with the line `Waiting for your yes to spend`, and its approval id is returned.

## A job that is given items

A research job can be given 1 to 10 items from the record to read. Their words are the only thing from the record that leaves the Record machine for the job, so they are checked before the job exists and again at the moment it is sent.

**The request.** `items` is a list of 1 to 10 different item numbers. With it:

| Rule | Refused with |
|---|---|
| The lane is `research` | `items can only be given to a research job` |
| `itemsPublic` is `true`: the owner says the items are public | `say that these items are public before they are sent: a job may be given public items only` |
| The budget is 0 | `a job that reads your items spends nothing: set the most it may spend to £0` |
| The ask is one line of 1 to 500 characters | `for a job that reads your items, the question must be one line of 1 to 500 characters` |
| 1 to 10 whole item numbers | `choose 1 to 10 items by their numbers` |
| No number twice | `an item is listed twice` |

`itemsPublic` without `items` is refused with `itemsPublic is only for a job that is given items`.

**The record's own check.** The record marks an item confidential or not; it has no mark for public. So the owner says the items are public, and `givenFiles` refuses what the record itself can see, naming the item by its number and never by its words:

| The item | Refused with |
|---|---|
| Is not in the record | `item <n> is not in the record` |
| Is confidential | `item <n> is confidential: a confidential item never leaves this machine` |
| Was taken back | `item <n> was taken back: it cannot be sent` |
| Was replaced by a newer version | `item <n> has been replaced by a newer version: choose the current one` |
| Is longer than 20,000 characters as the Workshop counts them | `item <n> is too long to send: the most is 20,000 characters` |
| Holds a control character other than tab, newline and return | `item <n> holds characters that cannot be sent` |

Together the items may hold 40,000 characters; more is refused with both figures. Last, the Workshop's own file check runs on the Record machine with the same code. `POST /api/jobs` answers any of these with `400`, the reason, and makes no job.

**What is kept when the job is made.** The item numbers are saved on the job in `given_items`, which the database refuses to change afterwards. A first step is kept, with numbers only: `Given 2 items you said are public: 12, 15`. A budget of 0 needs no approval, so the job is `queued`.

**What is sent.** At the tick that sends the job, `dispatchFor` reads the items from the record again and runs the same check. If one may no longer leave, the job finishes as `failed` with `not sent: <reason>` and the Workshop is never called. Otherwise each item goes as one file named `item-<n>.md` holding the item's words and nothing else, the prompt is the ask alone, and the manifest is the one for a job given items (below). A step is kept: `Sent to the workshop: 2 items, no web, no tools, may spend £0.00`.

**What is kept when it finishes.** When the Workshop's state and its verdict both say `passed`, the answer's text is saved as one item: kind `note`, origin `inferred`, not confidential, in the job's project if it has one, with a new source of kind `job`, title `Job: <the job's title>`, locator `job:<job id>` and the hash of the text. A step says `Kept the checked answer in the record as item <n>`, and then the job is `passed`. The origin is `inferred` because a model wrote the words: the check proved each quote is in the item it names, not that each claim is right. An answer that is empty, or longer than 20,000 characters, is not kept and the job finishes as `failed` with `the check passed but the answer was not kept in the record: <reason>`. A job that failed or was stopped keeps no answer in the record, whatever text came back with it. What a failed job wrote is kept on the job itself, in `unpassed`, when it can be read as an answer; no search, Chat or export reads it. A job that was given neither items nor the web keeps no answer either.

**What the job's detail adds.** For a job that was given items, `GET /api/jobs/:id` also sends `given` (each item's number, its file name, its kind, its first line cut to 120 characters, and `current`: false once it has been taken back or replaced; a confidential or missing item shows no words) and `answerItemId`. Once the answer is kept, `job.result` holds its words; an answer the owner took back is not sent. A failed job sends `unpassed`, what it wrote or null, and never `result`; it is null too once an item the job was given is confidential or taken back.

## A job that reads the web

A research job can read the web in place of items: `web: true` in the request. The lane is `research`, the budget is 0, the ask is one line of 1 to 500 characters, and `items` is refused beside it, so nothing from the record is ever next to a page a stranger wrote. The choice is saved on the job in `reads_web`, which the database refuses to change; a job made before the choice existed says 0 and is never sent to a search. The first step says `You chose the web for this job to read`.

**What is sent.** The ask alone, `web: true`, and the same manifest as a job given items: the gateway door only, no tools, no authority, a budget of 0. The step says `Sent your question to search the web. Nothing from your record goes with it, and it may spend nothing`.

**What the helper does.** The engine never reaches the web. The work is in three parts, and only the first and last involve a model:

1. The engine is told the date and asked for up to four search phrases, one for each part of the question. It has read nothing but the question.
2. The helper, outside the sandbox, asks the private search on its own machine (`doors.searchPort`) for each phrase and reads up to nine pages, four at a time, at most one from each site. The six that hold the most of the question's words go on, and an amount counts when the question asks for one. It opens `https` addresses of named hosts only, checks that every address a host has is on the public internet, connects to the address it checked, checks each redirect the same way, and reads at most 1 MB and 10 seconds of any page. All the searching and reading together takes at most two minutes; what has been read by then is what the job gets. It runs nothing on a page. A page becomes plain words, with a table's row kept on one line an empty cell shown as `-` and a short cell that covers several columns or rows said again in each, and the parts that say the most about the question are kept, up to 4,000 characters. A word that is rare on the page counts for more than one that is all over it, and when the question asks for amounts, so does a part that gives some. `[...]` stands where a part was left out, so a quote cannot run over the gap.
3. Those words are frozen as files named `page-1` to `page-6`, and the job goes on as research from files. The engine is told each page's site and title, so that it can say who says what, and not the page's address. It is asked for its claims and quotes first and for the answer last, written from them. Each quote in its answer must be in the frozen file it names. So must each figure in a claim: a price, a share, a year or any number over twelve that is in none of the files the claim names fails the check, and so does one in the answer that is in no file at all. The same number written another way passes (9k and 9,000, 99p and £0.99, 9:30 and 9.30, twenty and 20, two weeks and 14 days, a telephone number spaced another way), and one called about, nearly or over may be up to 5% out, on the right side of over and under. A year may not. Pounds are not dollars, whether a sign, a word or a code such as USD says so, and a million is not a billion. A figure from the question itself or today's date is allowed. Small whole numbers, sums done in words and which column of a table a price came from are not checked. A number in the words, as `[2]`, must have a source behind it. When the check finds something wrong, the engine is told what and may send its answer again, once, in the same session and under the same budget; the second answer is checked as strictly. If it is wrong too, plain software takes out each quote that is not on its page and each claim that rested on one or does not hold by itself, and checks what is left as it would any other answer. That passes with a verdict that says how many points were left out, and a line in the answer that says the same. The engine's own summary is kept whole, when every claim and the summary held, or left out whole. When fewer than half of the claims hold, the job fails. A file the answer lists, that no claim rests on and its words do not point at, is left out of the sources and does not fail the job. The sources are numbered again in the order the reader meets them. When the second try brings no answer of the right shape, the first stands, with what was found wrong. Both rules are the same for a job given items.

A page may hold words meant to give the engine orders. The engine that reads them has no tools, no web and no way to send anything anywhere, and its answer is only ever text for the owner to read. What a page can still do is be wrong, or mislead: a quote that is on the page passes the check whether or not the page is right.

The pages as they were read are kept in the job's evidence folder on the Workshop. The answer lists each source as its title, its address and its quote. The answer is kept in the record by the same rules as for a job given items, and the job's detail sends `web: true` and `answerItemId`.

Web search is off at a Workshop until its engine settings say `"web": true`. With it off, the helper turns the job down with `searching the web is not switched on at this workshop`.

## Approvals

An approval is for one spend. It has four states: `waiting`, `approved`, `declined` and `expired`.

An approval is created at `waiting`. `answer` records the decision (`approved`, `declined`, or `expired` when the answer arrives at or after `expiresAt`) and how it was answered (`passkey` or `session`). The move follows the shared `decide` rules:

- If it is no longer `waiting`, its state is left as it is.
- If the answer arrives at or after `expiresAt`, it becomes `expired`.
- Otherwise `approve` makes it `approved` and `decline` makes it `declined`.

An answered approval never changes. `answer` refuses an approval that is not `waiting` with "this was already answered", and `decide` returns the current state unchanged for any state other than `waiting`. The `waiting` list leaves out anything whose expiry has passed; it does not rewrite the row.

The Work screen and a job's detail sheet answer a waiting approval in place with **Approve** and **Refuse**. In the running server, approving a job that is `needs-you` releases it to `queued`, and declining it finishes it as `stopped` with the verdict `Not approved`. An answer sent after expiry marks it `expired` and finishes the job as `stopped` with the verdict `Not approved`. `expireDue` runs once at start and then every minute: it marks a waiting approval past its expiry `expired` and finishes a job still in `needs-you` as `stopped` with the verdict `Not approved in time`.

## One tick of the runner

The runner has a `tick` that can be called at any time. It takes the job store side, a dispatch to the Workshop, a function that builds each job's manifest and prompt, and a limit on how many jobs may run at once (1 by default). The job store side reports the jobs it is working on in `running()` (`running` and `stopping` only) and the queued jobs in `listQueued()` (oldest first). One tick does this, in order:

1. **Look at every job reported as `running` or `stopping`.**
   - If the job is `stopping`, ask the Workshop to stop it. On success, finish it as `stopped` with no verdict. If no answer comes, ask again at the next tick, as for a status below. On failure, finish it as `failed` with `the stop was not verified: <message>`. A stop is given up to 60 seconds to answer, because the helper answers only once its verified stop has run.
   - Otherwise ask for its status. If no answer comes at all, the job keeps running, its step says so, and it is asked after again; after 90 seconds of silence it is finished as `failed` with that reason. A result and a stop each have 90 seconds of their own. An answer that is a no fails it at once.
   - If the status carries a `lastStep` with words in it, save it on the job. The helper reports an empty line until a job's first step; that is no step. In the running server a line the same as the job's last step is kept once, not again at every tick.
   - If it is still `running`, count it as active and move on.
   - Ask for its result. Silence is treated in the same way.
   - If there is a result, add its spend to the job. The job is `passed` only when the Workshop's state and the result's verdict both say `passed`; anything else is `failed`, with the reasons joined by `; `, or with `the workshop's state and its verdict did not agree` when only one of the two said passed. A passed job that was given items has its answer kept first (see [A job that is given items](#a-job-that-is-given-items)). If there is no result, finish it with the reported state and no verdict, except that `passed` with no result is `failed` with `the workshop said passed but sent no result`. A spend that is not a whole number of 0 or more is `failed` with `the workshop sent a spend that cannot be read`.
2. **Start queued jobs while there is room.** While the active count is below the limit and a queued job exists, take the next queued job and build its manifest, prompt and, for a job given items, its files. If building them says the job must not be sent (`NotSent`), finish it as `failed` with `not sent: <reason>` and call the Workshop for nothing. Otherwise mark it `running` and send it to the Workshop. If the start call fails, finish it as `failed`: with `the workshop refused the job: <message>` when the helper's door answered and said no (its `400` or `409`), and with the workshop-unreachable reason otherwise. If it succeeds, count it as active.

The tick returns a list of short lines saying what happened to which job.

## What goes in a manifest for each lane

`manifestFor` builds a manifest from the job and from the chosen adapter, adapter version, allowed models, time limit and current time. It checks the result with the shared manifest checker and throws if the manifest is invalid. Everything not declared in it is denied.

Both lanes share the same frame: manifest version 1, the job id, engine adapter and version, model route with the allowed models, the environment time limit, read authority over `workspace` and `context`, write authority over `workspace` and `output`, no tools, the budget in GBP with the job's budget in minor units, and a deadline of the current time plus the time limit plus 10 minutes.

The lanes differ in two places, and a research job that was given items differs again:

| Field | `research` | `build` | `research`, given items |
|---|---|---|---|
| Environment network | `gateway-and-search` | `gateway` | `gateway` |
| Read and write authority | as the frame | as the frame | none |
| Tools | none | none | none |
| `mayAskFor` | `more-time`, `a-decision` | `more-time`, `more-budget`, `a-decision` | nothing |
| Budget | the job's | the job's | always 0 |

The manifest for a job given items is the one `first-job.ts` sends, apart from the deadline. `manifestFor` refuses to build it for a `build` job or with a budget above 0. A `research` job that was given nothing keeps the `gateway-and-search` manifest; the engine runner in the code refuses that network, and web research is **Planned**.

`makeDispatchInput` joins the manifest to the runner: it picks the adapter for the job's lane, narrows the allowed models to the one a matching model rule names when that model is in the allowed list, and builds the prompt: a research prompt from the ask (or the title when there is no ask), or a build prompt from the title and the ask (or the title when there is no ask). Given files, it builds the manifest for a job given items and sends the first line of the ask as the prompt, because the Workshop's runner writes its own prompt around the files. `dispatchFor` is what the running server calls: it reads the job and what it was given, checks the items, and calls `makeDispatchInput`.

## The monthly ceiling

The money functions work in whole pence and refuse negative or non-whole amounts with a `TypeError`.

- `monthKey(date)` gives the UTC month as `YYYY-MM` and refuses an invalid date.
- `available(ceiling, reserved, spent)` returns `max(0, ceiling - reserved - spent)`.
- `canReserve(ceiling, reserved, spent, ask)` says `{ ok: true }` when the ask fits in what is left, or `{ ok: false, short }` with how many pence the ask is short. What is left is never below 0.
- `settle(reserved, held, actual)` returns the reserved amount left after releasing the held amount, the amount to add as spend, and whether the actual was more than the held amount. The returned figures never go below 0.

`GET /api/spend`, behind sign-in, answers `{ monthPence, jobs, from, top, ceilingPence }` for the calendar month, in UTC, of the server's clock. `monthPence` is the sum of `spent_pence` for jobs started in that month, `jobs` is how many of them spent anything, `from` is the month's first day as an ISO date, `top` is the three jobs that spent most (each with `id`, `title` and `spentPence`, most first), `ceilingPence` is the monthly limit, and `ais` is what each AI that is paid by use has cost (`name` and `pence`), which `monthPence` includes. `PUT /api/spend` with `{ limitPence }` sets the limit, from 0 to 100000.

## Scheduled jobs

`runDue` takes the schedule store, the job store and the approvals store, plus the current time and an optional monthly ceiling. For each unpaused, ended-null schedule whose time has come, it starts a job with the schedule's title, lane, ask and budget by calling `startJob`, passing the ceiling and the schedule database when a ceiling is given. It records that the schedule ran, with the new job id or `null` when the start failed, and collects a line of the form `<schedule title>: <message>` for each error. It returns the started job ids and the errors.

In the running server, `runDue` runs on a timer (every 60 seconds by default) and logs each error with the prefix `schedule: `; it is called with what the monthly limit leaves after what the AIs have cost.

## Worker profiles

A worker profile is one JSON file per worker. Each profile has these fields:

- `profileVersion`: must be `1`.
- `id`: 3 to 40 lower-case letters, digits and dashes. It must be unique in the folder.
- `role`: 1 to 40 characters on one line.
- `lane`: `research` or `build`.
- `adapter`: 1 to 40 lower-case letters, digits and dashes.
- `model`: 1 to 80 letters, digits or `. _ : / -`, or `null` to use the model chosen by rule.
- `budgetPence`: a whole number from 0 to 5000.
- `timeLimitSeconds`: a whole number from 60 to 7200.
- `mayAskFor`: a list of distinct requests from `more-time`, `more-budget` and `a-decision`.

`loadProfiles` reads only `*.json` files directly in a folder, never sub-folders. Symbolic links and anything that is not a regular file are skipped with an error, as is any file over 64 KB. A file that is not valid JSON or fails the profile checks is skipped with an error line of the form `<file name>: <reason>`. If two profiles share an `id`, the second is left out with an error. Profiles are returned sorted by `id`. A missing folder returns no profiles and the error `the profiles folder cannot be read`.

The running server reads this folder on each `GET /api/workers` call when `AGNTI_WORKERS` is set. It returns `{ set: false, profiles: [], errors: [] }` when no folder is set, or `{ set: true, profiles, errors }` after loading; it never returns the folder path. The Account sheet shows the profiles read-only.

`applyProfile` checks that the request's lane matches the profile's lane and that its budget is not more than the profile's `budgetPence`; it returns the profile's model and `timeLimitSeconds`. `startForWorker` calls it, sets the job's model to the profile's model (or none when it is `null`), starts the job with `startJob`, and returns `{ ok: true, job, approvalId, timeLimitSeconds }`; when a ceiling is given it passes the ceiling and the job store's database. If applying the profile or starting the job fails, it returns `{ ok: false, error }`. The profile's `adapter` and `mayAskFor` fields are not passed on here.

`applyProfile` and `startForWorker` are code with tests. The running server does not call them yet; starting a job for a worker is **Planned** and not switched on yet.

## What is wired and what is planned

- **Job store, approvals, expiry, schedules, starts, worker profile list, manifest building, runner adapter and runner tick.** These are in the code with tests. In the running server, SQLite keeps jobs, approvals, schedules and steps; worker profiles are read from their folder on each `GET /api/workers` call. The server expires due approvals and runs due schedules on timers, serves the job, approval, schedule, rules and worker routes behind sign-in, and uses the runner tick and dispatch when the helper link is set. The money functions in `money.ts` have tests, and `startJob` and `runDue` check a ceiling when one is passed, but the running server passes none.
- **The helper link (wired in the Record server).** When `AGNTI_HELPER_URL` is set and its settings and token file are good, the server reads the token once at start and ticks the runner on a timer (`AGNTI_HELPER_EVERY_MS`, default 5000 ms). The tick sends queued jobs to the helper, with the files of a job that was given items, copies steps, settles results, keeps a passed answer of such a job in the record and asks the helper to stop a `stopping` job. For a running job, the redirect route sends a new instruction through the same link and answers 503 when the link is off. When `AGNTI_HELPER_URL` is unset or empty, the link is off and queued jobs stay in the record. A bad link setting or token file logs `helper link off: <message>` and leaves the server running with the link off.
- **The helper and its runners (not switched on yet).** The helper door has a dry runner and an engine runner. The dry runner is a stand-in: it returns steps and a verdict and runs nothing, and tests use it and a fake helper door. The engine runner has tests against a stand-in and is not switched on yet. It runs one job kind only, research from files the owner supplied, through one engine adapter. It refuses a job with no files, any network other than `gateway`, and every tool permission (its authority is empty). No build job runs today; other engines and running build jobs are **Planned** and not switched on yet.
- **Worker profiles.** The loader is wired to `GET /api/workers` when `AGNTI_WORKERS` is set. `applyProfile` and `startForWorker` are not called by the server yet; starting a job for a worker is **Planned** and not switched on yet.
- **Built-in checks (Planned; not switched on yet).** The checks package is empty; it exports only `part`. Its README describes built-in checks run outside the agent: a brief, a result and evidence in; pass, fail or needs a person out. Nothing here is built or switched on yet.

## Where this is in the code

- `apps/server/src/record/spend.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/http/job-routes.ts`
- `apps/server/src/http/profiles-routes.ts`
- `apps/server/src/http/schedule-routes.ts`
- `apps/server/src/http/rules-routes.ts`
- `apps/server/src/jobs/jobs.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/start-for-worker.ts`
- `apps/server/src/jobs/apply-profile.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/jobs/runner.ts`
- `apps/server/src/jobs/runner-adapter.ts`
- `apps/server/src/jobs/manifest-for.ts`
- `apps/server/src/jobs/job-files.ts`
- `apps/server/src/jobs/job-answer.ts`
- `apps/server/src/jobs/money.ts`
- `apps/server/src/jobs/dispatch.ts`
- `apps/server/src/jobs/link.ts`
- `apps/server/src/jobs/profiles.ts`
- `apps/server/src/jobs/steps.ts`
- `apps/server/src/jobs/scheduler.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/stuck.ts`
- `apps/server/src/jobs/ids.ts`
- `apps/server/src/jobs/first-job.ts`
- `apps/helper/src/api.ts`
- `apps/helper/src/dry-runner.ts`
- `apps/helper/src/engine-runner.ts`
- `apps/helper/src/serve.ts`
- `packages/shared/src/approval.ts`
- `packages/shared/src/manifest.ts`
- `packages/shared/src/model-rules.ts`
- `packages/shared/src/schedule.ts`
- `packages/shared/src/worker-profile.ts`

*Checked against the code on the 28th of December 2026.*
