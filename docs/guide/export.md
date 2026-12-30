# Take everything out

```
cd ~/agnti
AGNTI_DATA_DIR=~/.agnti-data node apps/server/src/record/export-all-cli.ts --to ~/my-notes
```

The folder must be new or empty. You get:

- one Markdown page for each project;
- `record.json`, with every note and every field;
- your conversations, with the files and pictures you added.

Add `--as notes` for one Markdown file for each note, which opens in Obsidian. Confidential notes are left out unless you add `--include-confidential`.

Your calendars and your mail are not in it, because AGNTI only reads them.

Nothing in AGNTI is changed or deleted.
