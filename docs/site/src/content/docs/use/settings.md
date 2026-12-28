---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

The account sheet shows the model rules and the workers, both read-only. It also opens the **System** screen, where the settings kept in the app can be changed; see [System](/use/system/). On a phone it opens from the person button labelled **Account and theme** at the top; on a desk, from **Account** in the side bar. To change the rules or the workers, change the file or folder named by its setting on the Record machine. The sheet reads the rules and workers from the server, so reload the app to see a change; a changed rules file reaches job dispatch after a restart.

## Face ID and Touch ID

The set-up sheet names the device's own sign-in from the browser: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else. It uses that name in its title (for example **Face ID for approvals**), its set-up button (**Set up Face ID**) and its status lines (**Approving a spend will ask for Face ID on this phone.**).

You can keep up to 10 set-ups.

## Version

The account sheet shows one quiet line with the running release and the record's schema number, in the form `Version <release>, record <schema>`. When `AGNTI_RELEASE` is unset or not a valid release name, the release part says `Version not set`.

## Model rules

The model rules file is named by `AGNTI_MODEL_RULES` on the Record machine. The account sheet reads it through `GET /api/rules`, which accepts a file of at most 16 KB. When `AGNTI_MODEL_RULES` is unset, the account sheet says **No model rules: each job uses the first allowed model.**

If the file cannot be read, is over 16 KB or has a line that is not a rule, the account sheet shows the problem and shows no rules from the file. At start the server also reads the file once for job dispatch: if it cannot be read or has a line that is not a rule, the server logs `model rules off: <reason>` and dispatches with no rules. The start-time read does not apply the 16 KB limit.

## Workers

The workers are read from the folder whose path is in `AGNTI_WORKERS` on the Record machine. The folder holds worker profiles, one JSON file each; only `.json` files directly in the folder are read. When `AGNTI_WORKERS` is unset, the account sheet says **No workers set up.**

If the folder cannot be read or a profile cannot be loaded, the account sheet shows the problem as `Not loaded: ...` and that profile is left out. The other valid profiles still show.

## Phone notices

When push is set up on the Record machine with `AGNTI_PUSH_URL`, the server sends one phone notice: when a job started with `POST /api/jobs` needs your yes (`A spend needs your yes`), and when the helper link's tick finishes a job as passed (`A job finished`) or failed (`A job failed`). A job started by a schedule does not send an approval notice. Each notice carries one of those fixed titles and the fixed line `Open AGNTI to see it.`; it never includes a job's title, ask, result or verdict, note text, money or anything else from the record. Push is off when `AGNTI_PUSH_URL` is unset or empty.

Four editable settings under **Phone notices** on the System screen choose which notices reach your phone and when. All four are kept in the app and take effect on the next notice:

- `AGNTI_NOTICE_JOB_FINISHED`, on by default, sends a phone notice when a job finished or failed.
- `AGNTI_NOTICE_APPROVAL`, on by default, sends a phone notice when a job needs your yes.
- `AGNTI_NOTICE_BRIEF`, on by default, sends a phone notice when the morning brief is ready.
- `AGNTI_NOTICE_QUIET_HOURS` chooses when notices are held in the record's own time: `none` (the default), `22:00-07:00` or `20:00-08:00`.

A notice switched off, or one inside quiet hours, is not sent. The server writes one line to its log with the notice's kind and why it was not sent, and never the notice's words. An approval asked during quiet hours is still shown in the app; its notice is sent when quiet hours end only if the approval is still waiting. A job or brief notice inside quiet hours is not sent later.

On an iPhone or iPad, notices only arrive after AGNTI is on the home screen. In the account sheet, the quiet row **Put AGNTI on your home screen** opens the three steps for an iPhone, iPad or Android phone, so it opens like an app and can send you notices. AGNTI hides the row when it is already open from the home screen or when the browser can install it with one tap, and it never opens a pop-up on its own.

## Test a notice

In the account sheet, **Notices** opens a sheet titled **Notices** that says **Phone notices are sent when a job needs your yes or finishes.** and has the quiet **Send a test notice** button. It sends one fixed notice reading `AGNTI can reach this device.` to the push address, with nothing from the record, at most once every 30 seconds. Its line reports **The test notice was sent.**, a sent and failed count, or a plain reason such as **Phone notices are off.** Offline it is disabled with **You're offline** and the line says **The test notice can't be sent until you're back online.** The **Phone notices** status row on System has the same button.

## Not yet

- Per-phone registration: **Planned**. There is no such setting today.
- The morning brief's phone notice: **Planned**. The code builds a brief title and text and its sender asks `AGNTI_NOTICE_BRIEF`, but the running server never sends a brief notice.

*Checked against the code on the 25th of December 2026.*
