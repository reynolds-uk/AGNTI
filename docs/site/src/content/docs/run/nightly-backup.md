---
title: Nightly backup
description: Running a backup of the record every night
sidebar:
  order: 10
---

On a Mac you can run a backup of the record every night with a launchd user agent. The example file is `deploy/record/agnti-backup.plist.example`. It runs the backup command at 02:30 each night as you, the user who owns the data folder, and never as root.

## The command it runs

The example's `ProgramArguments` run:

```
/usr/local/bin/node /Users/example/agnti/apps/server/src/record/backup-cli.ts /Users/example/.agnti-data /Users/example/agnti-backups
```

It runs the same command as the one on [Backups](/run/backups/), with absolute paths because launchd does not start in your repository folder. Change these paths to match your machine. If `command -v node` shows a different path for Node, change `/usr/local/bin/node` too.

## What each run does and checks first

The job runs `backup-cli.ts` with the data folder and the backup folder from the example. The data folder must already exist and hold `record.sqlite`. The backup folder must already exist and must be outside every repository, so a copy of the record is never committed with project files.

Before copying, each run checks:

- the size of `<data folder>/record.sqlite`, so the data folder and its record must exist;
- the free space in the backup folder, which must be at least twice the size of the record file so there is room for the whole copy. If it is not, the command refuses with `not enough free space for a backup` and writes nothing;
- that `<backup folder>/record-YYYYMMDD-HHMM.sqlite`, named by the current time in UK time (`Europe/London`), does not already exist. A backup is never overwritten, so an earlier copy cannot be lost and two runs in the same minute do not both succeed;
- that the backup folder, or any parent, does not hold `.git`. If it does, the command refuses with `The backup folder must not be inside a git repository.`

Then it opens the record, writes one new whole copy with SQLite's `VACUUM INTO`, sets the copy to owner read and write only (`600`), closes the record, opens the copy read-only and runs `checkRecord` from `apps/server/src/record/integrity.ts`. That check tests SQLite integrity, foreign keys, the schema version and that every expected table is present. When the check passes, it writes `<data folder>/backup-marker.json` with owner read and write only (`600`). A backup that fails its check writes no marker and leaves an older marker alone.

The copy goes in the backup folder as `record-YYYYMMDD-HHMM.sqlite`.

## What you see when it worked

The job writes its output to `backup.log` in the backup folder. On success, one line is added:

```
backed up: record-YYYYMMDD-HHMM.sqlite, <n> KB, check ok
```

`<n>` is the copy size in KB, rounded to a whole number. The command exits with code 0. It never prints a full path or any record content.

If the copy was written but its check failed, the line is:

```
backed up: record-YYYYMMDD-HHMM.sqlite, <n> KB, check FAILED: <n> problem(s)
```

The command exits with code 1 and leaves the new copy in the backup folder. On any other error it writes the plain-words error message to `backup.log`, with folder paths replaced by `<folder>`, and exits with code 1.

## The paths to change

Copy the example to `~/Library/LaunchAgents/ai.agnti.backup.plist`, then change every `/Users/example` path to match your machine:

- `/usr/local/bin/node` — the Node program, if `command -v node` shows another path;
- `/Users/example/agnti/apps/server/src/record/backup-cli.ts` — the backup command in your repository;
- `/Users/example/.agnti-data` — the data folder holding the record;
- `/Users/example/agnti-backups` — the backup folder for the files and `backup.log`. It appears in `ProgramArguments`, `StandardOutPath` and `StandardErrorPath`.

The data folder must hold `record.sqlite`. The backup folder must already exist and must be outside every repository.

## Starting the job

After copying and editing the file, load it as the user who owns the data folder, not with `sudo` and not as root:

```
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ai.agnti.backup.plist
```

## Reading the log

The job writes its output to `backup.log` in the backup folder. Each run adds one line: `backed up: <name>, <size> KB, check ok` when the backup and its check succeed, the `check FAILED` line when the check finds a problem, or the plain error message when the run cannot start.

## Old backups

Old backups are not removed, so the backup folder grows with each run. Clear out old files yourself when you no longer need them.

*Checked against the code on the 27th of December 2026.*
