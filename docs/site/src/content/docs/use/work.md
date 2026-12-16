---
title: Work
description: Jobs you start, and the spends that need your yes
sidebar:
  order: 3
---

Work is where jobs live. A job is one piece of work with a title, a lane, an ask
and a budget. The record keeps every job and never deletes it.

## Start a job

A job takes:

- a title of 1 to 120 characters on one line;
- a lane, either `research` or `build`;
- an ask of 1 to 4000 characters, saying what the job should do;
- a budget in whole pence, from 0 to 5000.

The server starts a job with `POST /api/jobs`. A good request gets back `201`
with the job and, when the job has a budget, its approval id. A bad request gets
`400` with the reason it was refused.

Today the route starts jobs, and the Work screen lists the jobs in the record.
Starting a job from the Work screen is **Planned**.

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
`{"answer":"approve"}` or `{"answer":"decline"}`. The answer is recorded as
`session`: it comes from your signed-in session. Answering with Face ID is
**Planned**.

- **Approve:** the approval is marked approved and the job is released back to
  the queue as `queued`.
- **Decline:** the approval is marked declined and the job is finished as
  `stopped` with the verdict `Not approved`.
- **Expired:** answering after the approval's expiry time marks it expired and
  finishes the job the same way: `stopped` with the verdict `Not approved`.

If the approval id is unknown the answer gets `404`. If it was already answered
the answer gets `409` with `this was already answered`.

Answering approvals from the Work screen is **Planned**. Today the server route
answers them and the job's new status shows on the screen.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/jobs.ts`
- `apps/server/src/record/schema.ts`
- `packages/shared/src/approval.ts`
- `apps/web/src/screens/Work.tsx`
- `apps/web/src/work.tsx`
- `apps/web/src/approval-model.ts`
- `apps/server/test/jobs-start-api.test.ts`
- `apps/server/test/start-job.test.ts`
- `apps/server/test/approvals.test.ts`
