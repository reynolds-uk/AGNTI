---
title: The factory status file
description: What the factory status file holds, how the Record machine reads it, and how the desk copies it.
sidebar:
  order: 6
---

The factory status file is a JSON file on the Record machine that shows what the factory loop is building today. The server only reads it. Setting `AGNTI_FACTORY_FILE` to its absolute path turns the feature on; leaving the setting unset or empty leaves it off.

The workshop machine never connects to the Record machine and never sends this file. The desk copies it into a folder on the Record machine, and the server reads it there. The file is never written by the server.

## Settings

| Setting | Type | Default | Required | What it does |
|---|---|---|---|---|
| `AGNTI_FACTORY_FILE` | absolute file path | empty (off) | No | Absolute path of the factory status file, read on each request. |

The full list of server settings is on [Configuration](/run/configuration/).

## What the route answers

`GET /api/factory` is behind sign-in like every other `/api/` route.

- When the setting is unset or empty, it answers `{ "on": false }`.
- When the setting is set, it reads the file on each request. A good file answers `{ "on": true, "status": { … } }` with only the fields described below.
- A path that is not absolute, a missing file, a path that is not a regular file, a file over 256 KB, invalid UTF-8 or JSON, or a wrong shape answers `{ "on": true, "problem": "<plain words>" }`. The reply never includes the file's content or path.

The path never appears in a reply or a log.

## The shape of the file

The file is a JSON object with four fields:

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

| Field | Type | What it holds |
|---|---|---|
| `updatedAt` | date and time text | When the desk last updated the file: a date and time the server can read, such as `2026-12-18T19:30:00Z`. The server accepts `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS` (optionally with a decimal fraction) followed by `Z` or `±HH:MM`, and refuses an impossible calendar date. |
| `loop` | one of `running`, `paused`, `stopped` | What the factory loop is doing. |
| `today.passed` | whole number from 0 | How many tasks passed today. |
| `today.failed` | whole number from 0 | How many tasks failed today. |
| `tasks` | list of at most 200 tasks | The tasks the factory is showing. Each task has an `id` (text that is not empty and not only spaces), a `title` (text of at most 120 characters, which may be empty) and a `state` (one of `waiting`, `running`, `passed`, `failed`, `held`). |

Any other fields in the file are dropped: the route never reports them.

## How the desk copies it

The desk copies the JSON file onto the Record machine. It must land at exactly the absolute path named by `AGNTI_FACTORY_FILE`.

The server reads the file on each request, so a half-written file would be reported as a problem. To avoid that, copy the new file into the same folder under another name and rename it over the target path in one step. The file must stay at or under 256 KB and must be readable by the Record service.

## Writing the file from the desk

The desk builds the file from the loop's ledger and the tasks folder with:

```
node tools/factory-status.mjs --ledger <ledger file> --tasks <tasks folder> --out <file> [--loop running|paused|stopped]
```

`--ledger`, `--tasks` and `--out` are required. `--loop` defaults to `stopped`.

The ledger has a header line, then one `time|task|model|result|model seconds|tokens|reason|run folder` line per run. In the result column, `PASS` marks a task passed, `FAIL`, `ERROR` or `SKIPPED` marks it failed, and `RUNNING` marks it running; lines with any other result are ignored. A `PASS` line always wins, otherwise the last line for a task wins. A task file named `HOLD-...` with no ledger result is held, and any other task with no ledger result is waiting. The tool cuts a task's title to its first 120 characters and keeps the last 200 tasks when the folder holds more. The tool only reads the ledger and the task files, opens no network connection, and writes just the fields in the shape above; paths, model names, token counts, reasons and run folders never reach the output.

The output is written through a temporary file in the same folder and renamed into place, so a reader never sees half a file. If a required option is missing, `--loop` is not `running`, `paused` or `stopped`, the ledger or tasks folder cannot be read, or the output cannot be written, it prints a plain message on stderr, exits 1 and writes nothing.

The app screen that shows this status is [Being built](/use/factory/).

*Checked against the code on the 19th of December 2026.*
