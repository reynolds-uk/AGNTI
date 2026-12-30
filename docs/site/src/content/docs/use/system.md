---
title: System
description: What the System screen shows, and changing a setting kept in the app
sidebar:
  order: 12
---

The System screen opens on an overview and has doors to the detail. The overview shows one sentence summing the machine up, **Needs a look** when something needs attention, then the doors: **Your AIs** (see [Your AIs](/run/your-ais/)), **Set-up checklist**, **Settings**, **Status**, **Workers**, **How this is put together** and **Other AI apps**, each with its own icon and one line saying where it stands. Each door opens its own page, named at the top: **Set-up checklist**, **Settings**, **Status**, **Workers**, **How this is put together** or **Other AI apps**, with **System** as the way back. Nothing is said twice: a step that was never set up is counted under the checklist only, and a worker that cannot be reached is named once.

Each door holds one part of what AGNTI is using right now: **Set-up checklist** the six set-up steps, **Settings** every setting, **Status** the status rows, **Requests** and **Copy diagnostics**, **Workers** the worker profiles, **How this is put together** the pieces System is made from, and **Other AI apps** whether another AI app may read the record and how many reads there have been today. Settings kept in the app can be changed there; settings kept in the configuration file are shown read-only.

## Open it

Open the account sheet: the person button labelled **Account and theme** on a phone, or **Account** in the side bar on a desk. Choose **System**; on a desk, **System** is also in the side bar. The screen has its own address, `/system`, and each door has its own: `/system?show=setup`, `/system?show=settings`, `/system?show=health`, `/system?show=workers`, `/system?show=parts` and `/system?show=apps`. On the overview, **Refresh** reads the status, the other AI apps status and the settings again. When the overview would list something under **Needs a look**, the Account control on the other screens shows a small attention dot and says the same words to screen readers, such as **2 things need a look.** Choosing it opens the account sheet, whose first row has the same dot and words and opens System at the page that holds the thing. Set-up steps not yet done do not show the dot. The status for that dot is read at most once a minute and never holds up a screen.

## The overview

At the top, one sentence sums the machine up: **Everything is working.** when nothing needs a look and set-up is finished, **1 thing needs a look.** or **N things need a look.** when some do, or **Working. 1 set-up step left.** or **Working. N set-up steps left.** when only set-up is left, counting the steps not done. Rows whose state is not known do not count as wrong.

**Needs a look** lists up to four things that need attention, each opening the detail that says more; a longer list is cut short with **And N more, under Status.** Under it, **Everything else** lists the doors: while set-up is unfinished, **Set-up checklist**, **Your AIs**, **Settings**, **Status**, **Workers** where one is connected, **How this is put together** and **Other AI apps**; once set-up is finished, **Set-up checklist** moves after **How this is put together** and before **Other AI apps**. Unfinished set-up leads the doors because it is the next thing to do. Each door has its own small icon in the secondary text colour, hidden from screen readers: a list of checks for **Set-up checklist**, sliders for **Settings**, a pulse for **Status**, a chip for **Workers**, boxes for **How this is put together** and a robot for **Other AI apps**; the rows under **Needs a look** keep their dot. The set-up door's line uses the unfinished step's own next-step words, falling back to the step's title when it has none, so no step title is turned into a command.

The **Set-up checklist** page has five steps: **Your notes are in order**, **An AI answers in Chat**, **A backup has been made**, **Your phone can get notices** and **Face ID or Touch ID signs you in**. Where a second computer for jobs is set up there is a sixth, **Jobs can run on another computer**. Steps that are not done come first. A step that is done shows its name and **Done**, with no second line of next-step words; each other line says **Not done** or **Not known** with a plain next step. The chat line is done when any AI answers Chat, which `GET /api/chat` says. With nobody chosen it says **Choose who answers, under Your AIs.** When the local model was chosen and is silent, it names the address where AGNTI looks for it. Each line links to its page of the guide on the website. The notes, backup, phone notices and second computer are read from the status already returned. The passkey line reads `GET /api/first-day` once when System loads: when the reply says a passkey is set up the line says **Done**, and when it says none is set up it says **Not done**. If the reply does not come or is malformed the line says **Not known** as before; an unknown line does not count as wrong, but set-up is finished only when every line says **Done**.

## Reading the status again

While the System screen is open and the page is visible, it reads the status again every 30 seconds. It never reads while the page is hidden, never sends two reads at once and stops when you leave the screen. Beside the summary, a quiet line such as **Checked 12 seconds ago** updates as time passes. When a later read changes a status row, that row says **Changed since the last check** once, then settles on the next read.

## Status

The **Status** page has a short list of status rows. Each has a plain label, a plain value and a small coloured dot, with the tone also said in words for assistive technology.

- **Record**: `sound` when the record is healthy, or `has a problem` with the server's reason beneath it.
- **Chat model**: `not set` when no model is named, `<name> answering` when it answers its check, `<name>, not checked` while unknown, or `not reachable` when the check fails.
- **Job runner**: `not set up` when no helper link is set, `not reachable` when the helper does not answer, `not checked` while unknown, or `on`, `on, nothing running` / `on, N running` when on.
- **Phone notices**: `off`, or the number of devices, such as `2 devices`.
- **Last backup**: when the last backup happened, written through the app's date words, such as `yesterday at 04:15`, or `none yet`; `not known` when it cannot be read.
- **Version**: the running release, or `not set`.
- **Started**: when the server started, or `not known`.
- **Factory**: `on`. The row is only there when a factory is set up.

The **Workers** page lists each profile by name with `reachable`, `not reachable` or `not checked`, its kinds and when checked. With none it says **No worker connected. Jobs cannot run yet.** and links to **How workers are set up**.

Dates never come from a raw timestamp on screen; they go through the same date words as the rest of the app.

On the **Phone notices** row, **Send a test notice** sends one fixed notice (`AGNTI can reach this device.`) to the push address at most once every 30 seconds, carrying no record text. Its line starts as **No test notice has been sent yet.**, then shows **Sending the test notice.**, **The test notice was sent.**, a count such as **Sent 2 test notices.**, or a plain reason. When phone notices are not set up the button is disabled and the line says **Phone notices are off. Where they are sent is set in System's settings.** Offline the button is disabled with **You're offline** and the line says **The test notice can't be sent until you're back online.**

Beneath the status rows, the **Requests** block sums the server's last hour in one calm line and a small dot: **No requests in the last hour.** when there were none with the quiet tone, or for example **214 requests in the last hour, none failed.** with the good tone and **214 requests in the last hour, 3 failed.** with the attention tone, with **Slowest: 420 ms** beneath when one was recorded. The dot's colour and screen-reader word say its tone: **Good**, **Needs attention** or **Quiet**. It reads again with the status, shows nothing while loading or when the server does not offer the count or answers something malformed, and shows no error.

At the foot of the **Status** page, under everything else, sits **Copy diagnostics**, with one quiet line above it: **A summary with no secrets, to paste when asking for help.** The button copies a summary of the status and the settings that differ from their defaults, with secrets, addresses, host names and key-like values hidden, ready to paste into a bug report.

Below that, at the very foot of the **Status** page, is a block titled **Your notes are yours to take**. It says what is in the file and what is not. **Download everything** gives one `.zip` file with the files that [the export command](/run/export/) writes with `--as notes`. **Confidential** beside it is off, so confidential notes are left out unless you turn it on. The line under the button says that the file is being made, that it worked, or what went wrong, and **Stop** ends it. In an app on an iPhone's Home Screen the file is given to the phone's own sheet, and **Save the file** opens that again. The command is folded away under **Or with a command**, with **Copy** beside it, and a link goes to the guide's page.

## Other AI apps

The **Other AI apps** page shows whether another AI app may read your record, what is offered (work projects, personal projects, or all projects and items in no project), and how many reads there have been today, with when the last read was and the address to give the app. Another AI app can read the record but never change it, confidential items are never offered, and other AI apps are switched on and off only in the configuration file on the Record machine (`AGNTI_MCP`, `AGNTI_MCP_KEY_PATH` and `AGNTI_MCP_OFFERS`).

## Settings

The **Settings** page lists every setting under its group, in this fixed order for any group that has settings: **Record**, **Chat**, **Jobs**, **Job runner**, **Phone notices**, **Sign-in**, **Limits** and **Other**. A group with no settings is left out. At the top are two choices, **Change here** and **All**, each showing its count. **Change here** shows only the settings that can be changed in the app and leaves out any group with none; **All** shows every setting. It starts on **Change here** when at least one setting can be changed in the app, otherwise on **All**. Each group can be opened or closed, and the search box filters inside whichever choice is open; a search with no matches says **No settings match that search.** Each setting also has its own address, such as `/system?show=settings&setting=AGNTI_NOTICE_QUIET_HOURS`, which opens **Settings** on that setting and briefly marks its row.

Each row titles the setting with its plain name, and shows its `AGNTI_...` name, the one used in the configuration file, in small print under the value. It also shows what the setting does and the value in force: a number with its digits grouped and its unit in words when it has one, and for a time also the time in plain words, such as `60,000 milliseconds (1 minute)`, `900 words` or `1,800 seconds (30 minutes)`, with any other unit shown as it is; a switch as `On` or `Off`; a choice as its words; and a text as it is, or `Empty` when it is empty. A secret shows `kept secret: set` or `kept secret: not set`, and its value is never sent to the browser. A setting kept in the configuration file has one quiet line, **Set in the configuration file.** or **Set in the configuration file. Restart to apply.**, and no edit control. Under that line is a quiet **How to change it** control; opened, it shows the exact `NAME=value` line to set in the service's environment file with **Copy** beside it. For a secret it shows only `NAME=` and adds **Type the value yourself. AGNTI never shows a secret.** A setting kept in the app has one quiet line under its value: **The default.** when the value is the default, or **Changed from the default (60,000 milliseconds, 1 minute).** when it is not, naming the default with its unit and, for a time, the time in plain words. It shows **Edit**, and when the value differs from the default it also shows **Back to default**.

## Change a setting

An editable setting shows **Edit**: choose it to open a field for a number with its unit and range, such as **A number from 1,000 to 300,000, in milliseconds**, with the time in plain words such as **60,000 milliseconds (1 minute)** beside it for a time, an On/Off control, or a list of choices, then **Save** or **Cancel**. The value is checked in the app as you type and nothing is sent while it is out of range, while a server refusal shows its plain words and keeps the saved value in the row. **Back to default** appears when the value differs from the default, and **Saved.** appears and is announced as **Setting saved.** `AGNTI_MODEL` offers the models the model server lists plus the current value; if it gives no list, the change is refused with `AGNTI asked for a list of models at <address> and did not get one. Start a model server on this machine, with at least one model in it, then try again.`

## States

While the reply is on its way, the screen shows a loading skeleton of five rows. If the reply cannot be loaded, it shows an error with the server's plain reason and **Try again**. When the device is offline, it shows **You're offline** and its **Refresh** button is disabled with that reason. Pressing **Refresh** or **Try again** shows the loading skeleton again while the request is answered. Pressing **Esc** while changing a setting cancels the change and returns focus to **Edit**.

## Where this is in the code

- `apps/server/src/settings/registry.ts` is the one list of every setting, its group, type, what it does, default and limits.
- `apps/server/src/settings/status.ts` builds the status report and the short reachability checks behind `GET /api/system`.
- `apps/web/src/system-api.ts` reads `GET /api/system`, changes a setting with `PUT /api/system/settings/<name>` and puts it back to its default with `DELETE /api/system/settings/<name>`, checking each reply's shape. It also reads `GET /api/system/requests` for the **Requests** block, returning nothing when that route is missing or its reply is malformed.
- `apps/web/src/system-requests-model.ts` checks the requests reply and gives its one line, tone and slowest line.
- `apps/web/src/system-requests.tsx` draws the **Requests** block beneath the status rows and reads it again with the page's refresh.
- `apps/web/src/system-model.ts` holds the words, the status rows, the set-up checklist and the screen's states.
- `apps/web/src/system-checklist-model.ts` builds the six set-up lines and reads the passkey fact from `GET /api/first-day`.
- `apps/web/src/first-day-api.ts` reads `GET /api/first-day`, accepting only a reply that says whether a note was kept and whether a passkey is set up and changing nothing when it is missing or malformed.
- `apps/web/src/first-day-model.ts` holds the first-day facts and reads whether this device's kept Chat conversation holds a question.
- `apps/web/src/system-settings-model.ts` holds each setting's title, lines, checking and edit states, the grouping and the search, and builds the configuration-file line and its sentence.
- `apps/web/src/system-settings.tsx` draws the Settings page, the **How to change it** line with **Copy**, and the edit controls.
- `apps/web/src/system-pulse-model.ts` holds the 30-second read rhythm, the **Checked ... ago** words, the changed-row marking and the once-a-minute Account attention read.
- `apps/web/src/system-parts-model.ts` checks the pieces System is put together from and gives their plain state words.
- `apps/web/src/system-hub-model.ts` works out the overview: the sentence, what needs a look, the doors, each door's next-step line and the addresses of each page.
- `apps/web/src/system-hub.tsx` draws the overview, its doors with their icons and the way back from a detail page.
- `apps/web/src/system-apps-model.ts` checks the other AI apps reply and holds the **Other AI apps** words and door line.
- `apps/web/src/system-apps.tsx` shows the **Other AI apps** page.
- `apps/web/src/record-out.tsx` draws **Your notes are yours to take** at the foot of **Status**, `record-out-model.ts` holds its words and steps, and `record-out-save.ts` hands the file over. On the server, `apps/server/src/record/download.ts` sends it, `download-make.ts` makes it in a process of its own, and `zip.ts` writes it.
- `apps/web/src/system.tsx` draws the System overview and each detail page, with the settings edit controls and **Copy diagnostics**.
- `apps/web/src/frame-model.ts` and `apps/web/src/App.tsx` show the Account attention dot, and `apps/web/src/account-attention-model.ts` works out its words and the page it opens.
- `apps/web/src/gallery/system-data.ts` and `apps/web/src/gallery/system-entries.tsx` show it in the gallery in every state, including all well, two problems, a half-done checklist, editing and saving a setting.

*Checked against the code on the 28th of December 2026.*
