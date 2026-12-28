---
title: System
description: What the System screen shows, and changing a setting kept in the app
sidebar:
  order: 12
---

The System screen shows what AGNTI is using right now: the running version, the record's health, which chat model answers, whether the Workshop is on, when the last backup was, and every setting with what it does and what it is set to. Settings kept in the app can be changed there; settings kept in the configuration file are shown read-only.

## Open it

Open the account sheet: the person button on a phone, or **Account** in the side bar on a desk. Choose **System**. The screen has its own address, `/system`, and **Refresh** reads the status and settings again.

## Status

The top of the screen is a short list of status rows. Each has a plain label, a plain value and a small coloured dot, with the tone also said in words for assistive technology.

- **Record**: `sound` when the record is healthy, or `has a problem` with the server's reason beneath it.
- **Chat model**: `not set` when no model is named, `<name> answering` when it answers its check, or `not reachable` when the check fails.
- **Workshop**: `not set up` when no helper link is set, `not reachable` when the helper does not answer, or `on` with how many jobs are running.
- **Phone notices**: `off`, or the number of devices, such as `2 devices`.
- **Last backup**: when the last backup happened, written through the app's date words, such as `yesterday at 04:15`, or `none yet`.
- **Version**: the running release, or `not set`.
- **Started**: when the server started, or `not known`.
- **Factory**: `on` or `not set up`.

Dates never come from a raw timestamp on screen; they go through the same date words as the rest of the app.

## Settings

Every setting is listed under its group, in a fixed order: **Record**, **Chat**, **Jobs**, **Workshop**, **Phone notices**, **Sign-in**, **Limits** and **Other**. Each group can be opened or closed. Each row shows:

- the setting's name and what it does;
- its value, or `not set (default: ...)` when it is unset and has a default, or `empty` when it is set to an empty value;
- `kept secret: set` or `kept secret: not set` for a secret setting, whose value is never sent to the browser;
- `changed here` for a setting kept in the app, or `Set in the configuration file.` for one kept in the file, with no edit control.

The search box filters the settings by name or by the words that describe them. A search with no matches says so in one plain line.

## Change a setting

An editable setting shows **Edit**: choose it to open a field for a number with its unit and range, a switch, or a list of choices, then **Save** or **Cancel**. The value is checked in the app as you type and nothing is sent while it is out of range, while a server refusal shows its plain words and keeps the old value showing. **Back to default** appears when the value differs from the default, a saved change is announced, and a setting that needs a restart says so both before and after the change.

## States

While the reply is on its way, the screen shows a loading skeleton sized like the list that will arrive. If the reply cannot be loaded, it shows an error with the server's plain reason and **Try again**. When the device is offline, it shows **You're offline** and its **Refresh** button is disabled with that reason. Pressing **Refresh** or **Try again** shows the loading skeleton again while the request is answered. Pressing **Esc** while changing a setting cancels the change and returns focus to **Edit**.

## Where this is in the code

- `apps/server/src/settings/registry.ts` is the one list of every setting, its group, type, what it does, default and limits.
- `apps/server/src/settings/status.ts` builds the status report and the short reachability checks behind `GET /api/system`.
- `apps/web/src/system-api.ts` reads `GET /api/system`, changes a setting with `PUT /api/system/settings/<name>` and puts it back to its default with `DELETE /api/system/settings/<name>`, checking each reply's shape.
- `apps/web/src/system-model.ts` holds the words, the status rows, the grouping, the search, the screen's states and the pure editing model for one setting.
- `apps/web/src/system.tsx` draws the System screen and its edit controls.
- `apps/web/src/App.tsx` opens it from the account sheet and gives it the `/system` address.
- `apps/web/src/gallery/system-data.ts` and `apps/web/src/gallery/system-entries.tsx` show it in the gallery in every state, including editing and saving a setting.

*Checked against the code on the 24th of December 2026.*
