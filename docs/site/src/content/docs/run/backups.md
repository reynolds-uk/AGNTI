---
title: Backups
description: Keeping a whole copy of the record
sidebar:
  order: 7
---

A backup is a whole, consistent copy of the record you can open on its own. It is made while the server is running.

## What `backupTo` does

`backupTo(db, file)` in `apps/server/src/record/backup.ts` writes a copy of the open record database to `file`. It uses SQLite's `VACUUM INTO`, so the copy holds everything the record had at that moment, not a half-written file. It sets the copy's permissions to owner read and write only (`600`) and returns its size in bytes.

The path must be absolute and end in `.sqlite`. The folder must already exist, the file must not exist yet, and the folder must not be inside a git repository.

## What `backupTo` refuses

It throws a plain-words error and writes nothing when:

- the path is relative;
- the path does not end in `.sqlite`;
- the folder does not exist;
- the file already exists (a backup is never overwritten);
- the folder is inside a git repository (the folder or any parent holds `.git`).

## Making and checking a backup

`backupRecord(dataDir, destDir, now)` in `apps/server/src/record/backup-cli.ts` opens the record in `dataDir`, backs it up to `<destDir>/record-YYYYMMDD-HHMM.sqlite` using UK time, closes it, then opens the copy read-only and runs `checkRecord` on it. It returns the backup file, its size in bytes, and the check result.

Before it backs up, it checks the free space in `destDir`. If the free space is less than twice the size of the record file, it throws `not enough free space for a backup` and writes nothing.

The command is:

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
```

It prints one line: `backed up: <file name>, <n> KB, check ok` or `backed up: <file name>, <n> KB, check FAILED: <problem count> problem(s)`. It exits with code 1 on any error or a failed check. It never prints a full path or any record content.

## Running it nightly

**Planned.** There is no scheduled job yet to run the backup command nightly. The backup command and its tests are in the repository; the schedule is not built.

<!-- checked against the code: 17th December -->
