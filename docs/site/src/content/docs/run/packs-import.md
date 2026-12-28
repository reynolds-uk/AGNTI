---
title: Loading a knowledge pack
description: "The command that loads a Project Pack on the Record machine, what each line means, and every refusal with its fix."
sidebar:
  order: 12
---

A knowledge pack is a folder holding a `pack.json` manifest and the Markdown files it lists. Loading a pack is done once from the command line on the Record machine. The command reads local files only and opens no network connection. Both folders must sit outside any repository.

## The command

Run this on the Record machine:

```
node apps/server/src/packs/cli.ts <pack folder> <data folder>
```

`<pack folder>` holds `pack.json` and its Markdown files. `<data folder>` is the folder that holds the record; the command creates it if it is missing. On the Record machine, `deploy/record/import-pack.sh <pack folder>` runs the same command with the folder named by `AGNTI_DATA_DIR`.

To check a pack without loading it, run:

```
node apps/server/src/packs/cli.ts check <pack folder>
```

The check command does not open or create the record. It prints `pack <name>: <files> files, <items> items`, then one line for each file that had lines left out, then either `ready to load` or one `problem:` line for each problem, and exits with status 0 when the pack is ready or 1 when it is refused.

## What the lines mean

On a successful load the command prints one summary line:

```
pack <name>: <files> files, <items> items, <unchanged> unchanged
```

- `<name>` is the pack's name from `pack.json`.
- `<files>` is the number of files loaded in this run: new files and files whose contents changed since the last load.
- `<items>` is the number of list items added to the record in this run.
- `<unchanged>` is the number of files skipped because the record already holds a source with the same pack name and path and the same contents.

After it comes one line for each file that had lines left out, as `check` prints too:

```
<path>: <items> items, <lines> lines left out because they do not start with "- "
```

A heading, an ordinary paragraph and a line inside a code block are counted. Blank lines, lines with no words in them and front matter are not. With `readAs` set to `"notes"`, the reason is `because they are not bullet points or numbered lines`; with `"paragraphs"`, it is `because they are headings, tables, code or pictures`. When every file is unchanged, only the summary line is printed.

Unless `readAs` is set, a list item starts with `- ` at the left edge of a line; a line indented by two or more spaces continues the item above, joined with a space. A front matter block at the top of a file, between `---` on the first line and `---` or `...` on a later line, is skipped, and so is a fenced code block opened by three backticks or three tildes at the left edge.

On a load, the command never prints a note's text. Only the pack name, file names, counts and plain refusal messages appear.

It is safe to run twice. A second load of an unchanged pack prints `0 files, 0 items` and the unchanged file count, for example:

```
pack Garden Room: 0 files, 0 items, 2 unchanged
```

The whole load runs in one transaction. If loading fails, the record keeps nothing from that run.

## When a pack is refused

A refused load prints one line on standard error starting with `refused:`, writes nothing to the record, and exits with status 1. The line names the rule that was broken and what to do. The `check` command reports the same explanation on a `problem:` line and exits with status 1 without touching the record.

If the command's arguments are wrong, it prints a usage line on standard error and exits with status 2. `--help` or `-h` prints the three usage lines on standard output and exits 0.

### Folders and files

| What was refused | Rule it broke | What to do |
|---|---|---|
| The pack folder or data folder sits inside a repository, or is a link that leads into one | Packs and the record must stay outside every repository | Move that folder outside any repository and run again |
| The pack folder cannot be read | The pack folder must exist and be readable | Check the pack folder exists and can be read |
| `pack.json` is missing or cannot be read | A pack needs a readable `pack.json` in its folder | Put a readable `pack.json` in the pack folder and run again |
| `pack.json` is not valid JSON | The manifest must be valid JSON | Fix the JSON syntax (check commas, quotes and brackets) |
| `pack.json` is over 1 MB | The manifest may be at most 1 MB | Shorten `pack.json` to 1 MB or less |
| A listed file is missing | Every path in `pack.json` must name a file in the pack folder | Add that file to the pack folder or remove its entry from `pack.json` |
| A listed path is a symbolic link | Links are not allowed inside a pack | Replace the link with a real file inside the pack folder |
| A listed path is not a regular file | Every path must be a plain file | Use a plain `.md` file, not a folder |
| A listed file cannot be read | Every listed file must be readable | Check the file is readable and inside the pack folder |
| A listed file resolves outside the pack folder | Every file must stay inside the pack folder | Keep the file inside the pack folder with a path without `..` and no link on the way |
| A listed path starts with a drive letter | Paths must be relative, without a drive letter | Use a path relative to the pack folder in `pack.json` |
| A listed path contains a null character | A path must not contain an invalid character | Remove the invalid character from the path in `pack.json` |
| A file is listed more than once | Each file may be listed only once, even under another spelling | Remove the repeated entry from `pack.json` |
| A listed file is over 1 MB | Each listed file may be at most 1 MB | Split it into files of 1 MB or less |
| The pack is over 20 MB in all | The whole pack may be at most 20 MB | Split it into smaller packs of 20 MB or less |

### The shape of `pack.json`

| What was refused | Rule it broke | What to do |
|---|---|---|
| The manifest is not one JSON object | `pack.json` must hold one JSON object | Write `pack.json` as one JSON object with `packVersion`, `name`, `life`, `confidential` and `files` |
| An unknown key appears | Only the allowed keys may appear | Remove the unknown key: `packVersion`, `name`, `project`, `life`, `confidential`, `readAs` and `files` are allowed at the top, and only `path` and `kind` on a file entry |
| `packVersion` is missing or not 1 | The version must be 1 | Set `"packVersion": 1` in `pack.json` |
| `name` is missing or wrong | The name must be text of 1 to 80 characters, not only spaces | Give the pack a name of 1 to 80 characters in `pack.json` |
| `project` is wrong | The project, if given, must be text of 1 to 80 characters | Set `project` to text of 1 to 80 characters or remove it |
| `life` is missing or wrong | Life must be `"work"` or `"personal"` | Set `life` to `"work"` or `"personal"` in `pack.json` |
| `confidential` is missing or wrong | Confidential must be `true` or `false` | Add `"confidential": true` or `"confidential": false` to `pack.json`, or fix its value |
| `files` is missing or wrong | Files must be a list of 1 to 500 entries | Add a `files` list with 1 to 500 entries to `pack.json` |
| A file entry is not an object | Each file entry must be an object | Write each entry as `{"path": "notes.md", "kind": "note"}` |
| A file entry has no path or a bad path | The path must be text that is not empty, ending in `.md`, at most 200 characters, with no leading `/`, no backslash, no `..`, no drive letter and no null character, and each file listed only once, even under another spelling | Fix the path in `pack.json`: keep it inside the pack folder and end it with `.md` |
| A file entry has no kind or a bad kind | The kind must be `note`, `decision`, `fact` or `commitment` | Set the kind in `pack.json` to `note`, `decision`, `fact` or `commitment` |
| `readAs` is wrong | `readAs must be "notes" or "paragraphs"` | Set `"readAs"` to `"notes"` or `"paragraphs"` in `pack.json`, or remove it to read the files as written |

`readAs` is optional. `"paragraphs"` reads what `"notes"` reads and each paragraph as well; see [Bringing in a folder of notes](/run/notes-folder-import/). With `"readAs": "notes"`, a list item starts with `- `, `* `, `+ ` or a number followed by `.` or `)` and a space or tab (up to nine digits), with any spaces or tabs before it; a line indented by two or more spaces or a tab that is not a new item continues the item above. A task box is dropped, an item left with no words is not kept, inline code is left as written, a wikilink reads as its page or its shown words and an embed reads as its file's name. Without it, only `- ` starts an item and task boxes, wikilinks and embeds are left in the words. Front matter and fenced code blocks are skipped either way.

## Exporting a project as a pack

The same command can write a project back out as a pack folder:

```
node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]
```

It writes `pack.json` and one Markdown file for each kind into the output folder. Taken-back and superseded records are left out, and confidential records are left out unless `--confidential` is given. The output folder and data folder must sit outside every repository, and an existing output folder must be empty. It prints one summary line and never an item's text. See [Knowledge packs](/use/packs/) for the files and counts.

## Where this is in the code

- `apps/server/src/packs/cli.ts` is the command, its output, its check mode, its export mode, and the plain refusal wording.
- `packages/shared/src/pack.ts` checks the shape of `pack.json`.
- `apps/server/src/packs/read-pack.ts` reads and fingerprints the files and checks the file rules.
- `apps/server/src/packs/import.ts` writes the items into the record in one transaction and skips unchanged files.
- `apps/server/src/packs/export.ts` writes a project back out as a pack folder.
- `docs/site/src/content/docs/use/packs.md` explains what a knowledge pack is and how one is used.

*Checked against the code on the 28th of December 2026.*
