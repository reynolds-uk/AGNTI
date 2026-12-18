---
title: Restore
description: Putting a backup back in place safely
sidebar:
  order: 9
---

Use a restore when the record is damaged or you need to go back to an earlier copy. Stop the server first. The command never deletes anything: it checks the backup, keeps the old record beside the new one, and only then puts the backup in place.

## The command

Run this on the Record machine, with the server stopped:

```
node apps/server/src/record/restore-cli.ts <backup file> <data folder>
```

The backup file is the `.sqlite` file made by the backup command. The data folder is the folder that holds `record.sqlite`.

## What it refuses

The command in `apps/server/src/record/restore-cli.ts` throws a plain-words error and changes nothing when:

- the backup is not an existing file ending in `.sqlite`, or the data folder is not an existing folder;
- the data folder or any parent holds `.git` (the data folder must be outside every repository);
- `<data folder>/record.sqlite-wal` exists (stop the server first; the file is there while the record is open);
- the backup fails its check (`checkRecord` in `apps/server/src/record/integrity.ts`).

Before touching the data folder it opens the backup read-only and runs the check. If the check fails, nothing is changed.

## The old record is kept

If `<data folder>/record.sqlite` already exists, it is renamed, not deleted, to `record-before-restore-YYYYMMDD-HHMM.sqlite` in the same folder, using UK time. If a file with that name already exists, the command refuses rather than overwrite it. You can move or keep that file as your record of what was there before.

The backup is then copied into place as `record.sqlite` with owner read and write only (`600`), and the restored file is checked again.

## What it prints

On success it prints `restored, check ok`, with `old record kept as <name>` when an old record was renamed. It prints `check FAILED: <n> problem(s)` and exits with code 1 if the restored file fails its check. Errors also exit with code 1 and never print a full path or any record content.

After a successful restore, start the server again as usual.

<!-- checked against the code: 17th December -->
