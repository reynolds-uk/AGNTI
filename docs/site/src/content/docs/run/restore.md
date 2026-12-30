---
title: Restore
description: Putting a backup back in place safely
sidebar:
  order: 9
---

Use a restore when the record is damaged or you need to go back to an earlier copy. Stop the server first. The command never deletes the old record or the backup: it checks the backup read-only, renames any old record beside the new one, copies the backup into place, checks the restored copy, and then removes `backup-marker.json` and `sessions.json` from the data folder.

After a restore every device signs in with the code again, and Face ID or Touch ID is set up again on each. A backup can hold a Face ID that you removed since, for example that of a lost phone, and it would work again otherwise.

## The command

Run this on the Record machine, with the server stopped:

```
node apps/server/src/record/restore-cli.ts <backup file> <data folder>
```

The backup file is the `.sqlite` file made by the backup command. The data folder is the folder that holds `record.sqlite`. With `--help` or `-h` the command prints help and exits with code 0. The command needs exactly these two arguments; with a different number it prints `usage: node apps/server/src/record/restore-cli.ts <backup file> <data folder>` to standard error and exits with code 2.

Stop the server before restoring. The command refuses while a program has the record open, and prints `Stop the server first.` It asks the record itself, so it also works when AGNTI was stopped hard, or does not start because the record is damaged.

## What it checks first and refuses

`restoreRecord` in `apps/server/src/record/restore-cli.ts` throws a plain-words error and changes nothing when:

- the backup path does not end in `.sqlite` (`The backup file must end in .sqlite.`);
- the backup does not exist or is not a file (`The backup file does not exist.`);
- the data folder does not exist or is not a folder (`The data folder does not exist.`);
- the data folder or any parent holds `.git` (`The data folder must be outside every repository.`). A data folder inside a repository would put the restored record among project files, and a link that points into a repository is refused too.
- a program has the record open (`Stop the server first.`). The server must not be running while its record is replaced.

Before touching the data folder it opens the backup read-only and runs `checkRecord` from `apps/server/src/record/integrity.ts` on it. The check tests SQLite integrity, foreign keys, that the schema version is the one this code expects, and that every expected table is present. A backup from an earlier version is brought up to date in a copy first, and that copy is checked; the backup itself is put in place as it is, and the server brings it up to date when it starts. A backup from a newer version is refused. If the backup cannot be opened or fails the check, nothing in the data folder is changed: the command prints `check FAILED: <n> problem(s)` and exits with code 1.

## The old record is kept

The command never deletes the old record or the backup. If `<data folder>/record.sqlite` already exists, it is renamed, not deleted, to `record-before-restore-YYYYMMDD-HHMM.sqlite` in the same folder, using the time on this computer's clock. If a file with that name already exists, the command refuses with `The file <name> already exists. Move it before restoring.` and does not overwrite it. After a hard stop there are two more files, `record.sqlite-wal` and `record.sqlite-shm`. They are moved aside under the same name, because the old record is not whole without them. You can move or keep that renamed file as your record of what was there before.

The backup is then copied into place as `<data folder>/record.sqlite` with owner read and write only (`600`), and the restored file is checked again. The backup file itself is only read and is never changed. If the restored file fails its second check, it is taken away and the old record is put back as `record.sqlite`, so nothing has changed.

## What it prints

On success it prints `restored, check ok`, with `, old record kept as <name>` added when an old record was renamed. The command exits with code 0. For example:

```
restored, check ok, old record kept as record-before-restore-20261218-0930.sqlite
```

If the backup or the restored file fails its check, it prints `check FAILED: <n> problem(s)` and exits with code 1. Errors print the plain-words message to standard error, with the backup path replaced by `<backup>` and the data folder path replaced by `<folder>`, and exit with code 1. It never prints a full path or any record content.

After a successful restore, start the server again as usual. If it prints that the old sign-ins could not be removed, delete `sessions.json` in the data folder first.

## Rehearse it

Before you need a restore, test that a backup comes back whole. Make an empty scratch folder, run the real backup command and then the real restore command into that empty folder:

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
node apps/server/src/record/restore-cli.ts <backup file> <empty data folder>
```

The backup command writes `<backup folder>/record-YYYYMMDD-HHMM.sqlite` and checks it. Pass that file to the restore command. On success the restore prints `restored, check ok`, and the scratch folder holds a restored `record.sqlite` that passes the integrity check. The test `apps/server/test/journey-restore.test.ts` runs these two commands on a seeded record, restores it into an empty folder, and checks through the server that every item, source, kind, date and search result is the same as before. It also checks that a folder already holding a kept record for that time, or a record still open, is refused, and that a backup with one byte changed is refused and leaves the folder empty.

Remove the scratch folder when you are done. The restore command only reads the backup, so the backup and your live data folder stay as they were.

*Checked against the code on the 29th of December 2026.*
