---
title: Backups
description: Keeping a whole copy of the record
sidebar:
  order: 7
---

A backup is a whole, consistent copy of the record you can open on its own. It is made while the server is running.

## The command

Run this from the repository root on the Record machine:

```
node apps/server/src/record/backup-cli.ts <data folder> <backup folder>
```

`<data folder>` is the folder that holds `record.sqlite`. `<backup folder>` is where the new backup file goes. With `--help` or `-h` the command prints help and exits with code 0. With a different number of arguments it prints `usage: node apps/server/src/record/backup-cli.ts <data folder> <backup folder>` to standard error and exits with code 2.

## What it checks first

`backupRecord(dataDir, destDir, now)` in `apps/server/src/record/backup-cli.ts` does this in order:

1. It reads the size of `<data folder>/record.sqlite`. This fails if the data folder or `record.sqlite` is missing.
2. It reads the free space in the backup folder. The folder must already exist. It needs at least twice the size of the record file (`enoughSpace` in the same file: free bytes must be at least `record bytes * 2`). If not, it throws `not enough free space for a backup` and writes nothing.
3. It names the new file `<backup folder>/record-YYYYMMDD-HHMM.sqlite`, using the current time in UK time (`Europe/London`). A backup is never overwritten: if that file already exists, the command refuses, so two runs in the same minute do not both succeed.
4. It opens the record in the data folder without changing how it is stored, copies it with `backupTo`, then closes the record. `backupTo(db, file)` in `apps/server/src/record/backup.ts` uses SQLite's `VACUUM INTO`, so the copy holds everything the record had at that moment, not a half-written file. It sets the copy's permissions to owner read and write only (`600`) and returns `{ bytes }`, the copy's size.
5. It opens the copy read-only and runs `checkRecord` from `apps/server/src/record/integrity.ts`. The check tests SQLite integrity, foreign keys, that the schema version is the one this code expects, and that every expected table is present. A record an older AGNTI made is copied as it is, and its copy is checked for soundness alone.
6. It returns `{ file, bytes, ok, problems }`: the backup file, its size in bytes, and the check result and its problem list.
7. When the check passed, it writes `<data folder>/backup-marker.json` with owner read and write only (`600`). The marker holds the time of the backup, the backup file's name (not its full path) and its size in bytes. A backup that fails its check writes no marker and leaves an older marker alone.

The copy goes in the backup folder as `record-YYYYMMDD-HHMM.sqlite`. If the check fails, the copy is left in the backup folder and the command exits with code 1.

## The marker and the System screen

The marker lives beside the record in the data folder, as `backup-marker.json`. The server reads it for the **Last backup** row on the System screen. With a valid marker, the row shows when that backup was made in the app's date words, such as `yesterday at 04:15`. When there is no marker, or it cannot be read or parsed, or its time is in the future, the server knows of no backup and the row shows `none yet`. Reading the marker never makes the server fail, and `/api/health` does not change.

Restoring a record removes any old marker in the data folder, so a restore never looks like a new backup. The next successful backup writes a new marker.

## What it refuses

`backupTo(db, file)` throws a plain-words error and writes nothing when:

- the path is relative (`The backup path must be absolute.`);
- the path does not end in `.sqlite` (`The backup path must end in .sqlite.`);
- the folder does not exist (`The backup folder does not exist.`);
- the file already exists (`The backup file already exists. A backup is never overwritten.`);
- the folder is inside a git repository (`The backup folder must not be inside a git repository.`). It checks the folder and every parent for `.git`, both as written and as resolved, so a link that points into a repository is refused too and a copy of the record is never committed with project files.

Through the command, the generated path is always absolute and ends in `.sqlite`. The command refuses, changes nothing and exits with code 1 when:

- the data folder or its `record.sqlite` is missing;
- the backup folder is missing;
- the free space in the backup folder is less than twice the size of the record file (`not enough free space for a backup`);
- a backup file with that minute's name already exists;
- the backup folder, or any parent, holds `.git`; a link that points into a repository is refused too.

With a different number of arguments it prints the usage line to standard error and exits with code 2.

## What you see when it worked

On success the command prints one line to standard output:

```
backed up: record-YYYYMMDD-HHMM.sqlite, <n> KB, check ok
```

`<n>` is the copy size in KB, rounded to a whole number, and the command exits with code 0. It never prints a full path or any record content.

If the copy was written but its check failed, it prints:

```
backed up: record-YYYYMMDD-HHMM.sqlite, <n> KB, check FAILED: <n> problem(s)
```

and exits with code 1. On any other error it prints the plain-words error message to standard error, with the data folder and backup folder paths replaced by `<folder>`, and exits with code 1.

## Test your backup

To check that a backup restores and passes its check without touching the live record, restore it into an empty scratch folder outside every repository. Create one under the system temporary folder:

```
scratch="$(mktemp -d)"
node apps/server/src/record/restore-cli.ts <backup file> "$scratch"
```

Point the command at the backup and at `"$scratch"`, never at your live data folder. The restore command opens the backup read-only, checks it, copies it to `"$scratch/record.sqlite"` with owner read and write only (`600`), and checks the restored copy again. It leaves the backup and the live record unchanged. Because the scratch folder has no old record, it renames nothing.

On success it prints `restored, check ok` and exits with code 0. If the backup or restored copy fails its check, it prints `check FAILED: <n> problem(s)` and exits with code 1. With a different number of arguments the restore command prints its usage line to standard error and exits with code 2. Remove the scratch folder with `rm -rf "$scratch"` when you no longer need it.

## Running it nightly

On a Mac, `deploy/record/agnti-backup.plist.example` is a launchd user agent example that runs this same backup command at 02:30 each night. AGNTI does not install it for you: copy, edit and load it yourself. See [Nightly backup](/run/nightly-backup/) for the steps.

*Checked against the code on the 28th of December 2026.*
