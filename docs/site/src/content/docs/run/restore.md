---
title: Restore
description: Putting a backup back in place safely
sidebar:
  order: 9
---

Use a restore when the record is damaged or you need to go back to an earlier copy. Stop the server first. The command never deletes anything: it checks the backup read-only, renames any old record beside the new one, copies the backup into place, and checks the restored copy again.

## The command

Run this on the Record machine, with the server stopped:

```
node apps/server/src/record/restore-cli.ts <backup file> <data folder>
```

The backup file is the `.sqlite` file made by the backup command. The data folder is the folder that holds `record.sqlite`. The command needs exactly these two arguments; with a different number it prints `usage: node apps/server/src/record/restore-cli.ts <backup file> <data folder>` and exits with code 1.

Stop the server before restoring. The command refuses if `<data folder>/record.sqlite-wal` exists and prints `Stop the server first.` That file is there while the record is open, and the server must not be running while its record is replaced.

## What it checks first and refuses

`restoreRecord` in `apps/server/src/record/restore-cli.ts` throws a plain-words error and changes nothing when:

- the backup path does not end in `.sqlite` (`The backup file must end in .sqlite.`);
- the backup does not exist or is not a file (`The backup file does not exist.`);
- the data folder does not exist or is not a folder (`The data folder does not exist.`);
- the data folder or any parent holds `.git` (`The data folder must be outside every repository.`). A data folder inside a repository would put the restored record among project files.
- `<data folder>/record.sqlite-wal` exists (`Stop the server first.`). The server must not be running while its record is replaced.

Before touching the data folder it opens the backup read-only and runs `checkRecord` from `apps/server/src/record/integrity.ts` on it. The check tests SQLite integrity, foreign keys, that the schema version is the one this code expects, and that every expected table is present. If the backup cannot be opened or fails the check, nothing in the data folder is changed: the command prints `check FAILED: <n> problem(s)` and exits with code 1.

## The old record is kept

The command never deletes a file. If `<data folder>/record.sqlite` already exists, it is renamed, not deleted, to `record-before-restore-YYYYMMDD-HHMM.sqlite` in the same folder, using UK time (`Europe/London`). If a file with that name already exists, the command refuses with `The file <name> already exists. Move it before restoring.` and does not overwrite it. You can move or keep that renamed file as your record of what was there before.

The backup is then copied into place as `<data folder>/record.sqlite` with owner read and write only (`600`), and the restored file is checked again. The backup file itself is only read and is never changed. If the restored file fails its second check, the old record is still in the data folder under its kept name.

## What it prints

On success it prints `restored, check ok`, with `, old record kept as <name>` added when an old record was renamed. The command exits with code 0. For example:

```
restored, check ok, old record kept as record-before-restore-20261218-0930.sqlite
```

If the backup or the restored file fails its check, it prints `check FAILED: <n> problem(s)` and exits with code 1. Errors print the plain-words message to standard error, with the backup path replaced by `<backup>` and the data folder path replaced by `<folder>`, and exit with code 1. It never prints a full path or any record content.

After a successful restore, start the server again as usual.

<!-- checked against the code: 18th December -->
