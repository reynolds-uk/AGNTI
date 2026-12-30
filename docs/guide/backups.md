# Backups

A backup is a whole copy of your notes and conversations in one file.

**AGNTI makes one every night,** after four in the morning, and keeps the last seven. They are in `~/.agnti-data/backups`, and their names begin with `nightly`. If the computer slept, the copy is made during the day. AGNTI checks each one before it counts. **System**, **Status** shows the last **Nightly copy**, and apart from it the **Last backup** you made yourself.

These copies help when your notes are damaged. They do not help when the disk breaks or the computer is stolen, so **keep a copy somewhere else as well:** another disk, or a folder that your own backup program or cloud drive takes care of. What you delete in AGNTI stays in these copies for a week.

A backup is not encrypted by AGNTI, and does not hold your AIs' keys, the key to GitHub, your calendars and their addresses, your mailboxes and what was read from them, or changes to your software that still wait for you.

## Make one yourself

AGNTI can go on running while it is made. Give the folder where you want it, for example on another disk:

```
cd ~/agnti
mkdir -p ~/agnti-backups
node apps/server/src/record/backup-cli.ts ~/.agnti-data ~/agnti-backups
```

The command checks the copy before it says that it worked.

## Somewhere else, every night

On a Mac, copy [the example job](../../deploy/record/agnti-backup.plist.example) to `~/Library/LaunchAgents/ai.agnti.backup.plist`. In the copy, change each `/Users/example/` to your own folder, and `/usr/local/bin/node` if `command -v node` gives another place. Then start it:

```
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ai.agnti.backup.plist
```

It runs at 02:30. On Linux, `cron` can run the command above. Old backups are not taken away, so clear them out now and then.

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
