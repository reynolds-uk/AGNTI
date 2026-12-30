# Backups

A backup is a whole copy of your notes and conversations in one file. AGNTI can go on running while it is made. `setup` does not make one for you, so set it up yourself.

```
cd ~/agnti
mkdir -p ~/agnti-backups
node apps/server/src/record/backup-cli.ts ~/.agnti-data ~/agnti-backups
```

The command checks the copy before it says that it worked. **System** shows when the last one was made.

Keep a copy on another disk or computer as well. The [technical reference](reference.md) has a nightly job for a Mac and for Linux.

A backup is not encrypted by AGNTI, and does not hold your AIs' keys, the key to GitHub, your calendars and their addresses, your mailboxes and what was read from them, or changes to your software that still wait for you.

## Restore

Stop AGNTI, then restore into an empty folder:

```
~/agnti/setup off
cd ~/agnti
node apps/server/src/record/restore-cli.ts --help
```

The command refuses a backup that was changed, and a folder that is in use. It never writes over your notes. Afterwards each device signs in with the code again and sets up Face ID again.

## When the record is damaged

When AGNTI does not start and says "file is not a database" or "database disk image is malformed":

```
~/agnti/setup off
cd ~/agnti
node apps/server/src/record/restore-cli.ts <your newest backup> ~/.agnti-data
~/agnti/setup
```

Your damaged record is kept beside the restored one, as `record-before-restore-` and the date. Keep every file with that name until you know that nothing is missing. What you wrote after the backup is only in there.

If it says "Stop the server first", something still has the record open: AGNTI in another window, or a backup that is running.
