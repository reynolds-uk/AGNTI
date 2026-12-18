---
title: Nightly backup
description: Running a backup of the record every night
sidebar:
  order: 10
---

On a Mac you can run a backup of the record every night with a launchd user agent. The example file is `deploy/record/agnti-backup.plist.example`. It runs `node apps/server/src/record/backup-cli.ts` at 02:30 each night as you, the user who owns the data folder, and never as root.

## What the example does

Each run writes one new backup file to the backup folder, named by UK time. It never overwrites an existing backup, and it checks the copy after writing it. If the check fails, the command exits with code 1.

## The paths to change

Copy the example to `~/Library/LaunchAgents/`, then change every `/Users/example` path to match your machine:

- `/Users/example/agnti/apps/server/src/record/backup-cli.ts` — the backup command in your repository;
- `/Users/example/.agnti-data` — the data folder holding the record;
- `/Users/example/agnti-backups` — the backup folder for the files and `backup.log`.

The backup folder must already exist and must be outside every repository.

## Starting the job

After copying and editing the file, load it:

```
launchctl load ~/Library/LaunchAgents/ai.agnti.backup.plist
```

## Reading the log

The job writes its output to `backup.log` in the backup folder. Each run adds one line: `backed up: <name>, <size> KB, check ok` when the backup and its check succeed, or a line ending `check FAILED` when the check finds a problem.

## Old backups

Old backups are not removed, so the backup folder grows with each run. Clear out old files yourself when you no longer need them.

<!-- checked against the code: 17th December -->
