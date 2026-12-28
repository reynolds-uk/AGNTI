---
title: Work
description: Jobs you start, and the spends that need your yes
sidebar:
  order: 3
---

Work is where jobs live. A job is one piece of work with a title, a lane, an ask
and a budget. The record keeps every job and never deletes it.

Every route below needs your signed-in session. A request that changes something
also needs the app's own header and a same-origin request.

While the jobs load the Work screen shows a skeleton at once. If they cannot load
it shows **Couldn't load jobs** with **Try again**. When the selected filter has
nothing it shows **Nothing running**, **Nothing waits on you** or **Nothing
finished yet** with **New job** as the next step. On a desk screen, once the lists
have loaded, it also shows **Spent today** with the total spent by jobs that
started today. When you are offline the screen says **You're offline**, **New
job** is disabled, and its **Try again** button is disabled with **You're
offline** as the reason; the job lists and schedules are hidden.

## Today

The Today screen shows up to seven lines, in this order:

1. Waiting approvals, soonest to expire first. Approvals whose expiry has passed are left out.
2. Jobs that have run for more than 90 minutes.
3. Promises with a date, earliest date first.
4. Jobs that need you.
5. Jobs that failed in the last 24 hours.
6. Jobs that are running.
7. Jobs that passed in the last 24 hours.
8. Promises without a date.

Only the first seven show, so lines at the end of this list can be cut off.

While the lines load the screen shows a skeleton. If loading fails it shows
**Couldn't load Today** with **Try again**. When there are no lines it says
**Nothing needs you**. Selecting an approval line or a job line goes to Work.
Work opens on its **Running** filter.

## Start a job

A job takes:

- a title of 1 to 120 characters on one line;
- a lane, either `research` or `build`;
- an ask of 1 to 4000 characters, saying what the job should do;
- a budget in whole pence, from 0 to 5000.

The server starts a job with `POST /api/jobs`. A good request gets back `201`
with the job and `approvalId`: `null` when the budget is 0, otherwise the
approval's id. A bad request gets `400` with the reason it was refused.

At most 20 jobs may be waiting at once: jobs that are `queued` or `needs-you`.
A 21st waiting job is refused.

The Work screen has a **New job** button. It opens the **New job** sheet on a
short list of starters: **Research from my notes**, **Summarise a project**,
**Compare options**, **Draft a reply** and **Check a document against my
notes**. Each starter says what comes back, its kind of work and its spend cap
in plain money, such as `stops at £2.00`. Choosing one fills in the form and
puts the cursor in the blank in **What to do**. Everything stays editable.
**Start from nothing** is the quiet last row and opens an empty form.

The form takes the job's **Title**, **What to do**, its **Kind of work**
(**Research** or **Build**) and **Most it may spend (£)**, with the hint
**Anything above £0 asks for your yes first.** While the amount is valid, a
line under it says what the cap means, such as **Stops at £2.00.** **Start job**
sends `POST /api/jobs` and reloads the screen.

- With a budget of 0, the job is saved as `queued`, the screen switches to
  **Running** and a toast says **Started**.
- With a budget above 0, the job is saved as `needs-you`, the screen switches to
  **Needs you** and a toast says **Waiting for your yes**.

If starting fails, the sheet stays open and shows **Couldn't start the job** with
the error's words.

## A job with a budget waits for your yes

A job with a budget of 0 spends nothing, so it goes straight to the queue as
`queued`.

A job with a budget above 0 may spend money, so it waits for your yes. Its
status is `needs-you`, its last step says `Waiting for your yes to spend`, and
the record makes one spend approval for the whole budget. The approval expires
after 24 hours.

`GET /api/approvals` lists the approvals that are still waiting, oldest first.
Each one comes with its job's title. Expired and already answered approvals are
left out.

## Approve or decline

Answer an approval once with `POST /api/approvals/:id` and a JSON body of
`{"answer":"approve"}` or `{"answer":"decline"}`. A session answer is recorded
as `session`: it comes from your signed-in session.

A Face ID answer uses `POST /api/approvals/:id/passkey-options` and then
`POST /api/approvals/:id/passkey`, and is recorded as `passkey`.

On the Work screen, **Approve** tries Face ID when the device can ask for one.
If Face ID is not set up or fails, a toast shows the error and the approval
stays waiting. Cancelling the Face ID prompt leaves the approval waiting. When
the device cannot ask for Face ID, and for **Refuse**, the answer uses your
signed-in session.

- **Approve:** for a job waiting for your yes, the approval is marked approved
  and the job is released back to the queue as `queued`.
- **Decline:** the approval is marked declined and the job is finished as
  `stopped` with the verdict `Not approved`.
- **Expired:** an answer sent after the expiry time, while the approval is still
  waiting, marks it expired and finishes the job as `stopped` with the verdict
  `Not approved`. The server checks for expired approvals every minute and once
  at start. When an approval expires without an answer, the record marks it
  expired and finishes a waiting job as `stopped` with the verdict
  `Not approved in time`. Nothing is spent.

For `POST /api/approvals/:id`, an unknown id gets `404` with `no such approval`.
If the approval was already answered, or the record has already marked it
expired, the answer gets `409` with `this was already answered`.

On the Work screen, the **Needs you** filter lists the waiting approvals above
the jobs. Each approval card shows the job's title, the question `Spend up to
£X.XX on <job>?`, the reason, and the lines **Spent so far**, **Asks for** and
**New limit**. A reason longer than 160 characters has **More** and **Less** to
show the rest or fold it away. The line under the card shows when it must be
answered by as `Answer by HH:MM`. Once that time has passed, that line says
`Expired. Nothing was spent.` **Approve** sends the answer `approve` and
**Refuse** sends `decline`; the Approve button carries the amount, such as
`Approve £5.00`. While an answer is being sent the buttons show it is busy; once
it is accepted the screen reloads the jobs and the approvals. If the answer
fails, a toast shows the error's words. The **Needs you** count in the filter's
label includes the waiting approvals.

## Stop a job

Stop a queued, running or waiting job with `POST /api/jobs/:id/stop`. A good
request gets back `202` with the job, whose status is now `stopping`; a waiting
job's open approval is left waiting with the same expiry time. When the helper
link is set, a stopped job may take a few seconds to end. What was spent stays
spent. A finished job gets `409` with `already finished`, and an unknown job
gets `404` with `no such job`.

On the Work screen, pressing a job card opens its detail sheet. The sheet shows
the job's status as a pill (**Queued**, **Running**, **Needs you** or
**Stopping**) and its lines: **Now:** with its last step while it is running and
has one; `Running for ...` when it has a start time and no end time, or `Took
...` when it has both; and `Spent £x of £y`. It shows a progress bar for its
share of the budget.

While the job is queued, running or waiting for you, the sheet has a **Stop**
button. **Stop** opens a confirmation titled **Stop this job?** that says **What
it has spent stays spent.** and has a **Stop job** button. **Stop job** sends
`POST /api/jobs/:id/stop`, closes the sheet, reloads the list and shows a toast
saying **Stopping**. If stopping fails, the sheet stays open and shows the
error.

While the sheet loads the job's approvals and steps it shows loading rows. If
they cannot load it shows **Couldn't load the steps** with the reason and **Try
again**. When there are none, the **Steps** section says **No steps yet** with
**Check again**. When offline it says **You're offline** and **Try again** is
disabled with that reason.

While any job on the Work screen is running or stopping, the list reloads every
10 seconds, but only while the page is visible. Otherwise it does not refresh
on a timer.

## Redirect

Redirect a running job to a new instruction with `POST /api/jobs/:id/redirect` and
a JSON body of `{"instruction":"Check the tests instead."}`. The request needs
your signed-in session, the app's own header and a same-origin request.

The instruction is checked before the job is looked up:

- an empty instruction gets `400` with `Write what the job should do instead.`;
- an instruction over 2000 characters after trimming gets `400` with
  `Keep it under 2000 characters.`;
- an instruction with hidden control characters, other than tab and newline,
  gets `400` with `Remove the hidden characters.`

With a good instruction, an unknown job gets `404` with `no such job`. The job
must be `running`. Any other status gets `409` with
`only a running job can take a new instruction`.

The server wraps the instruction in a redirect prompt, adding the job's last
step when it has one, and sends it through the helper link. If the helper link
is off, the request gets `503` with `the workshop link is off`. If the link
refuses it, the request gets `502` with the reason. A good request gets `202`
with the job. The instruction is never logged.

On the Work screen, a running job's detail sheet has a **Redirect** button. On a
phone the detail sheet opens from the bottom of the screen. **Redirect** opens a
sheet titled **Redirect** with a text area labelled **What should it do
instead?**, which takes at most 2000 characters, and a **Send** button. **Send**
sends `POST /api/jobs/:id/redirect` with the instruction, with the same sign-out
and error handling as the other Work calls. While it is being sent the button
shows it is busy, then it says **Sent** and the sheet closes. If the server says
you are no longer signed in, the app signs you out as it does elsewhere. If the
redirect fails, the sheet stays open and shows the error's words. When offline,
**Send** is disabled with **You're offline** as the reason and the sheet says
**The instruction can't be sent until you're back online.**

## Finished jobs

The **Finished** filter lists jobs that passed, failed or stopped, newest ended
first. Each card shows its badge (**Passed**, **Failed** or **Stopped**), its
title and these lines: its lane (**Research** or **Build**); `Took ...` when it
has both a start and an end time; `Cost £x of £y`; and `Finished ...` with the
day it finished when it has an end time. When a job has no start or end time,
the matching line is left out.

Pressing a finished job's card opens its detail sheet. The sheet shows the job's
badge, `Took ...` when it has both a start and an end time, `Spent £x of £y`, a
progress bar for its share of the budget, and its reasons. The reasons are the
job's verdict split on `; `, with empty parts left out: a verdict of
`Not approved` gives one reason, `Not approved`, and a verdict with several
reasons joined by `; ` gives one reason for each part. All the reasons are
shown. A job with no verdict shows no reasons.

The detail sheet for a job that is not finished lists its approvals, oldest
first: asked with the amount and time, approved (with Face ID when answered that
way), declined, or ran out of time. It also lists its steps, newest first, up to
50 with a line for any earlier steps.

## Schedules

At the bottom of the Work screen, under the jobs, are your schedules. Each
shows its rule; a paused schedule says `paused`, an unpaused active schedule
shows when it runs next, and an ended schedule says `ended`. Each active schedule
has **Pause** or **Resume**, and **End**. An empty list offers **Add a
schedule**, and active schedules have **Add a schedule** above them. Ending one
opens a confirmation titled **End this schedule?** that says **It will not run
again. It stays in the record.** An ended schedule stays in the record and is
listed under **Ended**.

## Not yet

- Opening Work on its **Needs you** filter when you select an approval line in
  Today. Today Work opens on **Running**.
- `POST /api/jobs` returning `20 jobs are already waiting. Let some finish or
  stop them first.` for a 21st waiting job: today it answers `500` with
  `something went wrong`.
- Running a job on the workshop machine. The helper, sandbox and gateway are
  built but not switched on.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/jobs.ts`
- `apps/server/src/record/schema.ts`
- `packages/shared/src/approval.ts`
- `apps/web/src/screens/Work.tsx`
- `apps/web/src/job-detail.tsx`
- `apps/web/src/job-detail-model.ts`
- `apps/web/src/job-steps-model.ts`
- `apps/web/src/job-starters.ts`
- `apps/web/src/new-job.tsx`
- `apps/web/src/new-job-model.ts`
- `apps/web/src/work.tsx`
- `apps/web/src/result-model.ts`
- `apps/web/src/approval-model.ts`
- `apps/web/src/schedules.tsx`
- `packages/engines/src/redirect.ts`
- `apps/server/test/jobs-start-api.test.ts`
- `apps/server/test/jobs-redirect-api.test.ts`
- `apps/server/test/start-job.test.ts`
- `apps/server/test/start-waiting-limit.test.ts`
- `apps/server/test/approvals.test.ts`

*Checked against the code on the 25th of December 2026.*
