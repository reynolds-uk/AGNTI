---
title: Schedules
description: Jobs that start by themselves
sidebar:
  order: 6
---

A schedule is a job that starts by itself. The server keeps a list of active schedules, checks for the ones whose time has come, and starts a job for each one. A schedule has a title, a lane (`research` or `build`), an ask, a budget in whole pence and a rule that says when it runs.

## Write a schedule

There are three ways to write a schedule rule:

- `daily HH:MM`, such as `daily 06:30`, runs every day at that time.
- `weekdays HH:MM`, such as `weekdays 07:00`, runs Monday to Friday at that time.
- `every Nh`, such as `every 2h`, runs every N hours, where N is a whole number from 1 to 24. These are real hours, so the gap stays the same when the clocks change.

Times are UK time. The clock changes are kept, so a daily or weekday schedule keeps its local time when the clocks go forward or back. When the clocks go back, a daily or weekday time that happens twice runs at the first one only.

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

A good request gets `201` with the saved schedule. `GET /api/schedules` lists the active schedules. You can have up to 50 active schedules. Another request while you have 50 gets `409` with the error `You have 50 schedules. End one before adding another.`

## A priced job still waits for your yes

A due schedule starts a job with its title, lane, ask and budget. A schedule with a budget of `0` makes a queued job straight away. A schedule with a budget above `0` makes a job that waits for your yes to spend, the same as any other priced job; see [Approvals](/use/approvals/).

## Pause and end

Pause a schedule with `POST /api/schedules/<id>/pause` and a JSON body of `{"paused":true}` or `{"paused":false}`. A paused schedule stays in the list and does not start jobs.

End a schedule with `POST /api/schedules/<id>/end`. An ended schedule is left out of the list and cannot run again. Schedules are never deleted; end them instead.

Every schedule route needs your signed-in session, and a request that changes a schedule also needs the app's own header and a same-origin request.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/schedule-routes.ts`
- `apps/server/src/jobs/schedules.ts`
- `apps/server/src/jobs/scheduler.ts`
- `packages/shared/src/schedule.ts`

<!-- checked against the code: 17th December -->
