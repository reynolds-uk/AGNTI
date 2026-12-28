---
title: Taking everything out
description: Writing the whole record as plain files
sidebar:
  order: 14
---

The export command writes the whole record as plain files: one Markdown page per project and one for items in no project, plus `record.json` holding every item with every field. It reads the record without changing it, writes local files only, and opens no network connection. AGNTI need not be running.

## The command

Run this on the Record machine from the repository root:

```
AGNTI_DATA_DIR=<data folder> node apps/server/src/record/export-all-cli.ts --to <folder> [--include-confidential]
```

`<data folder>` holds `record.sqlite`; set it with `AGNTI_DATA_DIR`. `--to <folder>` is required: the folder must not exist or must be empty, and nothing is ever overwritten. `--include-confidential` also writes confidential items; without it they are left out and their count is printed. `--help` prints usage and exits 0.

## What the folder holds

Each project gets a Markdown file named from the project name, with anything except letters, digits, spaces, dots, dashes and underscores replaced, and a suffix if two names would collide. Items in no project go to `no-project.md`. Each item sits under a heading with its kind and the date it was said in plain words, then its source, origin and whether it is current, superseded (with what replaced it) or undone. `record.json` holds the format number (`format`), the record schema number (`schema`) and every exported item with every field, dates as ISO text. Files have owner-only permissions.

The command prints one `wrote <name>` line per file, then a totals line such as:

```
exported 4 files, 12 items, 2 confidential left out
```

It exits 0 on success, 1 when refused with a plain reason, or 2 for bad usage.

See [Backups](/run/backups/) and [Restore](/run/restore/).
