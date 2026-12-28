---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

The account sheet shows the model rules and the workers, both read-only. It also opens the **System** screen, where the settings kept in the app can be changed; see [System](/use/system/). On a phone it opens from the person button labelled **Account and theme** at the top; on a desk, from **Account** in the side bar. To change the rules or the workers, change the file or folder named by its setting on the Record machine. The sheet reads the rules and workers from the server, so reload the app to see a change; a changed rules file reaches job dispatch after a restart.

## Settings on System

Each setting also has its own address, for example `/system?show=settings&setting=AGNTI_NOTICE_QUIET_HOURS`, which opens Settings on that setting and briefly marks its row. The **Settings** page, named at the top, opens with a two-part control labelled **Which settings to show**: **Change here** and **All**, each choice showing its count in parentheses. **Change here** shows only the settings that can be changed in the app, leaving out any group with none to change; **All** shows every setting. It starts on **Change here** whenever at least one setting can be changed in the app, otherwise on **All**, and the search box filters inside whichever choice is open, in the setting's name, title or description. A search with no matches says **No settings match that search.**

Each row titles the setting with its plain name and, when the server sends one, shows the `AGNTI_...` variable name beneath it in small mono text; without a plain name the variable name is the title. It also shows what the setting does and the value in force: a number with its digits grouped and its unit in words when it has one, and for a time also the time in plain words, such as `60,000 milliseconds (1 minute)`, `900 words` or `1,800 seconds (30 minutes)`, with any other unit shown as it is; a switch as `On` or `Off`; a choice as its words; and a text as it is, or `Empty` when it is empty. A secret shows `kept secret: set` or `kept secret: not set`, and its value is never sent to the browser. A setting kept in the configuration file has one quiet line: **Set in the configuration file.**, or **Set in the configuration file. Restart to apply.** when a restart is needed, and no edit control. Under that line is a quiet **How to change it** control. Opened, it shows the `NAME=value` line to set in the service's environment file with **Copy** beside it, quoting a value that has a space, a tab or a `#` in double quotes and escaping `\` and `"` inside the quotes, and under the line it says **Set it in the service's environment file.**, adds **Restart AGNTI after changing it.** when a restart is needed, and, for a secret, shows only `NAME=` and adds **Type the value yourself. AGNTI never shows a secret.** A setting that can be changed in the app has **Edit** and no line about where it lives; it also has one quiet line under its value: **The default.** when the value is the default, or **Changed from the default (60,000 milliseconds, 1 minute).** when it is not, naming the default with its unit and, for a time, the time in plain words, and shows **Back to default** when the value differs from the default.

These settings can be changed in the app: **Chat model** (`AGNTI_MODEL`), **Answer time limit** (`AGNTI_MODEL_TIMEOUT_MS`), **Answer length limit** (`AGNTI_MODEL_MAX_TOKENS`), **Record words sent with a question** (`AGNTI_CONTEXT_WORDS`), **Job time limit** (`AGNTI_JOB_TIME_LIMIT_S`), **When a job finishes** (`AGNTI_NOTICE_JOB_FINISHED`), **When a job needs your yes** (`AGNTI_NOTICE_APPROVAL`), **When the morning brief is ready** (`AGNTI_NOTICE_BRIEF`), **When the factory needs you** (`AGNTI_NOTICE_FACTORY`) and **Quiet hours** (`AGNTI_NOTICE_QUIET_HOURS`). Every other setting lives in the configuration file on the Record machine and is shown read-only; the three `AGNTI_MCP` settings are among them, and the key file's path is a secret, so its value is never shown.

## Face ID and Touch ID

The set-up sheet names the device's own sign-in from the browser: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else. It uses that name in its title (for example **Face ID for approvals**), its set-up button (**Set up Face ID**) and its status lines (**Approving a spend will ask for Face ID on this phone.**).

You can keep up to 10 set-ups.

## Version

The **Appearance** sheet, opened from the account sheet, shows one quiet line with the running release and the record's schema number, in the form `Version <release>, record schema <schema>`. When `AGNTI_RELEASE` is unset or not a valid release name, the release part says `Version not set`.

## Model rules

The model rules file is named by `AGNTI_MODEL_RULES` on the Record machine. The account sheet reads it through `GET /api/rules`, which accepts a file of at most 16 KB. When `AGNTI_MODEL_RULES` is unset, the account sheet says **No model rules: each job uses the first allowed model.**

If the file cannot be read, is over 16 KB or has a line that is not a rule, the account sheet shows the problem and shows no rules from the file. At start the server also reads the file once for job dispatch: if it cannot be read or has a line that is not a rule, the server logs `model rules off: <reason>` and dispatches with no rules. The start-time read does not apply the 16 KB limit.

## Workers

The workers are read from the folder whose path is in `AGNTI_WORKERS` on the Record machine. The folder holds worker profiles, one JSON file each; only `.json` files directly in the folder are read. When `AGNTI_WORKERS` is unset, the account sheet says **No workers set up.**

If the folder cannot be read or a profile cannot be loaded, the account sheet shows the problem as `Not loaded: ...` and that profile is left out. The other valid profiles still show.

## Phone notices

When push is set up on the Record machine with `AGNTI_PUSH_URL`, the server sends phone notices: when a job started with `POST /api/jobs` needs your yes (`A spend needs your yes`), and when the helper link's tick finishes a job as passed (`A job finished`) or failed (`A job failed`). A job started by a schedule does not send an approval notice. When the morning brief has something in it, it sends `Your morning brief is ready` once a day from seven in the morning on the Record machine's own clock; the notice holds nothing from the record, no count and no title, and a tap opens AGNTI, where Today shows the brief. It waits out quiet hours, is not sent after noon, and a restart never sends it twice. When a factory status file is also set, it sends a notice when the factory runs out of work or a task needs you; see [Factory](/use/factory/). Each notice carries one of its fixed titles and the fixed line `Open AGNTI to see it.`; it never includes a job's title, ask, result or verdict, note text, money or anything else from the record. Push is off when `AGNTI_PUSH_URL` is unset, empty or not a valid https address with one topic path.

Five editable settings under **Phone notices** on the System screen choose which notices reach your phone and when. All five are kept in the app and read when a notice is considered:

- `AGNTI_NOTICE_JOB_FINISHED`, on by default, allows a phone notice when a job finished or failed.
- `AGNTI_NOTICE_APPROVAL`, on by default, allows a phone notice when a job needs your yes.
- `AGNTI_NOTICE_BRIEF`, on by default, allows a phone notice when the morning brief is ready.
- `AGNTI_NOTICE_FACTORY`, on by default, allows a phone notice when the factory runs out of work or a task needs you.
- `AGNTI_NOTICE_QUIET_HOURS` chooses when notices are held in the record's own time: `none` (the default), `22:00-07:00` or `20:00-08:00`.

A notice switched off is not sent. A notice inside quiet hours is not sent then: an approval asked then is still shown in the app, and its notice is sent when quiet hours end only if the approval is still waiting; a job notice is not sent later, while a brief or factory notice waits and is sent on a later check if it still applies. When an approval or job notice is not sent, the server writes one line to its log with the notice's kind and why, and never the notice's words.

On an iPhone or iPad, notices only arrive after AGNTI is on the home screen. In the account sheet, the quiet row **Put AGNTI on your home screen** opens a sheet that explains how to add it: three steps on an iPhone, iPad or Android phone, or an **Install AGNTI** button when the browser can install it with one tap. AGNTI hides the row when it is already open from the home screen or on a desk with no install offer, and it never opens a pop-up on its own.

## Test a notice

In the account sheet, **Notices** opens a sheet titled **Notices** that says **Phone notices are sent when a job needs your yes or finishes.** and has the **Send a test notice** button. It sends one fixed notice reading `AGNTI can reach this device.` to the push address, with nothing from the record, at most once every 30 seconds. Its line reports **The test notice was sent.**, a sent and failed count, or a plain reason such as **Phone notices are off.** Offline it is disabled with **You're offline** and the line says **The test notice can't be sent until you're back online.** The **Phone notices** status row on System has the same button, disabled there with the reason when phone notices are off.

## Not yet

- Per-phone registration: **Planned**. There is no such setting today.
- The morning brief's headline written by a model: **Planned**. `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `apps/server/src/notify/brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.

*Checked against the code on the 28th of December 2026.*
