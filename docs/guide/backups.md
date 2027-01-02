# Backups

A backup is a whole copy of your notes and conversations in one file.

**AGNTI makes one every night,** after four in the morning, checks that it is whole, and keeps the last seven. If the computer slept, the copy is made during the day. Open **System**, then **Your notes**, to see when the last one was made. **Make one now** there makes one at once.

They are files in `~/.agnti-data/backups`. They help when your notes are damaged. They don't help when the computer breaks or is stolen, so **have a copy on another disk too.**

A backup is not encrypted by AGNTI. It does not hold your AIs' keys, the key to GitHub, your calendars and mailboxes and what was read from them, or changes to your software that still wait for you. What you delete in AGNTI stays in these copies until they are replaced.

## On another disk too

1. Connect a disk to the computer AGNTI runs on.
2. Under **Backups**, choose it in the list. If it isn't there, press **Look again**.

On that disk AGNTI makes a folder **AGNTI backups**, and in it one of its own, whose name begins with "from". It puts a copy there each night and keeps the last 14. It never touches the copies of another AGNTI, such as the one on a computer that broke. **Whoever has the disk can read them.** When the disk isn't connected, AGNTI says so and goes on when it is back. macOS may ask whether the program may use the disk: allow it. This is new, and has been tested with folders that stand in for a disk, not with a real one yet.

Copies on that disk are yours. **Stop, or choose another** leaves them where they are.

## With a command

For any other place, such as a folder that your cloud drive takes care of:

```
cd ~/agnti
mkdir -p ~/agnti-backups
node apps/server/src/record/backup-cli.ts ~/.agnti-data ~/agnti-backups
```

AGNTI can go on running. The command checks the copy before it says that it worked. To have it run by itself on a Mac, change the folders in [the example job](../../deploy/record/agnti-backup.plist.example). On Linux, `cron` can run it. Old copies made this way are not taken away.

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
