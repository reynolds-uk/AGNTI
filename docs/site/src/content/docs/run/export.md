---
title: Taking everything out
description: Writing the whole record as plain files
sidebar:
  order: 14
---

The export command writes the whole record as plain files: one Markdown page per project and one for items in no project by default, or one note per item with `--as notes`, plus `record.json` holding every exported item with every field and `settings.json` holding the non-secret settings changed in the app. It reads the record without changing it, writes local files only, and opens no network connection. AGNTI need not be running.

## The command

Run this on the Record machine from the repository root:

```
AGNTI_DATA_DIR=<data folder> node apps/server/src/record/export-all-cli.ts --to <folder> [--as notes] [--include-confidential]
```

`<data folder>` holds `record.sqlite`; set it with `AGNTI_DATA_DIR`. `--to <folder>` is required: the folder must not be a symbolic link and must sit outside every repository; it must not exist or must be empty, and nothing is ever overwritten. `--as` takes `record` (the default) or `notes`. `--include-confidential` also writes confidential items; without it they are left out and their count is printed. `--help` or `-h` prints usage and exits 0.

## Taking the record out as notes

Add `--as notes` to write one folder per project (and one `no-project` folder for items in no project), with one Markdown file per item. Project folder names are made safe the same way as project page names. Drop the resulting folder into a notes app such as Obsidian and open it as a vault; each item is its own note.

Every note starts with a YAML front-matter block holding `kind`, `said` (the date it was said when set, else the moment it was saved, as ISO text), `project`, `source` (the source's title), `status` (`current`, `superseded` or `undone`) and `agnti-id`. The item's text follows unchanged. File names take up to the first five words of the text and end with the item's id so they stay short, safe on every system and distinct. A superseded note has a `[[wikilink]]` to the note that replaced it, and that newer note links back; links to confidential items left out of the export are omitted. `record.json` is written in the export folder.

## What the folder holds

Each project gets a Markdown file named from the project name: letters, digits, spaces, dots, dashes and underscores are kept, every other character becomes a dash, leading and trailing dots and spaces are dropped, and a suffix is added if two names would collide. The name is cut to 200 bytes, and a name Windows reserves such as `CON` or `COM1` gets a leading underscore. Items in no project go to `no-project.md`. Each item sits under a heading with its kind and the date it was said in plain words, then its source, origin and whether it is current, superseded (with what replaced it) or undone. A current item's text is a list item (with continuation lines indented two spaces) so the page can be read back as a pack; a superseded or undone item's text is quoted. `record.json` holds the format number (`format`), the record schema number (`schema`) and every exported item with every field, dates as ISO text. `settings.json` holds `changed`, every non-secret setting changed in the app with its `name`, `value` and when it last changed (`changedAt`), and `registry`, the `name`, `group` and `default` of every non-secret setting. When you have conversations in Chat, `conversations.md` holds them to read and `conversations.json` to load elsewhere, with the words of the files you added; the pictures you added are in the folder `conversation-pictures`; an answer that rests on a confidential item is left out unless you ask for confidential items, and `turnsLeftOut` counts them. `settings.json` never holds a secret value, the file path of a secret or a value from the environment. Files have owner-only permissions.

## What does not come back

A pack gives every item one kind from its file entry and does not carry the date an item was said, its origin, its original source or the status of superseded and undone items.

The command prints one `wrote <name>` line per file, then a totals line such as:

```
exported 4 files, 12 items, 2 confidential left out
```

With `--include-confidential`, the totals line ends after `items`.

It exits 0 on success, 1 when refused with a plain reason, or 2 for bad usage.

## Taking one project out as a pack

To write one project back out as a pack folder, run:

```
node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]
```

It writes `pack.json` and one Markdown file per kind. It leaves out items taken back and items superseded, so after a correction or a move only the current version leaves, and it leaves out confidential items unless `--confidential` is given. The output folder must not be a symbolic link, must not exist or must be empty, and, like the data folder, must sit outside every repository. Its `pack.json` holds `files` as an object, not a list, so the check and load commands refuse it. See [Loading a knowledge pack](/run/packs-import/#exporting-a-project-as-a-pack).

See [Backups](/run/backups/) and [Restore](/run/restore/).

*Checked against the code on the 28th of December 2026.*
