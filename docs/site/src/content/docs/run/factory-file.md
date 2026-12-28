---
title: The factory status file
description: What the factory status file holds, how the Record machine reads it, and how the desk copies it.
sidebar:
  order: 6
---

The factory status file is a JSON file on the Record machine that shows what the factory loop is building today and what a person needs to run it: the running lanes, the queue, recent results, held tasks, heat stops, usage and the all-time pass count. The server only reads it. Setting `AGNTI_FACTORY_FILE` to its absolute path turns the feature on; leaving the setting unset or empty leaves it off.

The workshop machine never connects to the Record machine and never sends this file. The desk copies it into a folder on the Record machine, and the server reads it there. The file is never written by the server.

## Settings

| Setting | Type | Default | Required | What it does |
|---|---|---|---|---|
| `AGNTI_FACTORY_FILE` | absolute file path | empty (off) | No | Absolute path of the factory status file, read on each request. |

The full list of server settings is on [Configuration](/run/configuration/).

## What the route answers

`GET /api/factory` is behind sign-in.

- When the setting is unset or empty, it answers `{ "on": false }`.
- When the setting is set, it reads the file on each request. A good file answers `{ "on": true, "status": { … } }` with only the fields described below.
- A path that is not absolute, a missing file, a path that is not a regular file, a file over 256 KB, invalid UTF-8 or JSON, or a wrong shape answers `{ "on": true, "problem": "<plain words>" }`. The reply never includes the file's content or path.

The path never appears in a reply or a log.

## The shape of the file

The file is a JSON object with these fields. `updatedAt`, `loop`, `today` and `tasks` are required; the rest may be absent in an older file and are optional for an older reader.

```json
{
  "updatedAt": "2026-12-18T19:30:00Z",
  "loop": "running",
  "today": { "passed": 12, "failed": 3 },
  "tasks": [
    { "id": "T22-01", "title": "Chat keeps its conversation", "state": "waiting" }
  ],
  "running": [
    { "lane": 1, "task": "T22-07", "seconds": 185 }
  ],
  "queue": {
    "tasks": [
      { "id": "T22-08", "title": "Reads a factory file" }
    ],
    "rest": 0
  },
  "recent": [
    { "task": "T22-06", "passed": true, "when": "2026-12-18T19:10:00Z" },
    { "task": "T22-07", "passed": false, "when": "2026-12-18T19:20:00Z", "reason": "Tests failed in server/status.test.ts" }
  ],
  "held": [
    { "id": "T22-05", "title": "Do later" }
  ],
  "heatStopsToday": 1,
  "usage": { "week": 42, "month": 17 },
  "passesAllTime": 120
}
```

| Field | Type | What it holds |
|---|---|---|
| `updatedAt` | date and time text | When the desk last updated the file: a date and time the server can read, such as `2026-12-18T19:30:00Z`. The server accepts `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS` (optionally with a decimal fraction) followed by `Z` or `±HH:MM`, and refuses an impossible calendar date. |
| `loop` | one of `running`, `paused`, `stopped` | What the factory loop is doing. |
| `today.passed` | whole number from 0 | How many tasks passed today. |
| `today.failed` | whole number from 0 | How many tasks failed today. |
| `tasks` | list of at most 200 tasks | The tasks the factory is showing. Each task has an `id` (text that is not empty and not only spaces), a `title` (text of at most 120 characters, which may be empty) and a `state` (one of `waiting`, `running`, `passed`, `failed`, `held`). |
| `running` | list of at most 16 lanes | What is running now, one entry per lane in ledger order. Each has `lane` (a whole number from 1), `task` (the task id, text of at most 160 characters) and `seconds` (how long it has been running: a whole number from 0 up to 30 days, 2592000). |
| `queue` | object | Tasks waiting, in the order they will run. `tasks` is a list of at most 50 entries, each with `id` and `title`, and `rest` is a whole number from 0 counting the waiting tasks left out of the list. |
| `recent` | list of at most 30 results | The last tried results in ledger order. Each has `task` (the task id), `passed` (`true` or `false`) and `when` (the ledger's time text, at most 40 characters). A failure also has `reason`: one plain reason of at most 160 characters, with any path under a home folder cut to its last two parts. |
| `held` | list of at most 200 entries | Task files whose names start `HOLD-`. Each entry has `id` and `title`. |
| `heatStopsToday` | whole number from 0 | How many `HEAT` lines today's ledger holds. |
| `usage` | object, optional | Percent of the week and of the month, each a number from 0 to 100, read from the last line of the file given with `--usage`. |
| `passesAllTime` | whole number from 0 | How many different tasks have a `PASS` line in the ledger. |

Any other fields in the file are dropped: the route never reports them. A malformed optional field (the wrong type, wrong shape or over its limit) is dropped on its own without failing the whole file; the rest of the status is still reported. An older file without the optional fields still reads and reports just the fields it has.

## How the desk copies it

The desk copies the JSON file onto the Record machine. It must land at exactly the absolute path named by `AGNTI_FACTORY_FILE`.

The server reads the file on each request, so a half-written file would be reported as a problem. To avoid that, copy the new file into the same folder under another name and rename it over the target path in one step. The file must stay at or under 256 KB and must be readable by the Record service.

## Writing the file from the desk

The desk builds the file from the loop's ledger and the tasks folder with:

```
node tools/factory-status.mjs --ledger <ledger file> --tasks <tasks folder> --out <file> [--loop running|paused|stopped] [--usage <usage file>]
```

`--ledger`, `--tasks` and `--out` are required. `--loop` defaults to `stopped`. `--usage` is optional; when it is given, the file must be readable, and its last non-empty line names the week and month percents, for example `week 42% month 17%` or `2026-12-18, 42%, 17%`. If the last line holds no valid percents, the `usage` field is left out.

The ledger has a header line, then one `time|task|model|result|model seconds|tokens|reason|run folder` line per try. In the result column, `PASS` marks a task passed, `FAIL`, `ERROR` or `STOPPED` marks it failed, and `RUNNING` marks it running (as older ledgers used). `HEAT` and `NOT TRIED` are not failures and leave a task's result unchanged; `HEAT` lines today are counted in `heatStopsToday`. A `PASS` line always wins, otherwise the last result line for a task wins. A task file named `HOLD-...` with no ledger result is held, and any other task with no ledger result is waiting. The tool cuts a task's title to its first 120 characters and keeps the last 200 tasks when the folder holds more.

`recent` keeps the last 30 tried results (`PASS`, `FAIL`, `ERROR`, `STOPPED`) in ledger order. A failure's reason comes from the ledger's reason column, is made plain on one line, cut to 160 characters, and any path under a home folder in it is cut to its last two parts. Model names, token counts and run folders never reach the output. `queue` lists waiting tasks in id order, at most 50, with the rest counted. `held` lists the task files named `HOLD-...`. `running` lists at most 16 running lanes in ledger order, with the task id and how long it has been running. `passesAllTime` counts the different tasks with a `PASS` line. The tool only reads the ledger, tasks and optional usage file, opens no network connection, and writes just the fields in the shape above.

The output is written through a temporary file in the same folder and renamed into place, so a reader never sees half a file. If a required option is missing, `--loop` is not `running`, `paused` or `stopped`, the ledger, tasks folder or the usage file given with `--usage` cannot be read, or the output cannot be written, it prints a plain message on stderr, exits 1 and writes nothing.

The app screen that shows this status is [Being built](/use/factory/).

*Checked against the code on the 25th of December 2026.*
