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

The command writes `"readAs": "notes"` in `pack.json`. The key is optional; the only value allowed is `notes`, and anything else is refused with `readAs must be "notes"` (the check command adds how to mend it).

With `"readAs": "notes"`, the loader reads each Markdown file by the notes rules and lists it with kind `note`, so every loaded item is a note. A line that starts with `- `, `* ` or `+ ` at the left edge starts an item; a line indented by two or more spaces continues the item above, joined with a space. Any other line ends the item and is not read. A task box is dropped, so `- [ ] Ring the plumber` loads as "Ring the plumber". A wikilink reads as its page or its shown words: `[[Kitchen plan]]` as "Kitchen plan", and `[[People/Sam Carter|Sam]]` as "Sam". An embed reads as its file's name: `![[attachments/worktop.png]]` as "worktop.png". Inline code is left as written, and an item left with no words is not kept. A front matter block opened by `---` on the first line and closed by `---` or `...` is skipped. A code block opened and closed by three backticks or three tildes at the left edge is skipped too.

A `pack.json` without `readAs` is read exactly as before: only `- ` starts an item, and task boxes, wikilinks and embeds stay in the words. A pack AGNTI exported never has the key, so what it wrote reads back as written. A `pack.json` made from a notes folder before this change has no key either; to have those notes read by the notes rules, move the old `pack.json` aside and make it again.

## What it never touches

The tool only adds `pack.json` when it is missing and `--write` is given. It never edits, moves or deletes your notes, and never overwrites an existing manifest.

See [Loading a knowledge pack](/run/packs-import/) for the pack format and refusals.

## Not yet

Still not read: tags and aliases in front matter; callout blocks (lines that start with `>`) are not items and are not read.

*Checked against the code on the 27th of December 2026.*
