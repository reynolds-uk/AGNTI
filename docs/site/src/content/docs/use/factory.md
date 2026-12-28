---
title: Being built
description: What the factory is building, read-only, from the account sheet
sidebar:
  order: 7
---

The factory writes a small status file of what it is building. When that file is set on the Record machine, the account sheet shows a **Being built** entry. Opening it shows the factory's latest status, read-only.

## What the sheet shows

The **Being built** sheet is opened from the account sheet: the person button on a phone, or **Account** in the side bar on a desk. It shows:

- when the status was last updated, through the app's date words; if the update is over a day old, it also says **over a day old**;
- the loop's state: running, paused or stopped;
- today's counts of tasks that passed and failed;
- the tasks grouped by state, with **Running** first, then **Waiting**, **Failed**, **Held** and **Passed**. Each task shows its title, its id and a status pill.

The sheet has nothing to change the factory. While the status loads it shows a skeleton, and if it cannot load it shows an error with **Try again**.

## When the factory is off or has a problem

The server reads the file whose path is in `AGNTI_FACTORY_FILE` on the Record machine. When that setting is empty, the factory is off and the **Being built** entry is not shown in the account sheet.

When a path is set but the file cannot be read, is over 256 KB, is not valid JSON or has the wrong shape, the **Being built** entry stays in the account sheet. Opening it shows the problem words the server gave and what to check: that `AGNTI_FACTORY_FILE` is an absolute path to a readable factory status file under 256 KB holding valid JSON.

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
- `tasks` is a list of at most 200 tasks. Each task has an id, a title of at most 120 characters, and a state of `waiting`, `running`, `passed`, `failed` or `held`.

The contents of the status file are copied outside this repository. The server never returns the file's path or its contents on error.

## Where this is in the code

- `apps/server/src/factory/status.ts` reads and checks the status file for `GET /api/factory`.
- `apps/web/src/factory-api.ts` reads `GET /api/factory`.
- `apps/web/src/factory-model.ts` holds the words, the date line, the counts and the task grouping.
- `apps/web/src/factory.tsx` shows the read-only **Being built** sheet.
- `apps/web/src/App.tsx` shows the **Being built** entry in the account sheet.

<!-- checked against the code: 18th December -->
