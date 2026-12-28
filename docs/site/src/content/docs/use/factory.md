---
title: Being built
description: What the factory is building, read-only, from the account sheet
sidebar:
  order: 7
---

The factory writes a small status file of what it is building. When `AGNTI_FACTORY_FILE` names that file on the Record machine, the account sheet shows a **Being built** entry. Opening it shows the factory's latest status, read-only.

## What the sheet shows

The **Being built** sheet is opened from the account sheet: the person button on a phone, or **Account** in the side bar on a desk. It shows:

- how fresh the copied-in status file is, worked out from its `updatedAt` when the sheet opens and again each time it reloads: **Updated just now** under two minutes, **Updated 14 minutes ago** under an hour, **Updated 3 hours ago** under a day, and **Updated on the 18th** once it is a day old or more (older dates are written through the app's date words, for example **Updated on 18th November**). Once the update is older than 60 minutes, the line uses the warning treatment and adds **This may be out of date.** If `updatedAt` is missing, cannot be read, or is more than 5 minutes in the future, the line says **Updated time unknown** with the warning treatment. There is no timer: the age is worked out when the sheet opens and on each reload;
- the loop's state: **The loop is running**, **The loop is paused** or **The loop is stopped**;
- today's counts, for example **Today: 12 passed, 3 failed**;
- the tasks grouped by state, with **Running** first, then **Waiting**, **Failed**, **Held** and **Passed**. Empty groups are left out. Each task shows its title, its id and a status pill.

The sheet has nothing to change the factory. While the status loads it shows a skeleton sized like the list that will arrive. When there are no tasks, the summary stays and the sheet says **No tasks yet** with one sentence and a **Reload** button that reads the status file again. A single task and many tasks both show their groups in the same list.

If the status cannot load, the sheet shows an error with the plain reason and **Try again**. When the device is offline, the sheet says **You're offline** and its **Reload** button is disabled with that reason. On a phone the sheet leaves room for the safe area at the bottom. Pressing **Reload** or **Try again** shows the loading skeleton again while the request is answered.

## When the factory is off or has a problem

The server reads the file whose path is in `AGNTI_FACTORY_FILE` on the Record machine. When that setting is unset or empty, the factory is off and the **Being built** entry is not shown in the account sheet.

When a path is set but is not absolute, cannot be read, is not a regular file, is over 256 KB, is not valid JSON or has the wrong shape, the **Being built** entry stays in the account sheet with the line **There is a problem with the factory file**. Opening it shows the problem words the server gave and what to check: that `AGNTI_FACTORY_FILE` is an absolute path to a readable factory status file under 256 KB holding valid JSON.

If the request to the server fails, the account sheet shows an error with **Try again** instead of the entry.

## The status file

The file holds one JSON object:

```json
{
  "updatedAt": "2026-12-18T19:30:00Z",
  "loop": "running",
  "today": { "passed": 12, "failed": 3 },
  "tasks": [
    { "id": "T22-01", "title": "Chat keeps its conversation", "state": "waiting" }
  ]
}
```

- `updatedAt` is a date and time the server can read.
- `loop` is `running`, `paused` or `stopped`.
- `today.passed` and `today.failed` are whole numbers of zero or more.
- `tasks` is a list of at most 200 tasks. Each task has an `id` that is text and not empty, a `title` of at most 120 characters, and a `state` of `waiting`, `running`, `passed`, `failed` or `held`.

Any other fields are dropped. The server never returns the file's path or its contents on error. See [The factory status file](/run/factory-file/) for how the file is checked and copied.

## Where this is in the code

- `apps/server/src/factory/status.ts` reads and checks the status file for `GET /api/factory`.
- `apps/web/src/factory-api.ts` reads `GET /api/factory`.
- `apps/web/src/factory-model.ts` holds the words, the date line, the counts, the task grouping and the sheet's states.
- `apps/web/src/factory.tsx` shows the read-only **Being built** sheet.
- `apps/web/src/App.tsx` shows the **Being built** entry in the account sheet.

*Checked against the code on the 23rd of December 2026.*
