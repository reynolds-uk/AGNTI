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

## Running it nightly

**Planned.** There is no command or scheduled job yet to run `backupTo` nightly. The function and its tests are in the repository; the nightly command is not built.
