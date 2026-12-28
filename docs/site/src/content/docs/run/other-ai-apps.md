---
title: Let another AI app read your record
description: How to offer the record, read-only, to another AI app through the Model Context Protocol.
sidebar:
  order: 17
---

AGNTI can offer the record, read-only, to another AI app through the Model Context Protocol at `POST /mcp`. An app can ask four things — search the record, read one item, list projects and newest items — and nothing can be changed through it.

## What is never offered

A confidential item, an item taken back, an older version of a corrected item, and a project that holds only confidential items are never offered. By default only Work projects are offered; `AGNTI_MCP_OFFERS` can be `work` (the default), `personal` or `all`, and items in no project are offered only under `all`.

## Switching it on, at the Record machine

1. Make a key file holding one long random line: at least 32 characters, with no spaces. It must be a plain file, not a link, owned by the service user, with mode 600. Write it with an editor, never typed on a command line.

2. Put `AGNTI_MCP=on` and `AGNTI_MCP_KEY_PATH=<its absolute path>` in the Record's environment file. Optional: set `AGNTI_MCP_OFFERS` to `work`, `personal` or `all`.

3. Restart the Record. The key file is read once at start; if anything is missing or not good, the address stays off and System gives the reason.

## Giving it to an app

The address is the Record's own address followed by `/mcp`. The app sends the key as `Authorization: Bearer <key>`. It speaks revision `2026-07-28` and, for older apps, `2025-11-25`, `2025-06-18` and `2025-03-26`.

## Checking it

System's **Other AI apps** page shows whether it is on, why not when it is off, **What is offered**, **Reads today**, **Last read** and the **Address for the app**.

## What it refuses

| Request | Status |
|---|---|
| It is switched off | `404` |
| No key, or the wrong key | `401` |
| A web page calls it from another origin | `403` |
| Anything but `POST` | `405` |
| A request that does not declare JSON | `415` |
| More than 60 calls a minute | `429` |

## Not yet

- **A key for each app.** One key file is shared by every app.
- **Turning it on from a screen.** It is switched on in the environment file on the Record machine; System only shows its state.
- **Writing through it.** The four tools only read; nothing can be changed through them.

*Checked against the code on the 27th of December 2026.*
