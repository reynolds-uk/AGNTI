---
title: Schedules
description: Jobs that start by themselves
sidebar:
  order: 6
---

A schedule starts a job by itself, at a time set by its rule. The server checks active schedules every minute for the ones whose time has come and tries to start a job for each one. If starting a job fails, it logs the schedule title and the error and moves that schedule on to its next run.

A schedule has a title, a lane (`research` or `build`), an ask, a budget in whole pence, a rule and whether it is paused. It also keeps the last job it started, when it runs next, when it was made and, if it has ended, when it ended.

## Write a schedule

There are three ways to write a schedule rule:

- `daily HH:MM`, such as `daily 06:30`, runs every day at that time.
- `weekdays HH:MM`, such as `weekdays 07:00`, runs Monday to Friday at that time.
- `every Nh`, such as `every 2h`, runs every N real hours at minute 0 of a UTC hour whose hour number is a multiple of N, where N is a whole number from 1 to 24. These are real hours, so the gap stays the same when the clocks change.

Daily and weekday times are on the clock of the computer that AGNTI runs on. They stay at that time when the clocks change. The Work screen shows the next start on the clock of the device you are holding. When the clocks go back, a time that happens twice runs at the first one only. A time skipped when the clocks go forward does not run that day.

Add a schedule with `POST /api/schedules` and a JSON body:

```json
{
  "title": "Research the garden room",
  "lane": "research",
  "ask": "Find the latest garden room research.",
  "budgetPence": 0,
  "rule": "every 2h"
}
```

A good request gets `201` with `{"schedule": ...}`. The title is 1 to 120 characters on one line, the ask is 1 to 4000 characters, and the budget is a whole number of pence from 0 to 5000 (up to £50); the form on the Work screen also allows £0 to £50. A bad request gets `400` with the reason. A rule that is not one of the three forms above, such as an hour that does not exist, is refused with `400` and `Write a schedule as "daily 06:30", "weekdays 07:00" or "every 2h".`

`GET /api/schedules` lists the active and ended schedules as `{"schedules": [...]}`. Each schedule has `endedAt`: `null` while it is active, or the time it ended. The Work screen lists active schedules under **Schedules** and ended ones apart under **Ended**. You can have up to 50 active schedules, and a paused schedule counts as active. Ended schedules do not count toward the 50. A further valid `POST /api/schedules` while you have 50 active schedules gets `409` with the error `You have 50 schedules. End one before adding another.`

## On the Work screen

The schedules are at the bottom of the Work screen, under the jobs. An empty list offers **Add**, and once there are schedules **Add a schedule** sits above them; either opens a form with **Title**, **Kind of work** (`Research` or `Build`), **What to do**, **Budget in pounds** and **Rule**. With a budget above £0 and a valid rule, the form shows a live estimate such as `Up to £12.00 in December, if every run spends its budget`; saved schedules do not show this line.

Each active schedule is one row to tap: its title wraps to two lines at most, and under it its rule. When it is not paused, the line ends with `next` and the weekday, day and time it runs next. A paused schedule has one **Paused** badge and its line keeps just the rule. A chevron shows the row opens something. Tapping an active row opens a sheet titled with the schedule's name. It shows its ask under **What it does**, its rule under **Rule** and its next start under **Next start** (or `Paused` when paused), then one main button, **Pause** or **Resume**. Below that, apart from it and in the quiet danger look, is **End schedule**. **End schedule** opens **End this schedule?** with the line `It will not run again. It stays in the record.` and **End** and **Keep**. While the connection is offline both buttons in the sheet are disabled with `You're offline` as the reason. After you end a schedule, the sheet closes, the schedule moves under **Ended**, says `ended`, and stays there after the screen reloads.

## A priced job still waits for your yes

A due schedule starts a job with its title, lane, ask and budget. A schedule with a budget of `0` makes a queued job straight away. A schedule with a budget above `0` makes a job that waits for your yes to spend: it has status `needs-you`, the last step `Waiting for your yes to spend`, and one spend request for its budget. See [Approvals](/use/approvals/).

## Pause and end

Pause a schedule with `POST /api/schedules/<id>/pause` and a JSON body of `{"paused":true}` or `{"paused":false}`. A paused schedule stays in the active list and does not start jobs; sending `{"paused":false}` resumes it. Pausing an unknown or ended schedule gets `404` with `no such schedule`.

End a schedule with `POST /api/schedules/<id>/end`. An ended schedule has `endedAt` set, stays in `GET /api/schedules` apart from the active schedules, does not count toward the 50 active schedules and cannot run or be paused again. Ending an unknown or already ended schedule gets `404` with `no such schedule`. Schedules are never deleted; end them instead.

Every schedule route needs your signed-in session, and a request that changes a schedule also needs the app's own header (`X-AGNTI: 1`) and a same-origin request.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/schedule-routes.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/scheduler.ts`
- `packages/shared/src/schedule.ts`
- `packages/shared/src/schedule-cost.ts`
- `apps/web/src/schedules.tsx`
- `apps/web/src/schedule-sheet.tsx`
- `apps/web/src/schedule-model.ts`

*Checked against the code on the 28th of December 2026.*
