# Backups

A backup is a whole copy of your notes and conversations in one file. AGNTI can go on running while it is made. `setup` does not make one for you, so set it up yourself.

```
cd ~/agnti
mkdir -p ~/agnti-backups
node apps/server/src/record/backup-cli.ts ~/.agnti-data ~/agnti-backups
```

The command checks the copy before it says that it worked. **System**, **Status** shows when the last one was made.

Keep a copy on another disk or computer as well. [Nightly backup](../site/src/content/docs/run/nightly-backup.md) has a job for a Mac. On Linux, `cron` can run the same command.

A backup is not encrypted by AGNTI, and does not hold your AIs' keys, the key to GitHub, your calendars and their addresses, your mailboxes and what was read from them, or changes to your software that still wait for you.

## Restore

When the file with your notes is damaged, AGNTI does not start and says "file is not a database" or "database disk image is malformed". Put your newest backup in its place, as you also do on a new computer:

```
~/agnti/setup off
cd ~/agnti
node apps/server/src/record/restore-cli.ts <your newest backup> ~/.agnti-data
~/agnti/setup
```

The command refuses a backup that is damaged, or made by a newer AGNTI than this one. It never writes over your notes: what was there is kept beside them, in a file whose name starts `record-before-restore`. Keep it until you know that nothing is missing. What you wrote after the backup is only in there.

Afterwards each device signs in with the code again and sets up Face ID again.

If it says "Stop the server first", something still has your notes open: AGNTI in another window, or a backup that is running.
