---
title: Bringing in a folder of notes
description: "Writing a pack.json for a folder of Markdown notes you already have, then checking and loading it."
sidebar:
  order: 15
---

If your notes are already a folder of Markdown files, this command can write one `pack.json` there so the pack loader can bring them in. It reads local files only, changes no notes and uses no network.

## Write the manifest

Run this on the Record machine:

```
node apps/server/src/packs/from-folder-cli.ts --folder <notes folder> [--project <name>] [--life work|personal] [--confidential] [--write]
```

`--folder` is required; `--life` defaults to `personal`. `--project` puts the imported items in that project and `--confidential` marks them confidential. Without `--write`, it writes nothing: it prints the `pack.json` it would write and the two `next:` commands. With `--write`, it writes `pack.json` with owner-only permissions and refuses if one already exists. It never changes a note.

Hidden files and folders such as `.obsidian` and `.trash` are left out, and symbolic links are skipped and listed rather than followed. Up to 500 Markdown files are listed, each at most 1 MB and 20 MB in all. Files left out because of a link, an invalid path, unreadable contents or a size or count limit are listed as `left out <path>: <reason>`. A folder with no Markdown files is refused.

## Check and load

Run it with `--write`, then run the two commands it prints:

```
node apps/server/src/packs/cli.ts check <notes folder>
node apps/server/src/packs/cli.ts <notes folder> <data folder>
```

The first checks the pack without touching the record. The second creates `<data folder>` if it is missing and loads the pack into it. Rerunning skips unchanged files.

## What the notes may hold

Each Markdown file in the folder is listed with kind `note`, so every loaded item is a note. The loader reads a line that starts with `- ` at the left edge as an item; a line indented by two or more spaces continues the item above, joined with a space. Any other line ends the item and is not read. A front matter block opened by `---` on the first line and closed by `---` or `...` is skipped. A code block opened and closed by three backticks or three tildes at the left edge is skipped too.

## What it never touches

The tool only adds `pack.json` when it is missing and `--write` is given. It never edits, moves or deletes your notes, and never overwrites an existing manifest.

See [Loading a knowledge pack](/run/packs-import/) for the pack format and refusals.

## Not yet

The pack loader does not yet strip task boxes or callout markers, turn wikilinks and embeds into plain words, or read tags and aliases from front matter.

*Checked against the code on the 27th of December 2026.*
