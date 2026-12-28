---
title: Bringing in a folder of notes
description: "Writing a pack.json for a folder of Markdown notes you already have, then checking and loading it."
sidebar:
  order: 15
---

If your notes are already a folder of Markdown files, this command writes one `pack.json` there so the pack loader can bring them in. It reads local files only, changes no notes and uses no network.

## Write the manifest

Run this on the Record machine:

```
node apps/server/src/packs/from-folder-cli.ts --folder <notes folder> [--project <name>] [--life work|personal] [--confidential] [--write]
```

`--folder` is required; `--life` defaults to `personal`. Without `--write`, it only prints the `pack.json` it would write. With `--write`, it writes `pack.json` with owner-only permissions and refuses if one already exists. It never changes a note.

Hidden folders such as `.obsidian` and `.trash` are left out, and links are never followed. Up to 500 Markdown files are listed, each at most 1 MB and 20 MB in all; files left out are listed with the reason.

## Check and load

Add `--write`, then run the two commands it prints:

```
node apps/server/src/packs/cli.ts check <notes folder>
node apps/server/src/packs/cli.ts <notes folder> <data folder>
```

The first checks the pack without touching the record. The second loads it into `<data folder>`. Rerunning skips unchanged files.

## What the notes may hold

Front matter is skipped, and its `tags` and `aliases` are read when there is a place for them. Wikilinks keep their shown words, embeds keep their file's name, and tags, callouts and task boxes are understood. Code blocks are never scanned for items.

## What it never touches

The tool only adds `pack.json` when missing. It never edits, moves or deletes your notes, and never overwrites an existing manifest.

See [Loading a knowledge pack](/run/packs-import/) for the pack format and refusals.
