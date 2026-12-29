---
title: Bringing in a folder of notes
description: "Writing a pack.json for a folder of Markdown notes you already have, then checking and loading it."
sidebar:
  order: 15
---

For a few files, use [Bring in notes](/use/bring-in-notes/) in the app instead. It needs no command, and brings in paragraphs as well as lists.

If your notes are already a folder of Markdown files, this command can write one `pack.json` there so the pack loader can bring them in. It reads local files only, changes no notes and uses no network.

Two things to know before you start. Only bullet points and numbered lines become items, unless you add `--paragraphs` to the first command: headings, ordinary paragraphs, quoted blocks and code blocks are left out, and each command says how many lines it left out of each file. And the notes folder must be outside every git repository: if your notes are kept in one, copy the folder out first.

```
node apps/server/src/packs/from-folder-cli.ts --folder ~/notes --project "My notes" --write
node apps/server/src/packs/cli.ts check ~/notes
node apps/server/src/packs/cli.ts ~/notes ~/.agnti-data
```

Replace `~/notes` with your folder. Each command prints one line for each file that loses lines, for example:

```
prose.md: 0 items, 2 lines left out because they are not bullet points or numbered lines
```

If a file you need says `0 items`, make `pack.json` again with `--paragraphs`, or put `- ` in front of the lines you want to keep, then run the check again. The words that were left out are never printed. Blank lines, lines with no words in them and front matter are not counted.

## Write the manifest

Run this on the Record machine:

```
node apps/server/src/packs/from-folder-cli.ts --folder <notes folder> [--project <name>] [--life work|personal] [--confidential] [--paragraphs] [--write]
```

`--folder` is required; `--life` defaults to `personal`. `--project` puts the imported items in that project and `--confidential` marks them confidential. `--paragraphs` brings in paragraphs too. `--help` prints the usage. Without `--write`, it writes nothing: it prints the `pack.json` it would write and the two `next:` commands, with a line for each file that loses lines before them. With `--write`, it writes `pack.json` with owner-only permissions, prints `wrote pack.json`, the same lines and the two `next:` commands, and refuses if one already exists. With or without `--write`, a notes folder inside a git repository is refused before anything is written, with `the notes folder is inside a repository; move or copy the notes folder outside any repository and run again`. It never changes a note.

Hidden files and folders such as `.obsidian` and `.trash` are left out, and symbolic links are skipped and listed rather than followed. Files that are not `.md` are ignored. Up to 500 Markdown files are listed, each at most 1 MB and 20 MB in all. Files left out because of a link, an invalid path, unreadable contents or a size or count limit are listed as `left out <path>: <reason>`. A folder with no Markdown files is refused.

## Check and load

Run it with `--write`, then run the two commands it prints:

```
node apps/server/src/packs/cli.ts check <notes folder>
node apps/server/src/packs/cli.ts <notes folder> <data folder>
```

The first checks the pack without touching the record and prints `pack <name>: <files> files, <items> items`, a line for each file that had lines left out, then `ready to load`, or a `problem:` line and exits 1. The second creates `<data folder>` if it is missing, loads the pack into it and prints `pack <name>: <files> files, <items> items, <skipped> unchanged` and the same lines about what was left out; rerunning skips unchanged files, and when every file is unchanged only the first line is printed. A refusal starts with `refused:`.

## What the notes may hold

The command writes `"readAs": "notes"` in `pack.json`. The key is optional; the values allowed are `notes` and `paragraphs`, and anything else is refused with `readAs must be "notes" or "paragraphs"` (the commands add how to mend it).

With `"readAs": "notes"`, the loader reads each listed Markdown file by the notes rules and keeps that file entry's `kind`; the command writes `note` for every file, so every item it loads is a note. A line that starts with `- `, `* `, `+ `, or a number followed by `.` or `)` and a space, with any spaces or tabs before it, starts an item; the number is up to nine digits. A line indented by two or more spaces or a tab that is not a new item continues the item above, joined with a space. Any other line ends the item and is not read. Rule lines and code blocks are skipped: a code block opened by three or more backticks or tildes, with up to three spaces before them, is skipped until a line of the same mark closes it. A task box is dropped, so `- [ ] Ring the plumber` loads as "Ring the plumber". A wikilink reads as its page or its shown words: `[[Kitchen plan]]` as "Kitchen plan", and `[[People/Sam Carter|Sam]]` as "Sam". An embed reads as its file's name: `![[attachments/worktop.png]]` as "worktop.png". A comment `%%...%%` is dropped; a link reads as its label; a picture reads as its alt words or, when blank, its file's name; footnote marks are dropped; emphasis and highlight marks are removed, with marks inside a word left alone. Inline code is left as written, and an item left with no words is not kept. A front matter block opened by `---` on the first line and closed by `---` or `...` is skipped.

With `--paragraphs` the command writes `"readAs": "paragraphs"`. Lists are read in the same way, and each paragraph is an item too: its wrapped lines are joined with a space, and an empty line ends it. The words of a quoted block come in without its marks. Each row of a table is an item, with each cell after the name of its column, and a task starts with `To do:` or `Done:`. Code blocks, pictures on their own and link addresses are left out, and the line about them says `because they are code, pictures or the addresses of links`. Read either way, each item keeps the headings it stands under in its passage. A file the record already holds is skipped as unchanged, so its paragraphs do not come in by loading the pack again. [Bring in notes](/use/bring-in-notes/) does bring them in, and leaves alone the notes from that file that are already here, as long as the file has not changed.

A `pack.json` without `readAs` is read as before: only `- ` at the left edge starts an item, continuation lines indented two or more spaces join it, and task boxes, links, wikilinks and embeds stay in the words; a front matter block and code blocks are skipped. A pack AGNTI exported never has the key, so what it wrote reads back as written. A `pack.json` made from a notes folder before this change has no key either; to have those notes read by the notes rules, move the old `pack.json` aside and make it again.

## What it never touches

The tool only adds `pack.json` when it is missing and `--write` is given. It never edits, moves or deletes your notes, and never overwrites an existing manifest.

See [Loading a knowledge pack](/run/packs-import/) for the pack format and refusals.

## Not yet

Still not read: headings; tags and aliases in front matter; and, without `--paragraphs`, ordinary paragraphs and callout blocks (lines that start with `>`), so a note written as prose loads as no items. The commands say how many lines they left out of each file, and not which lines.

*Checked against the code on the 29th of December 2026.*
