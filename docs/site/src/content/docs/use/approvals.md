---
title: Approvals
description: When AGNTI asks before it spends
sidebar:
  order: 5
---

An approval is a spend that needs your yes before it goes ahead.

## Which jobs ask

Any job with a budget above £0 asks for approval before it can spend. A job with a budget of £0 runs without an approval request. When a job starts with a budget above £0, AGNTI creates the job, marks it **Waiting for your yes to spend**, and creates one spend request for that job. See [Using Work](/use/work/) for starting a job.

## What the request shows

A spend request shows:

- which job it belongs to;
- the most that job may spend, in pounds;
- the reason, written on one line as `Spend up to £X.XX on: <job title>`;
- its state: waiting, approved, declined or expired;
- when it was made and when it expires;
- once answered, when it was answered and whether the answer came from a passkey or a signed-in session.

The request uses pounds sterling (GBP). The reason is between 1 and 300 characters on one line.

## The most a job may ask

A job's budget is a whole number of pence from 0 to 5,000, so the most a job may ask is £50. A spend request itself allows an amount from £0.01 to £1,000, but starting a job refuses a budget above £50.

## Expiry

A request waits for 24 hours from the moment the job starts. If it reaches that time without an answer, it has expired: it no longer appears as waiting, and answering it records it as expired instead of approved or declined. **Nothing is spent** from an expired request.

## Your answer cannot be changed

Once you approve or decline a request, the answer is final. Answering it again is refused with "this was already answered". An expired request cannot be approved or declined after the fact.

## Monthly ceiling

The monthly limit is checked when a job starts. Starting a job adds up the budgets of this month's jobs, not counting jobs stopped with **Not approved** or **Not approved in time** and not counting jobs from earlier months. If the new job's budget would take the month past the limit, the job is refused and not created; the message says how much is left, for example `This would pass the monthly limit of £50.00; £1.00 is left.`

The server setting for the monthly limit is **Planned**; until the server wiring adds it, the check is off.

A month is keyed by year and month in UTC. The amount available is the ceiling minus what is reserved and what is spent, never below zero. A request can reserve only if it fits in what is left; otherwise the code reports how much short it is. When a hold is settled, the reserved amount is released and the actual spend is added, with a flag when the actual spend was more than the hold. Amounts are whole pence and cannot be negative.

## Face ID for approvals

Approving with Face ID is **Planned**. Identity checks for approvals are not switched on yet.

## Where this is in the code

- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/money.ts`
- `packages/shared/src/approval.ts`
