---
title: Factory
description: What the factory is building, from the account sheet, and how to queue work for it
sidebar:
  order: 7
---

The factory is what builds AGNTI's own code from tasks. A small status file describes what the factory is building. When `AGNTI_FACTORY_FILE` names that file on the Record machine, or a factory is set up through `AGNTI_FACTORIES`, the account sheet shows a **Factory** entry, and the **Factory** sheet has its own address, `/factory`, which opens it over Today. Opening it shows the factory's latest status, and lets the owner queue a task for the factory inbox. The command palette has **Open the factory** when the factory is set up; with two or more factories it also has one **Factory: <name>** command for each, up to eight, with that factory's one plain line; choosing one remembers that factory on this device and opens `/factory` on it.

One server can speak to several factories through `AGNTI_FACTORIES`; with one factory the Factory sheet is unchanged. With two or more, a picker sits under the sheet's title showing the chosen factory's name and its one plain line; it starts on the first factory in the list or the one remembered on this device, and choosing it opens a list labelled **Factories** with each factory's name and line and a tick on the chosen one. Choosing a factory remembers it on this device and the sheet shows that factory's status, tasks, changes and marks. When the list leaves factories out, a quiet line under it says **1 more factory.** or **3 more factories.**; when the factories folder cannot be used, the problem words are shown there. To connect another factory, see [Connect another factory](/run/another-factory/).

On a desk, the side list also has a quiet **Factory** item after **System** once the app knows a factory is set up, with the factory icon. It opens `/factory` just as the account sheet entry does, and shows as current while the Factory is open. When the factory needs a person, from a failed task or a stopped loop, the item carries a small count and a screen reader hears it. The item is left out while the factory is loading, when no factory is set up, and when the status cannot be read. The phone's bottom bar does not change.

Today also has a **Factory** group with one quiet row. It shows **3 tasks need you** (or **1 task needs you**) when tasks will not run again by themselves, or **The factory has run out of work** with a quiet **Since 11:00** (or the day and time) when it is idle; needing you wins when both apply. It sits after **Due** and before **Coming up** (or before **No date** when there is no **Coming up**), and choosing it opens `/factory`. With one factory, the row is left out when the factory is off or has a problem, when the status cannot be read, when it is working with nothing needing you, when it has stopped, or when Today shows no other lines. With two or more factories, the row speaks for all of them: it names the one that needs you, has stopped or needs a look, for example **desk-two needs you** with **1 task failed**, **desk-two has stopped**, or **desk-two needs a look** with the problem words. When more than one needs a look it says **2 factories need a look** and gives the first one's line. Choosing the row remembers that factory on this device and opens `/factory` on it. When every factory is quiet, the row is left out.

## What the sheet shows

The **Factory** sheet is opened from the account sheet: the person button labelled **Account and theme** on a phone, or **Account** in the side bar on a desk. On a desk it also opens from **Factory** in the side list and from **Open the factory** in the command palette. It reads the status file again by itself while it is open, and goes back to waiting when the page is hidden or offline. Apart from the lead sentence and the **Needs you** group at the top, it shows, from top to bottom:

- one sentence on how the factory is doing, with how old the news is: for example **Working: 2 running, 9 waiting, 190 passed.**, **Idle: nothing is waiting.**, **Stopped.** or **Paused: nothing is waiting.** The freshness line is worked out from the status file's `updatedAt`: **Updated just now** under two minutes, **Updated 14 minutes ago** under an hour, **Updated 3 hours ago** under a day, and **Updated on the 18th** once it is a day old or more. Once the update is older than 60 minutes, the line uses the warning treatment and adds **This may be out of date.** If `updatedAt` is missing, cannot be read, or is more than 5 minutes in the future, the line says **Updated time unknown** with the warning treatment. Today's passed and failed counts, such as **Today: 12 passed, 3 failed**, sit quietly under it;
- **Waiting to be applied**: when the status carries a valid `waiting` field with a count or changes, the first line counts the changes, for example **12 changes waiting: 5 look right, 1 set aside, 6 not read**; when the marks cannot be read it instead says **190 changes touching 1,204 files are waiting to be applied.** or **1 change touching 3 files is waiting to be applied.**, and nothing about marks is shown. Then the changes newest first. Each change shows its task, when, its counts such as **3 files, 40 lines added, 2 removed**, a small badge for its mark (**Looks right**, **Set aside** or **Needs a reader**, or **Note** when only a note is kept; an unmarked change has no badge), and a chevron; choosing the row opens the **Review a change** sheet. A change that touches a closed place carries the words **Needs a reader**. Marks for changes no longer waiting are left out of the badges and counts. If `waiting` is absent or malformed, this group is not shown;
- **Running**: each lane's task and how long it has been running;
- **Waiting**: the queue in the order it will run, followed by tasks sent from this screen that the factory has not collected yet;
- **Recent**: passed and failed results, newest first. A failure shows its one plain reason;
- **Held**: tasks that are held;
- a quiet line of usage for the week and month, and today's heat stops.

Each group is named with its true count. A group with more than eight rows shows the first eight and a **Show all** button; **Waiting to be applied** shows the first twenty instead. When `running`, `queue`, `recent` or `held` is absent from the status file, its rows are left out and the rest of the sheet still works; the **Waiting** and **Held** groups still show any tasks sent from this screen that the status has not collected yet. When `usage` or `heatStopsToday` is absent, the quiet usage line still draws with the other value and the missing one says **Not available yet**; when both are absent the line is left out. When at least one of those fields is missing, one quiet line at the foot of the sheet says **Some details are not in the factory's status file yet.** When the inbox route is not there, the sheet says **Inbox: Not available yet.** and sending is disabled with **The factory inbox: Not available yet.**

## Reading a change

Open a change by choosing its row under **Waiting to be applied**, and the **Review a change** sheet shows its files, each folded open or shut; a small change starts with its files open. Choose a file to show its hunks and changed lines, read the note when the change is too large to show whole, and close the sheet to return to the factory with focus on the same row. The sheet can read a change only when `AGNTI_FACTORY_CHANGES` on the Record machine names the folder of waiting changes, one `<task>.diff` for each change; when that folder is not set it says **Reviewing changes is not set up.** and asks you to set the folder in the configuration file (`AGNTI_FACTORY_CHANGES`). When the change has gone it says **This change is no longer waiting.**

At the foot of the **Review a change** sheet are three marks, **Looks right**, **Set aside** and **Needs a reader**, and an optional note of up to 500 characters that counts its characters from 400. Choosing a mark, choosing it again to clear it, or leaving the note sends the pair to the Record server at `PUT /api/factory/changes/<task>/mark`, which keeps it in `review-marks.json` inside the folder named by `AGNTI_FACTORY_INBOX`; a change with an empty mark and note is cleared. While the mark is sent the marks show **Saving** and are disabled; when it is kept the sheet shows what the server kept, and when it fails the marks go back to what was kept with the server's reason and **Try again**. Opening the sheet shows the mark and note already kept for that change. The Factory sheet reads `GET /api/factory/changes` once when it opens and again when the **Review a change** sheet closes, never on a timer; if the marks cannot be read or are not kept there, the changes still show with their total line and no badges. Offline, the marks and note are disabled with **You're offline**. When the server says keeping marks is not set up, they are disabled and one quiet line says **Marks are not kept here yet.** with `AGNTI_FACTORY_INBOX` in mono type, and the change is still readable. A mark is advice only: nothing applies, holds or deletes a change because of it.

At a desk, `node tools/factory-marks.mjs --dir <folder>` lists the waiting changes in `changes/order.txt` order with their marks and notes, grouped under **Looks right**, **Not marked** and **Set aside or needs a reader**. `node tools/factory-conformance.mjs --dir <folder>` checks the shared folder, including its marks file when it is there.

At the top of the sheet, when `needsYou` holds any valid entries, one sentence counts the tasks that will not run again by themselves, for example **3 tasks will not run again by themselves.** Below it, a **Needs you** group lists up to ten tasks with their reason in plain words (**Failed every try**, **Did not fit with the others**, **Ran out of time** or **Held**) and when, and **Show all** opens the rest. When `needsYou` holds none and `idleSince` is a readable time, that line says **Idle since 05:24. Nothing is waiting.** instead. When neither gives a sentence, the sheet shows neither the sentence nor the group.

While the status loads the sheet shows a three-row skeleton. When there are no tasks, the summary stays and the sheet says **No tasks yet** with **The status file does not list any tasks yet.** and a **Reload** button that reads the status file again.

If the status cannot load, the sheet shows an error with the plain reason and **Try again**. When the device is offline, the sheet says **You're offline** and disabled actions carry that reason. On a phone the sheet leaves room for the safe area at the bottom.

## Queuing a task

One primary button, **New task**, opens a sheet for writing one task file for the factory inbox; the send button says **Send task**. It has these fields:

- **Title**;
- **What should be true**: one short paragraph on the goal;
- **Done looks like**: one line for each thing that should be true when it is done;
- **Files it may touch**: one path per line, each with a **new** tick for a path that does not exist yet;
- **How it is checked**: one shell check per line;
- a live **Preview** of the task file exactly as it will be written, with its next task id and ` (new)` after each ticked path.

The title, the goal and each "done looks like" line are plain words, without two stars together or a backtick.

The form checks the same rules as the server before sending. When the server refuses a task, its plain reason sits beside the field it is about, or in one alert when it is about the whole task. When it is sent, the sheet closes and says **Sent to the factory inbox**. The task appears under **Waiting** as **sent, not yet collected** until the factory status file reports it. A task sent from this screen can be held or released from its row: **Hold** moves it aside and **Release** puts it back in the queue. Nothing is ever deleted.

When `AGNTI_FACTORY_INBOX` is unset or empty, the sheet says **The factory inbox is not set up.** and sending is disabled with that reason; when the inbox route is not there it says **The factory inbox: Not available yet.** and sending is disabled with that reason. The task routes and the file shape are described in [The factory status file](/run/factory-file/).

## When the factory is off or has a problem

The server reads the file whose path is in `AGNTI_FACTORY_FILE` on the Record machine. When that setting is unset or empty and `AGNTI_FACTORIES` names no factory, the factory is off and the **Factory** entry is not shown in the account sheet or in the desk side list.

When a path is set but is not absolute, cannot be read, is not a regular file, is over 256 KB, is not valid JSON or has the wrong shape, the **Factory** entry stays in the account sheet with the line **There is a problem with the factory file**, and **Factory** stays in the desk side list. Opening it shows the problem words the server gave and **Check AGNTI_FACTORY_FILE on the Record machine: it should be an absolute path to a readable factory status file under 256 KB, holding valid JSON.**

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
  ],
  "running": [{ "lane": 1, "task": "T22-07", "seconds": 185 }],
  "queue": { "tasks": [{ "id": "T22-08", "title": "Reads a factory file" }], "rest": 0 },
  "recent": [
    { "task": "T22-07", "passed": false, "when": "2026-12-18T19:20:00Z", "reason": "Tests failed" }
  ],
  "held": [{ "id": "T22-05", "title": "Do later" }],
  "heatStopsToday": 1,
  "usage": { "week": 42, "month": 17 },
  "passesAllTime": 120
}
```

- `updatedAt` is a date and time the server can read.
- `loop` is `running`, `paused` or `stopped`.
- `today.passed` and `today.failed` are whole numbers of zero or more.
- `tasks` is a list of at most 200 tasks. Each task has an `id` that is text and not empty, a `title` of at most 120 characters, and a `state` of `waiting`, `running`, `passed`, `failed` or `held`.
- `running`, `queue`, `recent`, `held`, `heatStopsToday`, `usage`, `waiting`, `passesAllTime`, `idleSince` and `needsYou` are optional. Their shapes are described in [The factory status file](/run/factory-file/); a malformed optional field is dropped on its own. The `waiting` field holds `total`, `files`, `added`, `removed` and at most 400 `changes` in chain order, each with `task`, `at`, `files`, `added`, `removed`, up to eight relative `paths` and `closed`. The `idleSince` field is a readable time, and `needsYou` holds at most 30 entries, each with `task`, `reason` (`failed-every-try`, `refused-when-joined`, `stopped-by-the-time-limit` or `held`) and `at`.

Any other fields are dropped. The server never returns the file's path or its contents on error. See [The factory status file](/run/factory-file/) for how the file is checked and copied.

## Where this is in the code

- `apps/server/src/factory/status.ts` reads and checks the status file for `GET /api/factory`.
- `apps/server/src/factory/inbox.ts` writes, lists, holds and releases task files in the factory inbox.
- `apps/server/src/factory/changes.ts` reads one waiting change.
- `apps/server/src/factory/marks.ts` reads, checks and keeps marks in `review-marks.json` in the factory inbox.
- `tools/factory-marks.mjs` lists the waiting changes with their marks, and `tools/factory-conformance.mjs` checks the shared folder and its marks file.
- `apps/web/src/factory-api.ts` reads `GET /api/factory`, every mark from `GET /api/factory/changes`, one waiting change from `GET /api/factory/changes/<task>`, saves its mark at `PUT /api/factory/changes/<task>/mark`, and calls the task routes.
- `apps/web/src/factory-model.ts` holds the words, the date line, the counts, the task groups and the sheet's states.
- `apps/web/src/factory-needs-model.ts` checks the `idleSince` and `needsYou` fields and writes the lead sentence and the **Needs you** rows.
- `apps/web/src/factory-needs.tsx` shows the lead sentence and the **Needs you** group at the top of the sheet.
- `apps/web/src/factory-task-model.ts` holds the New task form checks, the refusal field mapping and the task file preview.
- `apps/web/src/factory-waiting-model.ts` checks the `waiting` field and reads the marks list, then writes the counting line, the badges and the newest-first rows.
- `apps/web/src/factory-waiting.tsx` shows the **Waiting to be applied** group, its badges and its opening rows.
- `apps/web/src/change-open.tsx` shows the **Review a change** sheet and its reading, missing, offline and failed states.
- `apps/web/src/change-open-model.ts` holds the marks the review sheet shows and sends, and their saving, failed and not-set-up states.
- `apps/web/src/factory.tsx` shows the **Factory** sheet and holds the task rows.
- `apps/web/src/factory-task.tsx` shows the **New task** sheet.
- `apps/web/src/today-factory-model.ts` and `apps/web/src/screens/Today.tsx` give the **Factory** row on Today.
- `apps/web/src/App.tsx` shows the **Factory** entry in the account sheet and the **Factory** item in the desk side list.
- `apps/web/src/frame-model.ts` and `apps/web/src/frame-nav.tsx` give the side list its **Factory** item, count and current mark.

## A notice on your phone

When phone notices are set up and a factory status file is set, AGNTI sends a notice when the factory runs out of work, and when the number of tasks that will not run again by themselves goes up. Every connected factory is watched, including one added while the server runs, and the same news from two factories at one reading makes one notice. The first reading of a factory is only a starting point and sends nothing. Each notice is a fixed title and the fixed line `Open AGNTI to see it.` and nothing else: no task name and no count leaves the machine. A tap on it opens the Factory (`/factory`). A notice is not sent twice for the same state, it waits for quiet hours to end, and it can be switched off in **System**, **Settings**: **When the factory needs you** (`AGNTI_NOTICE_FACTORY`).

*Checked against the code on the 28th of December 2026.*
