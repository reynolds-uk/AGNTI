---
title: Upgrade
description: Back up the record, update the code, and let the schema catch up on start.
sidebar:
  order: 6
---

If you set AGNTI up with `./setup`, run `./setup update`: it gets the newest code, builds it and starts AGNTI again, or goes back to the version you had if it cannot be built. The rest of this page does the same by hand.

These are the steps to upgrade AGNTI on the machine that runs the Record role. Run the commands from the repository root.

## 1. Back up the record

Make sure the backup folder already exists, is outside every repository, and has free space of at least twice the record file's size. Then run:

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
```

This copies the whole record into a new `.sqlite` file in the backup folder and checks the copy. On success it prints `backed up: <name>, <size> KB, check ok`. A backup is never overwritten. If the check fails it prints `backed up: <name>, <size> KB, check FAILED: <n> problem(s)` and exits with code 1; stop here and fix the problem before upgrading.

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

The record is brought up to date when the server opens it. First it copies the record as it was to `record-before-update-from-<schema>-<date>.sqlite` in the data folder, and does not start if there is no room for the copy. Then each missing schema change is applied in order, each in its own transaction (`apps/server/src/record/record.ts`, `migrate()`). There is no separate upgrade command. If a change fails, that change is rolled back and the server does not start; changes already applied stay, and the record remains at the schema number of the last change that succeeded. The items already in the record are kept and stay searchable. `node apps/server/src/main.ts --check` only reads the record and does not apply changes; it reports an older schema as a problem.

## 5. Going back to an older version

An older AGNTI refuses a record made by a newer one at start, with the message:

> This record was made by a newer AGNTI (schema <record version>; this one knows <supported version>). Use that version or a newer one.

The record is not downgraded. Stop the server first. The restore command refuses a backup that is newer than the code running it, and a newer AGNTI brings an older one up to date again when it starts. So put the older version of the code in place first (for example, check out the older release), then run that version's restore command and start it:

```
node apps/server/src/record/restore-cli.ts <backup file> <data folder>
```

The backup from step 1, and the copy the server made in the data folder, hold the record as it was before the upgrade, so the older version can open either. The restore command keeps any existing record beside the restored one, as described on [Restore](/run/restore/).

*Checked against the code on the 27th of December 2026.*
