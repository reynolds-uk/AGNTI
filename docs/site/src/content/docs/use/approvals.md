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
- on the Work screen, when it must be answered by, shown as `Answer by HH:MM` in the same words Today uses; once that time has passed the card says `Expired. Nothing was spent.`;
- once answered, when it was answered and whether the answer came from a passkey or a signed-in session.

The request uses pounds sterling (GBP). The reason is between 1 and 300 characters on one line.

## The most a job may ask

A job's budget is a whole number of pence from 0 to 5,000, so the most a job may ask is £50. A spend request itself allows an amount from £0.01 to £1,000, but starting a job refuses a budget above £50.

## Expiry

A request waits for 24 hours from the moment the job starts. If it reaches that time without an answer, it has expired: it no longer appears as waiting, its job stops with **Not approved in time**, and answering it records it as expired instead of approved or declined. The server checks for expired requests every minute, and once when it starts. **Nothing is spent** from an expired request.

## Your answer cannot be changed

Once you approve or decline a request, the answer is final. Answering it again is refused with "this was already answered". An expired request cannot be approved or declined after the fact.

## Monthly ceiling

The monthly limit is checked when a job starts. Starting a job adds up the budgets of this month's jobs, not counting jobs stopped with **Not approved** or **Not approved in time** and not counting jobs from earlier months. If the new job's budget would take the month past the limit, the job is refused and not created; the message says how much is left, for example `This would pass the monthly limit of £50.00; £1.00 is left.`

The server setting for the monthly limit is **Planned**; until the server wiring adds it, the check is off.

A month is keyed by year and month in UTC. The amount available is the ceiling minus what is reserved and what is spent, never below zero. A request can reserve only if it fits in what is left; otherwise the code reports how much short it is. When a hold is settled, the held amount is released from reserved and the actual spend is added, with a flag when the actual spend was more than the hold. The returned reserved and spend figures never go below zero. Amounts are whole pence and cannot be negative.

## Face ID for approvals

The server answers the Face ID routes behind sign-in and the same header and origin check as every other change:

- `POST /api/passkeys/options` gives the options for adding a Face ID;
- `POST /api/passkeys` saves a new Face ID, given its name and the browser's registration data;
- `POST /api/approvals/:id/passkey-options` gives the options for answering a waiting approval with a saved Face ID;
- `POST /api/approvals/:id/passkey` records the answer, marked as answered by passkey. It approves or declines the approval and releases or stops its job the same way as a session answer.

The server setting `AGNTI_RP_ID` names the relying party id for Face ID, usually the record's host name. When it is unset, the server uses the host name of the first origin in `AGNTI_ORIGINS`, or `localhost` when no origin is set. The origins allowed to use Face ID are the same as `AGNTI_ORIGINS`.

On the Work screen, **Approve** asks for Face ID when a Face ID is set up on the phone. When no Face ID is set up, and when you choose **Refuse**, the answer uses your signed-in session. Each waiting approval card shows when it must be answered by as `Answer by HH:MM`, and once that time has passed it says `Expired. Nothing was spent.` While the answer is being asked or sent, the approval card's buttons show it is busy. Cancelling the Face ID prompt leaves the approval waiting. If Face ID or the answer fails, the error's words show in a toast.

## Where this is in the code

- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/jobs/money.ts`
- `apps/server/src/http/passkey-routes.ts`
- `apps/server/src/auth/passkey.ts`
- `apps/server/src/auth/passkeys.ts`
- `apps/server/src/auth/challenges.ts`
- `packages/shared/src/approval.ts`
- `apps/web/src/approve-flow.ts`

<!-- checked against the code: 18th December -->
