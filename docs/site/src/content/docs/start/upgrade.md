---
title: Upgrade
description: Back up the record, update the code, and let the schema catch up on start.
sidebar:
  order: 6
---

These are the steps to upgrade AGNTI on the machine that runs the Record role.

## 1. Back up the record

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
```

This copies the record into the backup folder and checks the copy. It prints `backed up: <name>, <size> KB, check ok`.

## 2. Stop the server

Stop the running server before changing the code.

## 3. Update the code

```
git pull
npm ci
npm test
```

## 4. Start the server

```
npm start
```

The record is brought up to date when it opens: each missing schema change is applied in order, each in its own transaction (`record.ts`, `migrate()`).

## 5. Going back to an older version

An older AGNTI refuses a record made by a newer one, with the message:

> This record was made by a newer AGNTI (schema <record version>; this one knows <supported version>). Use that version or a newer one.

Instead, stop the server, restore the backup from step 1, and start the older version.

<!-- checked against the code: 17th December -->
