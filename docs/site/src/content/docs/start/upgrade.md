---
title: Upgrade
description: Back up the record, update the code, and let the schema catch up on start.
sidebar:
  order: 6
---

These are the steps to upgrade AGNTI on the machine that runs the Record role. Run the commands from the repository root.

## 1. Back up the record

Make sure the backup folder already exists and is outside every repository, then run:

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
```

This copies the whole record into the backup folder and checks the copy. It prints `backed up: <name>, <size> KB, check ok`. A backup is never overwritten. If it prints `check FAILED`, stop here and fix the backup before upgrading.

## 2. Stop the server

Stop the running server before changing the code.

## 3. Update the code

```
git pull
npm ci
npm run build:web
npm test
```

This updates the code and the packages, rebuilds the web app the server serves, and runs the tests.

## 4. Start the server

```
AGNTI_DATA_DIR=<data folder> npm start
```

If the server is run by a service, restart the service instead.

The record is brought up to date when it opens: each missing schema change is applied in order, each in its own transaction (`record.ts`, `migrate()`). There is no separate upgrade command. If a change fails, it is rolled back and the server does not start; the record stays at the schema number before that change. The items already in the record are kept and stay searchable.

## 5. Going back to an older version

An older AGNTI refuses a record made by a newer one at start, with the message:

> This record was made by a newer AGNTI (schema <record version>; this one knows <supported version>). Use that version or a newer one.

The record is not downgraded. Instead, stop the server, restore the backup from step 1 with the restore command, and start the older version:

```
node apps/server/src/record/restore-cli.ts <backup file> <data folder>
```

The backup from step 1 holds the record as it was before the upgrade, so the older version can open it. The restore command keeps any existing record beside the restored one, as described on [Restore](/run/restore/).

<!-- checked against the code: 24th December 2026 -->
