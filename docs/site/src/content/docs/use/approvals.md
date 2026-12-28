---
title: Approvals
description: When AGNTI asks before it spends
sidebar:
  order: 5
---

An approval is a spend that needs your yes before it goes ahead.

## Which jobs ask

A job with a budget above £0 asks for approval before it can spend. A job with a budget of £0 runs without an approval request.

When a job starts with a budget above £0, AGNTI creates the job, makes one spend request for its whole budget, and moves the job to `needs-you` with the last step `Waiting for your yes to spend`. The request expires 24 hours after the job starts. See [Using Work](/use/work/) for starting a job.

## What the request shows

A spend request has:

- the job it belongs to;
- the job's whole budget, in pounds;
- the reason, written on one line as `Spend up to £X.XX on: <job title>`;
- its state: `waiting`, `approved`, `declined` or `expired`;
- when it was made and when it expires;
- and, when you answer, when it was answered and whether the answer came from a passkey or a signed-in session.

On the Work screen, a waiting approval asks whether to spend up to the amount on the job, shows the reason, and has **Approve** and **Refuse** buttons. It shows when it must be answered by as `Answer by HH:MM`. Once that time has passed, the line under the card says `Expired. Nothing was spent.`

On a job's detail sheet, a waiting approval says when it was asked and when it expires. An approved request says when it was approved, and says `with Face ID` when Face ID answered it.

The request uses pounds sterling (GBP). The reason is between 1 and 300 characters on one line.

## The most a job may ask

A job started with `POST /api/jobs` has a budget that is a whole number of pence from 0 to 5,000, so the most it may ask is £50. A larger budget is refused with `400`. A spend request itself allows an amount from £0.01 to £1,000.

## Expiry

A request waits for 24 hours from the moment the job starts. The server checks for expired requests every minute, and once when it starts.

When a waiting request passes its expiry time without an answer, the server marks it `expired` and finishes its job, if the job is still `needs-you`, as `stopped` with the verdict `Not approved in time`. The request no longer appears as waiting.

An answer sent after the expiry time, while the request is still `waiting`, marks it `expired` and finishes its job as `stopped` with the verdict `Not approved` instead of approving or declining it. **Nothing is spent** from an expired request.

## Your answer cannot be changed

Once you approve or decline a request, the answer is final. Answering it again is refused because it was already answered: the session route says `this was already answered` and the Face ID route says `This approval was already answered`. A request marked `expired` cannot be approved or declined after the fact.

## Answering a request

Answer a waiting request with `POST /api/approvals/:id` and a JSON body of `{"answer":"approve"}` or `{"answer":"decline"}`. The answer is recorded as coming from your signed-in session. An approved request releases its job back to `queued`. A declined request finishes its job as `stopped` with the verdict `Not approved`.

## Monthly ceiling

**Planned.** The monthly ceiling is not switched on yet. There is no monthly limit setting today, and the server does not pass a ceiling when it starts a job or runs a schedule, so no monthly limit is checked.

The helpers in `apps/server/src/jobs/money.ts` and the optional check in `startJob` are ready for when it is switched on. When a ceiling is passed to `startJob`, it adds up the budgets of jobs created in that UTC month, leaving out jobs that are `stopped` with the verdict `Not approved` or `Not approved in time`. If the new budget would pass the ceiling, the job is refused and the message says what is left, for example `This would pass the monthly limit of £50.00; £1.00 is left.`

The helpers take whole pence and refuse a negative or non-whole number. `monthKey` gives the UTC month. `available` is the ceiling minus reserved and spent, never below zero. `canReserve` says whether an ask fits and how short it is when it does not. `settle` releases the held amount from reserved, adds the actual spend, and flags when the actual spend was more than the hold; its returned figures never go below zero.

## Face ID for approvals

The server answers the Face ID routes behind sign-in and the same header and origin check as every other change:

- `POST /api/passkeys/options` gives the options for adding a Face ID;
- `POST /api/passkeys` saves a new Face ID, given its name and the browser's registration data. A name is 1 to 40 characters and you can have up to 10 set-ups;
- `POST /api/approvals/:id/passkey-options` gives the options for answering a waiting approval with a saved Face ID;
- `POST /api/approvals/:id/passkey` records the answer as coming from a passkey. It approves or declines the request and releases or stops its job in the same way as a session answer; an answer after the expiry time marks it `expired` and stops the job with the verdict `Not approved`.

The server setting `AGNTI_RP_ID` names the relying party id for Face ID, usually the host name of the Record machine. When it is unset, the server uses the host name of the first origin in `AGNTI_ORIGINS`, or `localhost` when no origin is set. The origins allowed to use Face ID are the same as `AGNTI_ORIGINS`.

On the Work screen, **Approve** tries Face ID when the browser can use it. If no Face ID is set up, or the Face ID prompt fails, a toast shows the error and the approval stays waiting. When the browser cannot use Face ID, and when you choose **Refuse**, the answer uses your signed-in session. Cancelling the Face ID prompt leaves the approval waiting, with no toast.

Each waiting approval card shows when it must be answered by as `Answer by HH:MM`, and the line under the card says `Expired. Nothing was spent.` once that time has passed. While the answer is being asked or sent, the approval card's buttons show it is busy. If the answer fails, the error's words show in a toast.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/jobs/start.ts`
- `apps/server/src/jobs/approvals.ts`
- `apps/server/src/jobs/expire.ts`
- `apps/server/src/jobs/money.ts`
- `apps/server/src/http/passkey-routes.ts`
- `apps/server/src/auth/passkey.ts`
- `apps/server/src/auth/passkeys.ts`
- `apps/server/src/auth/challenges.ts`
- `packages/shared/src/approval.ts`
- `apps/web/src/screens/Work.tsx`
- `apps/web/src/approval-model.ts`
- `apps/web/src/approve-flow.ts`
- `apps/web/src/job-detail-model.ts`

## Phone notices

When push is set up on the Record machine with `AGNTI_PUSH_URL`, a job that asks for your yes sends one phone notice titled `A spend needs your yes` with the fixed line `Open AGNTI to see it.`; it sends nothing when push is off. A phone notice never includes the job's title, ask, reason or amount, note text, result text or any other content from the record, and today there is no per-phone registration, quiet hours or notices-off setting.

*Checked against the code on the 24th of December 2026.*
