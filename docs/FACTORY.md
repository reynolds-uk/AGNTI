# The factory contract

A factory is a program that builds software from a list of tasks, by itself, such as a loop that gives one task after another to an AI. AGNTI can show what one is doing, give it a task, and let you read each change it made. You need none of this for [Build software](guide/building.md), which is a part of AGNTI itself.

AGNTI and a factory talk through plain files in one shared folder on the computer AGNTI runs on. Either side can be replaced as long as it reads and writes these files. This is version 1 of the contract.

There are four things: tasks in, status out, changes out and marks in. The server writes tasks into the inbox, keeps the marks file there and reads the status file. It never runs factory code, never connects to the factory over the network and never applies a change. When a folder of changes is set (`AGNTI_FACTORY_CHANGES`), it reads one change at a time so a person can review it; it never writes there. The factory reads tasks, writes changes and has its status file built by the tool `tools/factory-status.mjs`. A person, or a script of theirs, copies files between computers.

## Tasks in

**Who writes it.** The server, through `POST /api/factory/tasks`, and the hold and release routes. **Who reads it.** The factory, and the server's list route. A `HOLD-` prefix on the name holds a task: the factory skips it, and the server renames it rather than deleting it.

Task files live in the folder named by `AGNTI_FACTORY_INBOX`, which must be an absolute real folder (not a link) owned by the server's user. A task file's name is `TA-<yyyymmdd>-<3 digits>-<slug>.md`: a real calendar date, three digits, and a slug of lower-case letters and digits with single dashes between them. A held file is `HOLD-TA-<yyyymmdd>-<3 digits>-<slug>.md`. Nothing is ever deleted.

The file has this shape, written exclusively with mode 644 so an existing file is never overwritten:

````markdown
# TA-20261225-001: Add a task

Write one task file into the inbox.

1. The task list shows the task.
2. Holding the task moves it aside.

**May touch:** `apps/server/src/factory/inbox.ts`, `docs/FACTORY.md`

**Done when:**
```
node --test apps/server/test/factory-inbox.test.ts
node tools/docs-links.mjs --strict
```
````

The first line names the task (`TA-<yyyymmdd>-<3 digits>`) and its title. A task must have the two marked lines: `**May touch:**`, with each path in backticks separated by commas and ` (new)` after a path that does not exist yet, and `**Done when:**`, followed by a fenced block with one shell line per line. Each Done-when line is one of `node --test <paths>`, `node tools/<name>.mjs [flags]`, `test -f <path>` or `grep -q <quoted words> <path>`, with no `;`, `|`, `&`, `>`, `<`, `$`, backtick or newline.

Limits: at least 1 Done looks like line, May touch path and Done-when line; at most 1,000 Done looks like lines, 30 paths in `**May touch:**`, 8 lines in `**Done when:**` and 6,000 characters in all. The inbox holds at most 20 waiting task files; held files do not count. There are at most 999 task numbers per day.

**Never in it.** No secrets or keys. A path in `**May touch:**` is relative, uses only letters, digits, `.`, `_`, `-`, `/` and `*`, has no leading or trailing spaces, and never starts with a slash, contains `..`, a backtick or a newline. Titles, goals and Done looks like lines are one line each, not empty, and hold no two stars together and no backtick. Closed places are refused: `apps/helper`, `apps/gateway`, `packages/isolation`, `packages/engines`, `apps/server/src/jobs`, `apps/server/src/auth`, `apps/server/src/http/sessions.ts`, `tools/checks`, `package.json`, `packs` outside `packs/sample`, `apps/web/src/ui.tsx`, and any file named `overlays.tsx` or `tokens.css`.

**What a reader ignores.** Entries whose names do not match the pattern, symlinks and folders. The server lists the rest in name order, takes the title from the first line after `# <id>:` and falls back to the first line.

## Status out

**Who writes it.** The factory side, with the tool `tools/factory-status.mjs` building one JSON file from the factory's ledger and task files:

```
node tools/factory-status.mjs --ledger <ledger file> --tasks <tasks folder> --out <file> [--loop running|paused|stopped] [--usage <usage file>] [--patches <folder> --chain <file>]
```

**Who reads it.** The server, on each request to `GET /api/factory`, when `AGNTI_FACTORY_FILE` names its absolute path (or for a factory folder's `factory-status.json` under `AGNTI_FACTORIES`). The tool writes through a temporary file in the same folder and renames it into place, so a reader never sees a half-written file. The server never writes it.

The file is a regular file (not a link) of at most 256 KB (262,144 bytes) holding valid UTF-8 JSON. `updatedAt`, `loop`, `today` and `tasks` are required; the rest are optional. A good file answers `{ "on": true, "status": { … } }` with only the fields below. A missing, unreadable or oversized file, invalid UTF-8 or JSON, or a wrong required shape answers `{ "on": true, "problem": "<plain words>" }`. The reply never contains the file's path or content. When the setting is unset or empty and no factory folder is set up, the route answers `{ "on": false }`.

| Field | Required | Shape and cap |
|---|---|---|
| `updatedAt` | yes | Date-time text of at most 40 characters: `YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS` with an optional decimal fraction, then `Z` or `±HH:MM`; a real calendar date and time. |
| `loop` | yes | One of `running`, `paused`, `stopped`. |
| `today` | yes | Object with `passed` and `failed`, whole numbers from 0. |
| `tasks` | yes | List of at most 200. Each has `id` (text, not empty or only spaces), `title` (text of at most 120 characters, may be empty) and `state` (one of `waiting`, `running`, `passed`, `failed`, `held`). |
| `running` | no | List of at most 16. Each has `lane` (whole number 1 to 16), `task` (text, not empty or only spaces, of at most 160 characters) and `seconds` (whole number from 0 to 2,592,000, 30 days). |
| `queue` | no | Object with `tasks` (list of at most 50 `{ id, title }`, `id` text, not empty or only spaces, of at most 160 characters, `title` text of at most 120 characters, may be empty) and `rest` (whole number from 0). |
| `recent` | no | List of at most 30. Each has `task` (text, not empty or only spaces, of at most 160 characters), `passed` (`true` or `false`) and `when` (text of at most 40 characters). A failure also has `reason` (text of at most 160 characters). |
| `held` | no | List of at most 200 `{ id, title }` in the same shape as `queue.tasks`. |
| `heatStopsToday` | no | Whole number from 0. |
| `usage` | no | Object with `week` and `month`, numbers from 0 to 100. |
| `waiting` | no | Object with `total`, `files`, `added` and `removed` (whole numbers from 0) and `changes` (list of at most 400). Each change has `task` (text, not empty or only spaces, of at most 160 characters), `at` (text, not empty or only spaces, of at most 40), `files`, `added` and `removed` (whole numbers from 0), `paths` (at most 8 relative paths, each at most 200 characters, no control characters, no leading or trailing spaces, not absolute and without `..`) and `closed` (`true` or `false`). |
| `idleSince` | no | Time text of at most 40 characters: a date-time as for `updatedAt`, or a clock time `HH:MM` (or `H:MM`) with an optional `:SS`, and no surrounding spaces. A value that is not a readable time is dropped; text over 40 characters makes the whole file's shape wrong. |
| `needsYou` | no | List of at most 30. Each has `task` (letters, digits, dots, dashes and underscores, 1 to 120 characters, not `.` or `..`), `reason` (one of `failed-every-try`, `refused-when-joined`, `stopped-by-the-time-limit` or `held`) and `at` (time text as for `idleSince`). A bad entry is dropped on its own; more than 30 entries drops the field. |
| `passesAllTime` | no | Whole number from 0. |

**Never in it.** No secrets or keys, no absolute path or `..` in `waiting.paths`, and no diff text: the tool writes only counts, task ids, times, titles, relative paths, reasons and percentages. It never writes model names, token counts or run folders, and it cuts any path under a home folder in a failure reason to its last two parts.

**What a reader ignores.** Any field it does not know is dropped and never reported. A malformed optional field is dropped on its own and the rest of the status is still reported; the one exception is `idleSince` text over 40 characters, which makes the whole file's shape wrong. An older file without the optional fields still reads.

A whole file looks like this:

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

## Changes out

**Who writes it.** The factory, which writes a folder of diffs and an order file. **Who reads it.** The tool `tools/factory-status.mjs`, when given both `--patches <folder>` and `--chain <file>`, counts them into `waiting`; a person reads and applies them. The server reads one `<task>.diff` at a time for the review screen (`GET /api/factory/changes/<task>`: the name starts with a letter or digit and is letters, digits and hyphens only, at most 81 characters; a link is refused; at most 512 KB is read; without `AGNTI_FACTORY_CHANGES` it answers 409, "Reviewing changes is not set up."). AGNTI never applies a diff.

The folder holds one `<task>.diff` per passed task, in unified diff form (file headers such as `---` and `+++`, then hunks). The order file has one line per change in the order the changes build on each other, like `20:03 chain + <task> (<short id>, full check passed)`. Only lines shaped `<time> chain + <task>` count, with `<task>` starting with a letter or digit and holding letters, digits, `.`, `_` or `-`; a chain entry whose diff file is missing or unreadable is skipped. A rename counts as one file, and a binary file as one file with no lines.

For each counted diff the tool writes one entry in `waiting`: it counts the files, added lines and removed lines, keeps the first eight relative paths, and marks `closed` when a changed path is under `apps/helper`, `apps/gateway`, `packages/isolation`, `packages/engines`, `apps/server/src/jobs`, `apps/server/src/auth`, `tools/checks`, or is `package.json`. `waiting.total` counts the chain entries that had a diff, and `waiting.changes` keeps the newest 400 in chain order.

**Never in it.** No secrets or keys. Paths in the status file are relative: the tool strips leading slashes, drive letters and home folders, and no diff text ever reaches the status file. AGNTI writes nothing into the diff files.

**What a reader ignores.** Chain lines that do not match the shape, chain entries with no diff file, and diff lines outside a hunk that are not file headers (they add no counts).

## Marks in

A person reading a waiting change can put one of three marks on it, with a short note. The server keeps them in one file in the inbox folder, `review-marks.json`, for the factory side to read; the factory never writes it.

```json
{
  "version": 1,
  "marks": {
    "T90-01-notes": { "mark": "looks-right", "note": "", "at": "2026-12-26T21:30:00.000Z" }
  }
}
```

- `mark` is `looks-right`, `set-aside`, `needs-a-reader`, or `null` when only a note is kept. `note` is at most 500 characters. `at` is the server's own time when the mark was last set.
- The names are task names as in **Changes out**, sorted, so the same marks always give the same file. A mark can only be put on a change that is in the changes folder at that moment, under its exact name.
- The file is written whole under a temporary name and then renamed, so a reader never sees half of it. At most 1,000 marks are kept; the oldest makes room for a new one.
- A mark is advice to whoever applies changes. Nothing in AGNTI applies, holds or deletes a change because of one.
- Routes, signed in only: `PUT /api/factory/changes/<task>/mark` with `{ "mark": …, "note": … }` keeps, changes or clears a mark (a `null` mark with an empty note clears it); `GET /api/factory/changes` lists every mark; `GET /api/factory/changes/<task>` carries that change's `mark`, `note` and `markedAt`.
- Reading a change and listing marks need `AGNTI_FACTORY_CHANGES`; without it the routes answer 409, "Reviewing changes is not set up." Keeping a mark also needs `AGNTI_FACTORY_INBOX`. Without a usable inbox the `PUT` answers 409, "Keeping marks is not set up.", while a change still reads with a null mark and the marks list answers `{ "kept": false, "marks": [] }`. If `review-marks.json` is not a plain file of at most 3,513,024 bytes or not exactly what the server writes (another shape or a link), the server leaves it alone and the `PUT` answers 409, "The marks file cannot be read. Nothing was changed."

The tool `tools/factory-marks.mjs --dir <shared folder> [--only looks-right] [--json]` lists the waiting changes in `changes/order.txt` order with their marks in plain words and their notes, grouped under **Looks right**, **Not marked** and **Set aside or needs a reader**, counts each group on the last line, and counts marks for changes no longer waiting in one line. It reads `tasks/review-marks.json` in the shared folder, never follows a link, reads at most 512 KB of it, writes and applies nothing, and if the marks file is not exactly the shape above it prints one line and exits 1 rather than guessing. `--only looks-right` prints just those task names, one a line, in order, `--json` gives the same as data, and `--help` prints how to use it.

The conformance tool `tools/factory-conformance.mjs` checks `tasks/review-marks.json` when it is there: its shape, a plain file of at most 512 KB, and notes any mark whose change is no longer in the changes folder.

## More than one factory

One server can speak to several factories at once: a second machine, a virtual machine, a cloud runner, or another tool that keeps this contract. Each factory is one folder that holds the contract's parts in fixed places, and one setting, `AGNTI_FACTORIES`, names the folder that holds those folders:

```
<AGNTI_FACTORIES>/
  desk-two/
    factory-status.json    status out
    inbox/                 tasks in, and review-marks.json
    changes/               changes out: <task>.diff and order.txt
  cloud-runner/
    …
```

- A factory's name is its folder's name: small letters, digits and hyphens, at most 41 characters, not starting with a hyphen. A link, a file, or a folder with any other kind of name is passed over. At most 20 factories are listed, in name order; `more` counts the rest.
- `tools/factory-reference.mjs --dir <folder>` runs one factory and `tools/factory-conformance.mjs --dir <folder>` checks one; both read task files from a `tasks/` folder inside that folder, while the server keeps a factory's task files in `inbox/`.
- `node tools/factory-conformance.mjs --all <factories folder> [--json]` checks each factory folder in name order under its own heading, notes the links, files, badly named folders and folders beyond the twentieth that the server passes over, ends with one line counting the sound ones and the ones with faults, exits 1 if any has a fault, gives the same as data with `--json`, never follows a link and only reads.
- The factory set by `AGNTI_FACTORY_FILE`, `AGNTI_FACTORY_INBOX` and `AGNTI_FACTORY_CHANGES` is still there. Its name is `factory` and it is always first. While any of those three is set, a folder named `factory` inside the factories folder gives way to it.
- `GET /api/factories`, signed in only, lists every factory: `{ "factories": [{ "name": …, "on": true, "loop": …, "updatedAt": …, "running": …, "waiting": …, "needsYou": … }], "more": 0, "problem": null }`. A factory with no status file has `on: false`; a factory whose status file cannot be read has `on: true` and `problem` in place of the numbers. `problem` at the top says, in plain words, why the factories folder itself could not be used.
- Every factory route takes `?factory=<name>`: `GET /api/factory`, the task routes, the change routes and the mark route. The name is checked against the rule and looked up in the list before any path is used; a name that is not listed answers 404, "no such factory". **With no name a route speaks to the first factory, exactly as it did when there was only one.**
- Each factory's inbox is checked as the single inbox is: a real folder, not a link, owned by the server's user. Everything else about tasks, status, changes and marks is as written above, for each factory on its own.
- The factories folder itself should be writable only by whoever runs the server: anyone who can make a folder there adds a factory to the list.

- Phone notices watch every connected factory, including one added to the factories folder while the server runs: it is watched from its next reading, with no restart. A notice names a kind only, **The factory has run out of work** or **The factory needs you**; it never names which factory, a task or a count, and a tap opens the Factory, where the person sees which one. The same news from two factories at one reading makes one notice. A factory's first reading after it appears, or after the server starts, is a starting point: old news is not repeated. Quiet hours and the one switch in Settings, **When the factory needs you**, apply to every factory alike.

In the app, the Factory sheet chooses between factories when there are two or more.

## A reference factory

`tools/factory-reference.mjs` is a small second factory that keeps the same contract, so anyone can see how little a factory has to do and swap their own in:

```
node tools/factory-reference.mjs --dir <shared folder> --repo <path to a git repository> --run '<command>'
```

For each task file that is not held and not already passed, it makes a temporary clone of the repository under the system temp folder, runs the command there with the task file's path in `AGNTI_TASK_FILE`, and removes the clone. When the command exits 0 and changes something, it writes `<dir>/changes/<task>.diff` from `git diff`, adds the task to `<dir>/changes/order.txt` and rewrites `<dir>/factory-status.json` in the shape the server reads. A failed command or a task file missing its `**May touch:**` or `**Done when:**` line gets no diff and a failed status entry. It never pushes, never changes the repository it was given, never follows a path outside the shared folder, and its folder passes `node tools/factory-conformance.mjs --dir <folder>`.

## Swapping a factory

1. Give the new factory the shared folder, or another folder, and have it read tasks in the shape above and write status and changes in the shapes above, or feed its ledger, task files, patches and order file to `tools/factory-status.mjs`.
2. Set `AGNTI_FACTORY_FILE` in the settings file to the absolute path of the new status file, or leave it empty to turn the status read off.
3. Set `AGNTI_FACTORY_INBOX` in the same file to the absolute path of the folder the new factory collects tasks from: an existing real folder (not a link) owned by the server's user.
4. If the new factory writes different files or lines, change the tool or the reader code first; the code understands only Contract 1.
5. Stop the old factory's loop so it stops updating the status file and writing changes. Leave its task files in place, since nothing is deleted.
6. Restart AGNTI, open `GET /api/factory` or the Factory screen and check it answers with a status rather than a problem, then queue one task and check that a `TA-...md` file appears in the inbox.

## Not yet

- Pass or hold fields on a waiting change: any other field in a `waiting.changes` entry is dropped; its only yes-or-no field is `closed`, which the tool sets from the changed paths.
- Applying changes: AGNTI does not apply `<task>.diff` files or edit task files; a person applies them in chain order.
- Contacting the factory: nothing is sent over the network; files are copied by a person or a script of theirs.
