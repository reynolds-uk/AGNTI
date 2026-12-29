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
- and, when it is answered or expires, when that happened and how: a passkey, a signed-in session or expiry.

On the Work screen, a waiting approval stands on yellow, with **Needs you** and the time it was asked (`HH:MM`) on its top line, then the question `Spend up to £X.XX on <job title>?`, the reason (left out when it only repeats the question), a line saying when it must be answered by, and **Spent so far**, **Asks for** and **New limit**. It has an **Approve** button that carries the amount, such as `Approve £5.00`, and a **Refuse** button. The deadline line in the card says `Answer by HH:MM`, adding `tomorrow` or `on <day>` when that time falls on another day; with under an hour left it adds `, in <time>` in the warning colour, and once that time has passed it says `The time to answer has passed` in the warning colour. A reason longer than 160 characters has **More** and **Less** to show or hide the rest.

On a job's detail sheet, a waiting approval is the same card with the same **Approve** and **Refuse** answers, and can be answered there. An approved approval is one line, `£x.xx approved at HH:MM`, or `£x.xx approved with Face ID at HH:MM` when Face ID answered it; a declined one is `£x.xx declined at HH:MM`; and an expired one is `£x.xx ran out of time at HH:MM`. A waiting approval shown only as a line reads `£x.xx asked at HH:MM · waiting until HH:MM`, adding `tomorrow` or `on <day>` when its time falls on another day.

The request uses pounds sterling (GBP). The reason is from 1 to 300 characters on one line.

## The most a job may ask

A job started with `POST /api/jobs` has a budget that is a whole number of pence from 0 to 5000, so the most it may ask is £50. A larger budget is refused with `400`. A spend request itself allows an amount from £0.01 to £1,000.

## Expiry

A request waits for 24 hours from the moment the job starts. The server checks for expired requests every minute, and once when it starts.

When a waiting request passes its expiry time without an answer, the server marks it `expired` and finishes its job, if the job is still `needs-you`, as `stopped` with the verdict `Not approved in time`. The request no longer appears as waiting.

An answer sent after the expiry time, while the request is still `waiting`, marks it `expired` and finishes its job as `stopped` with the verdict `Not approved` instead of approving or declining it. **Nothing is spent** from an expired request.

## Your answer cannot be changed

Once you approve or decline a request, the answer is final. Answering it again is refused because it was already answered: the session route says `this was already answered` and the Face ID route says `This approval was already answered`. A request marked `expired` cannot be approved or declined after the fact.

## Answering a request

Answer a waiting request with `POST /api/approvals/:id` and a JSON body of `{"answer":"approve"}` or `{"answer":"decline"}`. The answer is recorded as coming from your signed-in session. An approved request releases its job back to `queued`. A declined request finishes its job as `stopped` with the verdict `Not approved`.

## Face ID for approvals

The server answers the Face ID routes behind sign-in and the same header and origin check as every other change:

- `POST /api/passkeys/options` gives the options for adding a Face ID;
- `POST /api/passkeys` saves a new Face ID, given its name and the browser's registration data. A name is 1 to 40 characters and you can have up to 10 set-ups;
- `POST /api/approvals/:id/passkey-options` gives the options for answering a waiting approval with a saved Face ID;
- `POST /api/approvals/:id/passkey` records the answer as coming from a passkey. It approves or declines the request and releases or stops its job in the same way as a session answer; an answer after the expiry time marks it `expired` and stops the job with the verdict `Not approved`.

The server setting `AGNTI_RP_ID` names the relying party id for Face ID, usually the host name of the Record machine. When it is unset, the server uses the host name of the first origin in `AGNTI_ORIGINS`, or `localhost` when no origin is set. The origins allowed to use Face ID are the same as `AGNTI_ORIGINS`.

On the Work screen and on a job's detail sheet, **Approve** tries Face ID when the browser can use it. If no Face ID is set up, or the Face ID prompt fails, a toast says `Face ID did not work: ` before the error and the approval stays waiting. Cancelling the Face ID prompt leaves the approval waiting, with no toast. When the browser cannot use Face ID, and when you choose **Refuse**, the answer uses your signed-in session. If a session answer fails, a toast shows the error's words. While an answer is being asked or sent, the approval card's buttons show it is busy.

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
- `apps/web/src/work.tsx`
- `apps/web/src/approval-model.ts`
- `apps/web/src/approve-flow.ts`
- `apps/web/src/job-detail-model.ts`
- `apps/server/src/notify/push.ts`
- `apps/server/src/notify/notice-rules.ts`

## Phone notices

When push is set up on the Record machine with `AGNTI_PUSH_URL`, a job started with `POST /api/jobs` that asks for your yes sends one phone notice titled `A spend needs your yes` with the fixed line `Open AGNTI to see it.`; it sends nothing when push is off, and a job started by a schedule does not send an approval notice. The notice is not sent when `AGNTI_NOTICE_APPROVAL` is off, which is on by default. In `AGNTI_NOTICE_QUIET_HOURS`, an approval notice is held until quiet hours end and sent then only if an approval it was held for is still waiting; a notice the rules hold or skip is logged with its kind and why, never its words. A phone notice never includes the job's title, ask, reason or amount, note text, result text or any other content from the record. See [Rules and workers](/use/settings/) for the other notices and settings.

## Not yet

- The monthly ceiling is **Planned** and not switched on yet. There is no monthly limit setting today, and the server does not pass a ceiling when it starts a job or runs a schedule, so no monthly limit is checked. The helpers in `apps/server/src/jobs/money.ts` and the optional ceiling in `startJob` and `runDue` are ready for when it is switched on.
- Per-phone registration: **Planned**. Phone notices go to the one address in `AGNTI_PUSH_URL`; there is no per-phone setting today.
- The morning brief's headline written by a model: **Planned**. `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.

*Checked against the code on the 28th of December 2026.*
