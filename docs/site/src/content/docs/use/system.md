---
title: System
description: What the System screen shows, and changing a setting kept in the app
sidebar:
  order: 12
---

The System screen opens on an overview and has doors to the detail. The overview shows one sentence summing the machine up, **Needs a look** when something was working and is not, then the doors: **Set-up checklist**, **Settings**, **Status**, **Workers** and **How this is put together**, each with one line saying where it stands. Each door opens its own page with **System** as the way back. Nothing is said twice: a step that was never set up is counted under the checklist only, and a worker that cannot be reached is named once.

The detail pages hold what AGNTI is using right now: the set-up checklist, every setting, the record's health, which chat model answers, whether the Workshop is on, when the last backup was, and the pieces System is put together from. Settings kept in the app can be changed there; settings kept in the configuration file are shown read-only.

## Open it

Open the account sheet: the person button on a phone, or **Account** in the side bar on a desk. Choose **System**. The screen has its own address, `/system`, and each door has its own: `/system?show=setup`, `/system?show=settings`, `/system?show=health`, `/system?show=workers` and `/system?show=parts`. **Refresh** reads the status and settings again. When the status has a known problem, the Account control shows a small attention dot and says **Something needs a look** to screen readers; choosing it from another screen opens System. The status for that dot is read at most once a minute and never holds up a screen.

## The overview

At the top, one sentence sums the machine up: **Everything is working.** when nothing needs a look and set-up is finished, **N things need a look.** when some do, or **Working. Set-up is not finished.** when only set-up is left. Rows whose state is not known do not count as wrong.

**Needs a look** lists up to four things that were working and are not, each opening the detail that says more; a longer list is cut short with **And N more, under Status.** Under it, **Everything else** lists the doors. Unfinished set-up leads the doors because it is the next thing to do; finished, it goes last.

The **Set-up checklist** page has six lines: **The record is sound**, **A chat model answers**, **A backup has been made**, **A phone can get notices**, **A passkey is added** and **A worker is connected**. Each line says **Done**, **Not done** or **Not known**, with one plain next step and a link to its page in these docs. The record, chat model, backup, phone notices and worker are read from the status already returned; when a passkey cannot be known from the status, the line says **Not known** and does not count as wrong.

## Reading the status again

While the System screen is open and the page is visible, it reads the status again every 30 seconds. It never reads while the page is hidden, never sends two reads at once and stops when you leave the screen. Beside the summary, a quiet line such as **Checked 12 seconds ago** updates as time passes. When a later read changes a status row, that row says **Changed since the last check** once, then settles on the next read.

## Status

The **Status** page has a short list of status rows. Each has a plain label, a plain value and a small coloured dot, with the tone also said in words for assistive technology.

- **Record**: `sound` when the record is healthy, or `has a problem` with the server's reason beneath it.
- **Chat model**: `not set` when no model is named, `<name> answering` when it answers its check, `<name>, not checked` while unknown, or `not reachable` when the check fails.
- **Workshop**: `not set up` when no helper link is set, `not reachable` when the helper does not answer, `not checked` while unknown, or `on, nothing running` / `on, N running` when on.
- **Phone notices**: `off`, or the number of devices, such as `2 devices`.
- **Last backup**: when the last backup happened, written through the app's date words, such as `yesterday at 04:15`, or `none yet`.
- **Version**: the running release, or `not set`.
- **Started**: when the server started, or `not known`.
- **Factory**: `on` or `not set up`.

The **Workers** page lists each profile by name with `reachable`, `not reachable` or `not checked`, its kinds and when checked. With none it says **No worker connected. Jobs cannot run yet.** and links to **How workers are set up**.

Dates never come from a raw timestamp on screen; they go through the same date words as the rest of the app.

On the **Phone notices** row, **Send a test notice** sends one fixed notice (`AGNTI can reach this device.`) to the push address at most once every 30 seconds, carrying no record text. Its line shows **Sending the test notice.**, **The test notice was sent.**, a count, or a plain reason such as **Phone notices are off.** Offline it is disabled with **You're offline**.

Beneath the status rows, the **Requests** block sums the server's last hour in one calm line and a dot whose colour and screen-reader words match the status rows: **No requests in the last hour.** when there were none, or for example **214 requests in the last hour, none failed.** (good) and **214 requests in the last hour, 3 failed.** (needs attention), with **Slowest: 420 ms** beneath when one was recorded. It reads again with the status, shows nothing while loading or when the server does not offer the count or answers something malformed, and shows no error.

## Settings

The **Settings** page lists every setting under its group, in a fixed order: **Record**, **Chat**, **Jobs**, **Workshop**, **Phone notices**, **Sign-in**, **Limits** and **Other**. Each group can be opened or closed. Each row shows:

- the setting's name and what it does;
- its value, or `not set (default: ...)` when it is unset and has a default, or `empty` when it is set to an empty value;
- `kept secret: set` or `kept secret: not set` for a secret setting, whose value is never sent to the browser;
- `changed here` for a setting kept in the app, or `Set in the configuration file.` for one kept in the file, with no edit control.

The search box filters the settings by name or by the words that describe them. A search with no matches says so in one plain line.

## Change a setting

An editable setting shows **Edit**: choose it to open a field for a number with its unit and range, a switch, or a list of choices, then **Save** or **Cancel**. The value is checked in the app as you type and nothing is sent while it is out of range, while a server refusal shows its plain words and keeps the old value showing. **Back to default** appears when the value differs from the default, a saved change is announced, and a setting that needs a restart says so both before and after the change. `AGNTI_MODEL` offers the models the model server lists plus the current value; if it does not answer, the change is refused with **The model server did not answer, so the model cannot be changed now.**

## States

While the reply is on its way, the screen shows a loading skeleton sized like the list that will arrive. If the reply cannot be loaded, it shows an error with the server's plain reason and **Try again**. When the device is offline, it shows **You're offline** and its **Refresh** button is disabled with that reason. Pressing **Refresh** or **Try again** shows the loading skeleton again while the request is answered. Pressing **Esc** while changing a setting cancels the change and returns focus to **Edit**.

## Where this is in the code

- `apps/server/src/settings/registry.ts` is the one list of every setting, its group, type, what it does, default and limits.
- `apps/server/src/settings/status.ts` builds the status report and the short reachability checks behind `GET /api/system`.
- `apps/web/src/system-api.ts` reads `GET /api/system`, changes a setting with `PUT /api/system/settings/<name>` and puts it back to its default with `DELETE /api/system/settings/<name>`, checking each reply's shape. It also reads `GET /api/system/requests` for the **Requests** block, returning nothing when that route is missing or its reply is malformed.
- `apps/web/src/system-requests-model.ts` checks the requests reply and gives its one line, tone and slowest line.
- `apps/web/src/system-requests.tsx` draws the **Requests** block beneath the status rows and reads it again with the page's refresh.
- `apps/web/src/system-model.ts` holds the words, the status rows, the summary sentence, the set-up checklist, the grouping, the search, the screen's states and the pure editing model for one setting.
- `apps/web/src/system-pulse-model.ts` holds the 30-second read rhythm, the **Checked ... ago** words, the changed-row marking and the once-a-minute Account attention read.
- `apps/web/src/system-hub-model.ts` works out the overview: the sentence, what needs a look, the doors and the addresses of each page.
- `apps/web/src/system-hub.tsx` draws the overview, its doors and the way back from a detail page.
- `apps/web/src/system.tsx` draws the System overview and each detail page, with its settings edit controls.
- `apps/web/src/frame-model.ts` and `apps/web/src/App.tsx` show the Account attention dot and open it from the frame.
- `apps/web/src/gallery/system-data.ts` and `apps/web/src/gallery/system-entries.tsx` show it in the gallery in every state, including all well, two problems, a half-done checklist, editing and saving a setting.

*Checked against the code on the 25th of December 2026.*
