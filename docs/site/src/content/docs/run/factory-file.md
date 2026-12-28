---
title: The factory status file
description: What the factory status file holds, how the Record machine reads it, and how the desk copies it.
sidebar:
  order: 6
---

The factory status file is a JSON file on the Record machine that shows what the factory loop is building today and what a person needs to run it: the running lanes, the queue, recent results, held tasks, heat stops, usage, the changes waiting to be applied, what needs a person, since when it has been idle, and the all-time pass count. The server only reads it. Setting `AGNTI_FACTORY_FILE` to its absolute path turns the feature on; leaving the setting unset or empty leaves it off. A factory folder under `AGNTI_FACTORIES` has its own status file; see [Connect another factory](/run/another-factory/).

The workshop machine never connects to the Record machine and never sends this file. The desk copies it into a folder on the Record machine, and the server reads it there. The file is never written by the server.

Both sides follow one plain-file contract, written down on [The factory contract](/build/factory-contract/).

## Settings

| Setting | Type | Default | Required | What it does |
|---|---|---|---|---|
| `AGNTI_FACTORY_FILE` | absolute file path | empty (off) | No | Absolute path of the factory status file, read on each request. |
| `AGNTI_FACTORY_INBOX` | absolute folder path | empty (queuing off) | No | Folder where tasks queued for the factory wait to be collected. The marks put on waiting changes are kept here in `review-marks.json`. |
| `AGNTI_FACTORY_CHANGES` | absolute folder path | empty (reviewing off) | No | Folder of changes waiting to be applied, one `<task>.diff` each, read so a person can review and mark them. |

The full list of server settings is on [Configuration](/run/configuration/).

## What the route answers

`GET /api/factory` is behind sign-in.

- When the setting is unset or empty and no factory folder is set up, it answers `{ "on": false }`.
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
  "waiting": {
    "total": 2,
    "files": 3,
    "added": 70,
    "removed": 12,
    "changes": [
      {
        "task": "T22-07",
        "at": "19:10",
        "files": 1,
        "added": 40,
        "removed": 2,
        "paths": ["apps/server/src/factory/status.ts"],
        "closed": false
      }
    ]
  },
  "needsYou": [
    { "task": "T22-05", "reason": "held", "at": "2026-12-18T19:30:00Z" }
  ],
  "passesAllTime": 120
}
```

| Field | Type | What it holds |
|---|---|---|
| `updatedAt` | date and time text | When the desk last updated the file: a date and time the server can read, such as `2026-12-18T19:30:00Z`. The server accepts text of at most 40 characters in the form `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS` (optionally with a decimal fraction) followed by `Z` or `±HH:MM`, and refuses an impossible calendar date. |
| `loop` | one of `running`, `paused`, `stopped` | What the factory loop is doing. |
| `today.passed` | whole number from 0 | How many tasks the file counts as passed today. |
| `today.failed` | whole number from 0 | How many tasks the file counts as failed today. |
| `tasks` | list of at most 200 tasks | The tasks the factory is showing. Each task has an `id` (text that is not empty and not only spaces, of at most 160 characters), a `title` (text of at most 120 characters, which may be empty) and a `state` (one of `waiting`, `running`, `passed`, `failed`, `held`). |
| `running` | list of at most 16 lanes | What is running now, one entry per lane in ledger order. Each has `lane` (a whole number from 1 to 16), `task` (the task id, text that is not empty or only spaces, of at most 160 characters) and `seconds` (how long it has been running: a whole number from 0 up to 30 days, 2592000). |
| `queue` | object | Tasks waiting, in the order given. `tasks` is a list of at most 50 entries, each with `id` (text that is not empty or only spaces, of at most 160 characters) and `title` (text of at most 120 characters, which may be empty), and `rest` is a whole number from 0 counting the waiting tasks left out of the list. |
| `recent` | list of at most 30 results | The last tried results in ledger order. Each has `task` (text that is not empty or only spaces, at most 160 characters), `passed` (`true` or `false`) and `when` (text of at most 40 characters). A failure also has `reason`: text of at most 160 characters, with any path under a home folder cut to its last two parts by the tool. |
| `held` | list of at most 200 entries | Held tasks. Each entry has `id` and `title` in the same shape as `queue.tasks`. |
| `heatStopsToday` | whole number from 0 | How many `HEAT` lines today's ledger holds. |
| `usage` | object, optional | Percent of the week and of the month, each a number from 0 to 100, read from the last line of the file given with `--usage`. |
| `waiting` | object, optional | Patches waiting to be applied, written only when the tool is given both `--patches` and `--chain`. `total`, `files`, `added` and `removed` are whole numbers from 0; `total` counts all waiting changes, and `files`, `added` and `removed` are their totals. `changes` is a list of at most 400 changes, in chain order; one bad entry or more than 400 drops the whole field. Each has `task` (text that is not empty or only spaces, at most 160 characters), `at` (text that is not empty or only spaces, at most 40 characters), `files`, `added`, `removed` (whole numbers from 0), `paths` (at most eight relative paths, each of 1 to 200 characters, not starting with `/`, a backslash or a drive letter, with no `..` part, control characters or leading or trailing spaces) and `closed` (`true` or `false`; `true` when a path is under `apps/helper`, `apps/gateway`, `packages/isolation`, `packages/engines`, `apps/server/src/jobs`, `apps/server/src/auth` or `tools/checks`, or is `package.json`). |
| `idleSince` | time text, optional | The ledger time of the last counted result, written only when nothing is running and no task is waiting to run. A timestamp in the `updatedAt` form above (at most 40 characters), or a clock time `HH:MM` or `HH:MM:SS` with no surrounding spaces, such as `2026-12-18T19:30:00Z` or `21:07`. A value that is not a readable time is dropped, but text over 40 characters fails the whole file. |
| `needsYou` | list of at most 30 entries, optional | Tasks that will not run again by themselves, newest first. Each has `task` (a plain file-safe name of letters, digits, dots, dashes and underscores, at most 120 characters, not `.` or `..`), `reason` (one of `failed-every-try`, `refused-when-joined`, `stopped-by-the-time-limit` or `held`) and `at` (a timestamp of at most 40 characters or a clock time the server can read). A bad entry is dropped on its own; more than 30 entries drops the whole field. |
| `passesAllTime` | whole number from 0 | How many different tasks have a `PASS` line in the ledger. |

Any other fields in the file are dropped: the route never reports them. A malformed optional field (the wrong type, wrong shape or over its limit) is dropped on its own without failing the whole file. The one exception is `idleSince` text over 40 characters, which fails the whole file. Otherwise the rest of the status is still reported. An older file without the optional fields still reads and reports just the fields it has.

## What needs a person

The tool writes two optional fields that answer whether the factory has run dry and what is waiting for a person:

```json
{
  "idleSince": "2026-12-18T19:30:00Z",
  "needsYou": [
    { "task": "T22-04", "reason": "failed-every-try", "at": "2026-12-18T19:20:00Z" },
    { "task": "T22-05", "reason": "held", "at": "2026-12-18T19:25:00Z" }
  ]
}
```

`idleSince` is the time of the last counted result in the ledger, and is written only when nothing is running and no task is waiting to run; otherwise the field is left out. `needsYou` lists at most 30 tasks newest first, and is left out when none needs a person. A task that passed later is never listed, and a task still waiting or running is not listed. `HEAT` and `NOT TRIED` results are not counted and never make a task need a person. A held task file with no ledger line uses the file's `updatedAt` as its `at`. The reasons are:

- `failed-every-try`: the task's last result on every model it was tried on is a failure, and it has no later pass;
- `refused-when-joined`: it passed alone and was later refused when joined to the others, with no later pass;
- `stopped-by-the-time-limit`: its last result on every model was a stop by the time limit;
- `held`: its task file's name starts `HOLD-`.

Neither field carries a model name, model output or an absolute path. `GET /api/factory` returns each field only when it is present and valid in the file; entries of `needsYou` that fail its checks are dropped without failing the rest of the status.

## How the desk copies it

The desk copies the JSON file onto the Record machine. It must land at exactly the absolute path named by `AGNTI_FACTORY_FILE`.

The server reads the file on each request, so a half-written file would be reported as a problem. To avoid that, copy the new file into the same folder under another name and rename it over the target path in one step. The file must stay at or under 256 KB and must be readable by the Record service.

## Writing the file from the desk

The desk builds the file from the loop's ledger and the tasks folder with:

```
node tools/factory-status.mjs --ledger <ledger file> --tasks <tasks folder> --out <file> [--loop running|paused|stopped] [--usage <usage file>] [--patches <folder> --chain <file>]
```

`--ledger`, `--tasks` and `--out` are required. `--loop` defaults to `stopped`. `--usage` is optional; when it is given, the file must be readable, and its last non-empty line names the week and month percents, for example `week 42% month 17%` or `2026-12-18, 42%, 17%`. Each percent must be from 0 to 100; if the last non-empty line holds no valid pair, the `usage` field is left out. `--patches` and `--chain` are optional; each must be readable when given, and when both are given the file also holds `waiting`.

`--patches` names a folder of `<task>.diff` files, one per passed task. `--chain` names a file whose lines read like `20:03 chain + <task> (<short id>, full check passed)` in the order the changes build on each other; only a line whose first word is followed by `chain + <task>` counts. For each such line whose diff file exists, the tool counts the files, added lines and removed lines from the diff, keeps the first eight relative file paths, marks `closed` when any path is under `apps/helper`, `apps/gateway`, `packages/isolation`, `packages/engines`, `apps/server/src/jobs`, `apps/server/src/auth` or `tools/checks`, or is `package.json`, and keeps the newest 400 changes in `changes` while `total` counts all of them. A rename counts as one file, a binary file as one file with no lines, and a chain line whose diff is missing is skipped. No diff text and no absolute path is ever written to the status file.

The tool reads `.md` files directly in the tasks folder, skipping `README.md` and names starting `_`; it ignores folders and links. A task's `id` is the leading part of its name after removing a `HOLD-` prefix and `.md`: the leading upper-case letters, digits and dashes (`T22-01`, `TA-20261225-001`), or the part before the first dash when there is none. Its title is the first line, with a leading `#` and any text up to the first `:` removed. The tool cuts a title to its first 120 characters and keeps the last 200 tasks when the folder holds more.

The ledger has a header line, then one `time|task|model|result|model seconds|tokens|reason|run folder` line per try. In the result column, `PASS` marks a task passed, `FAIL`, `ERROR`, `STOPPED` or `SKIPPED` marks it failed, and `RUNNING` marks it running (as older ledgers used). `HEAT` and `NOT TRIED` are not failures and leave a task's result unchanged; `HEAT` lines on today's UTC date are counted in `heatStopsToday`. A task that ever has a `PASS` line is passed; otherwise its last counted result line sets running or failed. A task file named `HOLD-...` with no ledger result is held, and any other task with no ledger result is waiting. `today.passed` and `today.failed` count the task files whose state is `passed` or `failed`.

`idleSince` and `needsYou` are built from the same ledger lines. The last counted result line gives `idleSince` when nothing is running and no task is waiting. `needsYou` checks each task's latest result on each model: all failures gives `failed-every-try`, all `STOPPED` gives `stopped-by-the-time-limit`, a `SKIPPED` after an earlier `PASS` with no later pass gives `refused-when-joined`, and a `HOLD-` task file gives `held`. A later `PASS` removes the task from the list; `HEAT`, `NOT TRIED`, waiting and running tasks are never listed. Entries are newest first and capped at 30, and neither field is written when empty.

`recent` keeps the last 30 tried results (`PASS`, `FAIL`, `ERROR`, `STOPPED`, `SKIPPED`) in ledger order. A failure's reason comes from the ledger's reason column, is made plain on one line, cut to 160 characters, and any path under a home folder in it is cut to its last two parts; an empty reason becomes `No reason given`. Model names, token counts and run folders never reach the output. `queue` lists waiting tasks in id order, at most 50, with the rest counted. `held` lists the task files named `HOLD-...`. `running` lists at most 16 running lanes in ledger order, with the task id and how long it has been running. `passesAllTime` counts the different tasks with a `PASS` line. The tool only reads the ledger, tasks and, when given, the usage file, patches folder and chain file; it opens no network connection and writes just the fields in the shape above.

The output is written through a temporary file in the same folder and renamed into place, so a reader never sees half a file. If a required option is missing, `--loop` is not `running`, `paused` or `stopped`, the ledger, tasks folder, usage file, chain file or patches folder cannot be read, or the output cannot be written, it prints a plain message on stderr, exits 1 and writes nothing.

## Marks on waiting changes

A person can mark one waiting change `looks-right`, `set-aside` or `needs-a-reader`, with a note of at most 500 characters. The server keeps the marks in `review-marks.json` inside the folder named by `AGNTI_FACTORY_INBOX`, and never writes them anywhere else. The file is a real regular file (not a link) of at most 512 KB:

```json
{
  "version": 1,
  "marks": {
    "T22-07": { "mark": "looks-right", "note": "", "at": "2026-12-27T09:30:00.000Z" }
  }
}
```

`mark` is one of the three names or `null` when only a note is kept; `note` is text of at most 500 characters, trimmed, with line ends made plain and no control characters other than line ends and tabs; `at` is the server's own time when the mark was last kept. Names are waiting task names, sorted, at most 1,000 marks; when full, the oldest mark is dropped. A `null` mark with an empty note clears the entry. The server writes the whole file under a temporary name and renames it into place. A mark is advice only: nothing applies, holds or deletes a change because of it.

Reading a waiting change and its marks needs `AGNTI_FACTORY_CHANGES`; keeping a mark also needs `AGNTI_FACTORY_INBOX`. Without `AGNTI_FACTORY_CHANGES` the routes answer 409 `Reviewing changes is not set up.` Without a usable `AGNTI_FACTORY_INBOX` folder, `PUT /api/factory/changes/<task>/mark` answers 409 `Keeping marks is not set up.`, while a waiting change still reads with a `null` mark and an empty note. When `review-marks.json` cannot be read (a link, not a plain file, over 512 KB or not the shape above), the put answers 409 `The marks file cannot be read. Nothing was changed.` and leaves the file alone, and the marks list answers `kept: false`. A mark can be put only on a change that is waiting, and a bad mark or note answers 400 with a plain reason.

At a desk, `node tools/factory-marks.mjs --dir <folder>` lists the waiting changes in `changes/order.txt` order with their marks and notes, grouped under **Looks right**, **Not marked** and **Set aside or needs a reader**, and counts marks for changes no longer waiting. `node tools/factory-conformance.mjs --dir <folder>` checks the shared folder, including the marks file when it is present: its shape, that it is a plain file of at most 512 KB, and any mark whose change is no longer in the changes folder.

## Queuing a task for the factory

The Record machine can also write one task file into the factory inbox folder named by `AGNTI_FACTORY_INBOX`. The factory and the Record exchange plain files only: the server reads the status file and writes task files into this folder; it never runs factory code. When `AGNTI_FACTORY_INBOX` is unset or empty and no factory folder is set up, queuing is off and every task route below answers 409 with `The factory inbox is not set up.` The folder must exist, be a real folder rather than a link, and be owned by the server's user; otherwise the same refusal is answered and the reason is written to the server's log. The setting lives in the service's environment file and is not editable in the app.

### Routes

All task routes need sign-in, and the routes that change a task also need the app's same-origin header.

- `POST /api/factory/tasks` takes `{ title, goal, doneLooksLike, mayTouch, doneWhen }` and writes one file named `TA-<yyyymmdd>-<3 digits>-<slug>.md`, exclusively so an existing file is never overwritten, with mode 644. The date is the server's UTC date. The number is the next three digits after the task files already in the inbox for that date. The slug comes from the title. It answers 201 with `{ "task": { name, title, writtenAt, held } }`. The done-list is the request's `doneLooksLike` items as a numbered list, and the goal is one paragraph.
- `GET /api/factory/tasks` lists the inbox's `TA-` task files whose names match the rule below, including ones held under a `HOLD-` name, in name order; links and folders are skipped. Each entry has `name` (the `TA-...md` name), `title`, `writtenAt` and `held`. It answers `{ "tasks": [ … ] }`.
- `POST /api/factory/tasks/<name>/hold` renames `TA-...md` to `HOLD-TA-...md` and answers 200 with `{ "task": { name, title, writtenAt, held: true } }`.
- `POST /api/factory/tasks/<name>/release` renames `HOLD-TA-...md` back to `TA-...md` and answers 200 with `{ "task": { name, title, writtenAt, held: false } }`.

Hold and release, and the task list, accept a name only when it matches `TA-<yyyymmdd>-<3 digits>-<slug>.md` exactly, with a real calendar date and a lower-case slug of letters and digits with single dashes only between them (so it starts and ends with a letter or digit). Holding a held task asks again with 409, releasing a task that is not held answers 409, and a missing task answers 404. Nothing is ever deleted.

### The task file

The written file has exactly this shape, with the request's `title`, `goal`, `doneLooksLike`, `mayTouch` and `doneWhen`:

````markdown
# TA-20261225-001: Add a task

Write one task file into the inbox.

1. The task list shows the task.
2. Holding the task moves it aside.

**May touch:** `apps/server/src/factory/inbox.ts`, `docs/site/src/content/docs/run/factory-file.md`

**Done when:**
```
node --test apps/server/test/factory-inbox.test.ts
node tools/docs-links.mjs --strict
```
````

The first line names the task id (`TA-<yyyymmdd>-<3 digits>`) and its title. Each path in `**May touch:**` is in backticks, separated by commas, and a path that does not exist yet on the Record machine is followed by ` (new)`. The lines under `**Done when:**` are inside a fenced block, one shell line each.

### What is refused

A request writes nothing and answers 400 with a plain reason when:

- a `mayTouch` path is absolute, starts or ends with a space, contains `..`, contains a backtick, a newline or anything outside letters, digits, `.`, `_`, `-`, `/` and `*`;
- a `mayTouch` path is under a closed place: `apps/helper`, `apps/gateway`, `packages/isolation`, `packages/engines`, `apps/server/src/jobs`, `apps/server/src/auth`, `apps/server/src/http/sessions.ts`, `tools/checks`, `package.json`, `packs` outside `packs/sample`, `apps/web/src/ui.tsx`, or a file named `overlays.tsx` or `tokens.css`;
- `title`, `goal` or a `doneLooksLike` line contains two stars together or a backtick;
- a `doneWhen` line is not one of `node --test <paths>`, `node tools/<name>.mjs [flags]`, `test -f <path>` or `grep -q <quoted words> <path>`, or contains `;`, `|`, `&`, `>`, `<`, `$`, a backtick or a newline;
- there are more than 30 paths in `mayTouch`, more than 8 lines in `doneWhen`, more than 1,000 `doneLooksLike` lines, or more than 6,000 characters in all;
- the request holds a field other than `title`, `goal`, `doneLooksLike`, `mayTouch` and `doneWhen`;
- `title`, `goal`, `doneLooksLike`, `mayTouch` or `doneWhen` is missing, empty or not of the expected shape.

When 20 valid waiting task files are already in the inbox (held files and files with other names do not count), a new task is refused with 409 and nothing is written. The inbox keeps at most 999 task numbers per day; when they are used up a new task is refused with 409.

The app screen that shows this status is [Factory](/use/factory/).

*Checked against the code on the 28th of December 2026.*
