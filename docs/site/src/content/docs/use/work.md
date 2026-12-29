---
title: Work
description: Jobs you start, and the spends that need your yes
sidebar:
  order: 3
---

[Standing jobs](/use/standing-jobs/) are at the top of Work: things AGNTI does again and again with an AI you chose. The rest of this page is about the other kind, jobs for a second computer. They show under **Jobs on another computer**, and only when a second computer is set up or such jobs were kept.

A job of this kind is one piece of work with a title, a lane, an ask
and a budget. The record keeps every job and never deletes it.

Every route below needs your signed-in session. A request that changes something
also needs the app's own header and a same-origin request.

## What Work shows

Work has three filters with counts: **Running**, **Needs you** and **Finished**.
Work opens on **Needs you** when anything waits there (a waiting approval or a
job with status `needs-you`), otherwise on **Running**. The **Needs you** count
includes the waiting approvals. The lists read again by themselves as described
under [Keeping screens fresh](/use/today/): at once, then every 30 seconds while
open and visible. While a job runs they read again every 5 seconds. Rows new
since the previous read carry a **New** tag.

A job that has ended stays in view: **Running** shows it under **Just finished**
for half an hour, with its verdict, and a tap opens it. It shows the three
newest. **Finished** has them all.

While the jobs load the Work screen shows a skeleton. If they cannot load it
shows **Couldn't load jobs** with **Try again**. When the selected filter has
nothing it shows **Nothing running**, **Nothing waits on you** or **Nothing
finished yet**. **New job** is at the top. Each unfinished job card shows
a spend bar reading `£x of £y`.

Under the title, Work shows one quiet line for what has been spent, today and
this month, such as `Spent £4.25 today, £12.60 this month` or `Nothing spent
today, £12.60 this month`. Today counts jobs that started today. At zero it says
`Nothing spent this month`. There is no monthly limit today, so the line shows
no limit and no warning colour; see **Not yet**. The line is a button that opens a **This month** sheet
with the same line, how many jobs spent anything this month (such as `2 jobs
spent something this month`) and, in a list labelled **Jobs that spent most**,
the up to three jobs that spent most, each a row that opens that job. It is read again when
Work refreshes, and when offline the last known line is shown with the usual
offline note in the sheet.

When you are offline, **New job** is disabled. With no saved copy the screen
says **You're offline**, and its **Try again** button is disabled with **You're
offline** as the reason; the job lists and schedules are hidden. With a saved
copy, Work shows it under `As of <time>. You are offline.`

On a desk, a job, a note, a schedule or the **New job** sheet opens as a panel
beside the page. A window 1600 px wide or more has room for two panels, a narrower
one for one. When there is no room, the newest panel takes the place of the one
before it. Closing it, or pressing Escape, brings the other back where you left it.

## Start a job

A job takes:

- a title of 1 to 120 characters on one line;
- a lane, either `research` or `build`;
- an ask of 1 to 4000 characters, saying what the job should do;
- a budget in whole pence, from 0 to 5000.

The server starts a job with `POST /api/jobs`. A good request gets back `201`
with the job and `approvalId`: `null` when the budget is 0, otherwise the
approval's id. A bad request gets `400` with the reason it was refused.

A research job with a budget of 0 can also be given items from the record to
read: `items`, a list of 1 to 10 item numbers, and `itemsPublic: true`, your
word that they are public. Its ask is then one line of at most 500 characters.
A confidential item, an item taken back and an item replaced by a newer version
are each refused with `400` and the item's number. When the job passes, its
checked answer is kept in the record as an item whose source is the job, and
the job's detail sends the answer's words in `job.result`, what the job was
given in `given` and the kept item's number in `answerItemId`. A failed job
keeps no answer in the record; what it wrote comes in `unpassed`. The **New job** sheet makes this kind of job for you, as
described below; see also [Jobs](/build/jobs/#a-job-that-is-given-items).

A research job with a budget of 0 can read the web instead: `web: true`, and no
`items`. Its ask is one line of at most 500 characters too. Its detail sends
`web: true` in place of `given`; see [Jobs](/build/jobs/#a-job-that-reads-the-web).

At most 20 jobs may be waiting at once: jobs that are `queued` or `needs-you`.
The 21st waiting job is refused with `400` and the words "20 jobs are already waiting. Let some finish or stop them first.", which New job shows.

The Work screen has a **New job** button. It opens the **New job** sheet on a
short list of starters: **Research from my notes**, **Research the web**,
**Summarise a project**, **Compare options**, **Draft a reply** and **Check a
document against my notes**. Each starter says what comes back, its kind of work and its spend cap
in plain money, such as `stops at £1.00`, or `spends nothing` for research.
Choosing one fills in the form and puts the cursor in its blank. Everything
stays editable. **Start from nothing** is the quiet last row and opens an empty
form. **New job** on a project's page opens the form as **Summarise a project**
with the project's name in the blank.

When no job runner is set up, the sheet says so before anything else: **Nothing is
switched on to run jobs yet. You can write a job down here, and it will wait
until a job runner is connected.** The app reads
this from the same status the System screen shows. If that status cannot be read,
the line is left out. Under **Build** it gives way to Build's own line, below.

The form starts with the **Kind of work**, **Research** or **Build**. What
follows depends on it. **Start job** sends `POST /api/jobs` and reloads the
screen. If something is missing, nothing is sent: the reason shows beside each
part to put right and the first of them takes the focus.

### Research

Research reads notes you choose, or the web, and never both in one job:

1. **Your question**: one line of at most 500 characters. Enter goes on to the
   next step. From 400 characters a figure such as `430 of 500` shows its length.
2. **What it reads**: **Your notes** or **The web**. It starts on **Your notes**;
   the starter **Research the web** starts it on **The web**.
3. **Notes to read**, for your notes: **Choose notes** opens a sheet with a search over your
   record. Tick up to 10 notes, decisions, facts or promises, then **Done**.
   Confidential notes are never listed. A note over 20,000 characters says **Too
   long for a job to read.** and can't be ticked. Back in the form each chosen
   note shows its first line, its kind and its item number. Pressing it shows
   the whole note in place, and the button beside it takes it out.
4. **These notes are public**, for your notes: **Off** or **On**. It appears once a note is
   chosen. It is off every time the sheet opens, and goes off again whenever the
   chosen notes or the kind of work change. Only your press turns it on. A job may
   read public notes only, and nothing confidential is ever sent. The record can't
   tell which notes are public, so this is your word for it.

**Title** may be left blank: the job then takes your question as its title. A
research job spends nothing, so there is no amount to fill in.

With **The web** there is nothing more to choose. The job makes a few search
phrases from your question, a private search looks for them, up to nine pages are
read and the best six are used. Words from your question go to public search
sites, so leave out anything private. Your notes are never part of it.

The answer names each page, links to it and quotes it. Each quote is checked
against the page, and so is each price, share, year and larger number: it has to
be on a page the answer names. A figure called **about** right may be rounded.
When something is not there, the agent is told and may put its answer right,
once. If it is still not there, the job fails, and what it wrote is shown apart
and not kept in your record. That a page says a thing does not make it right, and
the answer says so: read the page before you rely on it.

The job runner has to have web search switched on. When it has not, the job fails
and says so.

What you type and choose here is never kept in the browser. Closing the sheet
clears it.

### Build

No worker runs a build job, with a job runner connected or not, and the sheet says
so: **Nothing can run a build job yet. AGNTI only keeps it in Work.** With no
job runner connected the job stays queued. With one connected, the job runner turns it
down and it shows as **Failed**, with nothing spent. A build job with a budget
still asks for your yes first.

Build takes **What to do**, a **Title** and **Most it may spend (£)**, with the
hint **Anything above £0 asks for your yes first.** While the amount is valid, a
line under it says what the cap means, such as **Stops at £2.00.**

### After Start job

- With a budget of 0, the job is saved as `queued`, the screen switches to
  **Running** and a toast says **Started**, or **The job is written down and
  waiting.** when no job runner is set up to run it.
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
If Face ID is not set up or fails, a toast says `Face ID did not work: ` before
the error and the approval stays waiting. Cancelling the Face ID prompt leaves
the approval waiting, with no toast. When the device cannot ask for Face ID, and
for **Refuse**, the answer uses your signed-in session. The same answer flow
works from a job's detail sheet.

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

On the Work screen, the **Needs you** filter lists the waiting approvals under
**Approvals** above the jobs. Each approval stands on yellow, with **Needs you** and
the time it was asked (`HH:MM`) on its top line; then the question `Spend up to
£X.XX on <job>?`, the reason (left out when it only repeats the question), a line
saying when it must be answered by, and the lines **Spent so far**, **Asks for**
and **New limit** (the amount asked, since nothing is approved yet). A reason
longer than 160 characters has **More** and **Less** to show the rest or fold it
away. The deadline line reads `Answer by HH:MM`, adding `tomorrow` or `on <day>`
when that time falls on another day; with under an hour left it adds `, in
<time>` in the warning colour, and once that time has passed it says `The time to
answer has passed` in the warning colour. **Approve** carries the amount, such as
`Approve £5.00`, and sends the answer `approve`; **Refuse** sends `decline`.
While an answer is being sent the buttons show it is busy; once it is accepted
the screen reloads the jobs and the approvals. If the answer fails, a toast
shows the error's words.

## Stop a job

Stop a queued, running or waiting job with `POST /api/jobs/:id/stop`. A good
request gets back `202` with the job, whose status is now `stopping`; a waiting
job's open approval is left waiting with the same expiry time. When the helper
link is set, a stopped job may take a few seconds to end. What was spent stays
spent. A finished job gets `409` with `already finished`, and an unknown job
gets `404` with `no such job`.

On the Work screen, pressing an unfinished job card opens its detail sheet. The
sheet shows the job's title and, unless a waiting approval card takes its place,
a verdict card: a heading naming the state (**Waiting**, **Running**, **Needs
your yes**, **Stopping**, **Passed**, **Failed** or **Stopped**) and one
sentence saying what is happening or why. A running job's
sentence uses its last step when it has one, or `Work is under way.`; a waiting
job says what it asks to spend, such as `It asks for an answer to spend £35.00.`
or `It asks for an answer before it goes on.`; a queued job says `It starts when
the job runner is free.`, or `It is waiting because nothing is switched on to run
jobs yet.` when no job runner is set up, which its card on Work says too; a stopping job says `It is finishing the step it is on.`;
a passed job says `Every check passed.`; and a failed or stopped job uses its
verdict words, starting with a capital letter.

A job that was given notes lists them under **What it was given**: each note's
first line, its kind and the file name it travelled under, such as `item-12.md`.
Pressing a note opens it. A note that has since been taken back or replaced says
**No longer current.** One that can't be shown says **No longer readable**.

For a job that is not finished, the sheet shows its time under **Progress** and
its spending under **Spend**, once each. **Progress** shows `Running for ...`
when it has a start time and no end time, or `Took ...` when it has both. While a
running job has a last step, that step is the sentence on its verdict card; when
a waiting approval card takes the verdict card's place, **Progress** shows it as
`Now: <last step>`. **Spend** shows a progress bar for its share of the budget,
`£x of £y`, and the worker or model name when it has one.

An unfinished job's **Approvals** section lists its approvals oldest first. A
waiting approval is a card with the same words and answers as on Work and can be
answered in the sheet; its deadline line follows the same rule, saying `The time
to answer has passed` in the warning colour once it has passed. An approved
approval is one line, `£x.xx approved at HH:MM`, or `£x.xx approved with Face ID
at HH:MM` when Face ID answered it; a declined one is `£x.xx declined at
HH:MM`; and an expired one is `£x.xx ran out of time at HH:MM`. A waiting approval shown only as a line reads `£x.xx asked at
HH:MM · waiting until HH:MM`, adding `tomorrow` or `on <day>` when its time
falls on another day. The sheet also lists its steps, newest first, up to 50,
each with its time, and a line for any earlier steps.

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

## Redirect

Redirect a running job to a new instruction with `POST /api/jobs/:id/redirect` and
a JSON body of `{"instruction":"Check the tests instead."}`. The request needs
your signed-in session, the app's own header and a same-origin request.

The instruction is checked before the job is looked up:

- an empty instruction gets `400` with `Write what the job should do instead.`;
- an instruction over 2000 characters after trimming gets `400` with
  `Keep it under 2000 characters.`;
- an instruction with hidden control characters, other than tab, newline and
  carriage return, gets `400` with `Remove the hidden characters.`

With a good instruction, an unknown job gets `404` with `no such job`. The job
must be `running`. Any other status gets `409` with
`only a running job can take a new instruction`.

The server wraps the instruction in a redirect prompt, adding the job's last
step (up to 200 characters) when it has one, and sends it through the helper
link. If the helper link
is off, the request gets `503` with `the workshop link is off`. If the link
refuses it, the request gets `502` with the reason. A good request gets `202`
with the job. The instruction is never logged.

On the Work screen, a running job's detail sheet has a **Redirect** button. On a
phone the detail sheet opens from the bottom of the screen. **Redirect** opens a
sheet titled **Redirect** with a text area labelled **What should it do
instead?**, which takes at most 2000 characters, and a **Send** button. **Send**
sends `POST /api/jobs/:id/redirect` with the instruction, with the same sign-out
and error handling as the other Work calls. While it is being sent the button
shows it is busy, then it says **Sent** and the sheet closes after a moment. If
the server says you are no longer signed in, the app signs you out as it does
elsewhere. If the
redirect fails, the sheet stays open and shows the error's words. When offline,
**Send** is disabled with **You're offline** as the reason and the sheet says
**The instruction can't be sent until you're back online.**

## Finished jobs

The **Finished** filter lists jobs that passed, failed or stopped, newest ended
first. Each card shows its badge (**Passed**, **Failed** or **Stopped**), its
title, the first reason when it failed or part of its answer was left out, and one
line: its lane (**Research** or **Build**); `Took ...` when it has both a start and
an end time; `Cost £x of £y` when it spent or could have spent anything; and
`Finished ...` when it has an end time.

Pressing a finished job's card opens the same detail sheet as any other job. The
verdict card says how it ended, with its reasons in plain words, three at most and the rest counted. A passed job whose answer had a point that did not hold says how many were left out. Under it are
the result's words with **Copy** and **This was wrong**, then `Took ...`, its
steps folded away, and its spending. The result shows once the job has been read
from the record; if it can't be read, the sheet offers **Try again**.

For a job that was given notes and passed:

- the sheet shows the checked answer. Each number in it is a source: pressing the
  number opens that note, and **What it was given** shows the words quoted from
  each one;
- the answer is already in your record, so the sheet says **Kept in the record.**
  with **Open**, and does not offer to keep it again;
- if you have since taken that answer back, the sheet says so and does not show
  its words.

A job that failed or was stopped keeps no answer in your record. When a failed
job wrote one, its page shows it under **What it wrote**, beside the reason it did
not pass, for you to judge. Chat and search never use it. For any other finished job,
**Keep in my record** saves the result as a note, with **Undo**.

**Start again** on a failed or stopped job opens the form with the same values. A
job that read the web and passed has **Ask again**, which does the same: prices
and news move on.
For research it brings the same question and the same notes, with **These notes
are public** off. A note that can no longer be sent says so and has to be taken
out first.

## Schedules

At the bottom of the Work screen, under the jobs, are your schedules. Each row
shows its title and rule; a paused schedule has a **Paused** tag, an unpaused
active schedule's line ends with when it runs next, and an ended schedule's line
ends `ended`. Choosing an active one opens a sheet with **What it does**,
**Rule**, **Next start**, and **Pause** or **Resume** and **End schedule**. An empty list says
**No schedules yet** with **Add**, and once there are schedules a quiet **Add a
schedule** sits above them. Ending one opens a confirmation titled **End this
schedule?** that says **It will not run again. It stays in the record.** with
**End** and **Keep**. An ended schedule stays in the record and is listed under
**Ended**.

## Not yet

- A monthly limit setting: no setting sets a monthly limit today, and
  `GET /api/spend` always sends `ceilingPence: null`, so the line under Work's
  title shows today's and this month's spending without a limit. The screen's
  code can show a limit, with a warning colour from 80% and a danger colour at
  the limit, but the running server never sends one.
- Research on the web, and a build job that runs. The one engine runner in the
  code reads notes you choose.
- Running a job on the workshop machine. The helper, its engine runner, the
  sandbox and the gateway are built but not switched on, so no real engine job
  runs today.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/job-routes.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/jobs.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/record/schema.ts`
- `packages/shared/src/approval.ts`
- `apps/web/src/screens/Work.tsx`
- `apps/web/src/work-model.ts`
- `apps/web/src/work-focus-model.ts`
- `apps/web/src/work-api.ts`
- `apps/web/src/spend-model.ts`
- `apps/web/src/spend-api.ts`
- `apps/web/src/spend-sheet.tsx`
- `apps/web/src/job-detail.tsx`
- `apps/web/src/job-detail-model.ts`
- `apps/web/src/job-steps-model.ts`
- `apps/web/src/job-starters.ts`
- `apps/web/src/new-job.tsx`
- `apps/web/src/new-job-model.ts`
- `apps/web/src/job-notes.tsx`
- `apps/web/src/job-notes-model.ts`
- `apps/web/src/choose-notes.tsx`
- `apps/web/src/choose-notes-model.ts`
- `apps/web/src/job-answer-model.ts`
- `apps/web/src/panel-room.ts`
- `apps/web/src/panel-room-model.ts`
- `apps/web/src/result-view.tsx`
- `apps/web/src/work.tsx`
- `apps/web/src/workshop-model.ts`
- `apps/web/src/workshop-hook.ts`
- `apps/web/src/result-model.ts`
- `apps/web/src/approval-model.ts`
- `apps/web/src/schedules.tsx`
- `packages/engines/src/redirect.ts`
- `apps/server/test/jobs-start-api.test.ts`
- `apps/server/test/jobs-redirect-api.test.ts`
- `apps/server/test/start-job.test.ts`
- `apps/server/test/start-waiting-limit.test.ts`
- `apps/server/test/approvals.test.ts`

*Checked against the code on the 28th of December 2026.*
