---
title: Knowledge packs
description: "What a knowledge pack is and how one is loaded, from what the code does today."
sidebar:
  order: 5
---

A knowledge pack is a folder that holds a project's knowledge as plain files: a `pack.json` manifest and the Markdown files the manifest lists. You can carry the folder between machines without a model or a network connection. Loading a pack copies its list items into the record on the Record machine.

For the record it writes into, see [The record](/use/record/). For projects, see [Projects](/use/projects/).

After signing in, the Projects screen lists loaded packs below your projects by name, with their item and file counts and when each was last loaded, without showing any item text. While the packs are loading, the section shows loading rows. Choosing a pack row opens a sheet with the pack's name, how many notes it holds in how many files, and `Last loaded <day>`. The sheet ends with `Ask Chat about the pack's subject, and answers will show the pack as their source.` When no pack is loaded, the section is not shown. If the list of packs cannot be loaded, the section says **Couldn't load your packs** with the reason and offers **Try again**. When you are offline, the section says **You're offline** and `Packs can't be reloaded until you're back online.`, and **Try again** is disabled with **You're offline** as the reason.

## The shape of a pack

A pack folder holds `pack.json` and the Markdown files named in it. The manifest has these fields:

| Field | Required | What it says |
|---|---|---|
| `packVersion` | yes | Must be `1`. |
| `name` | yes | The pack's name, 1 to 80 characters, not only spaces. A load refuses a name holding a line break, a tab or another control character. |
| `project` | no | A project name, 1 to 80 characters. When given, loaded items join that project, which is created if it does not exist. |
| `life` | yes | `"work"` or `"personal"`. |
| `confidential` | yes | `true` or `false`. Loaded items take this flag. |
| `readAs` | no | If given, must be `"notes"` or `"paragraphs"`. Reads the files by the notes rules, and with `"paragraphs"` their paragraphs too; any other value is refused. |
| `files` | yes | A list of 1 to 500 file entries. |

Each file entry has a `path` and a `kind`:

- `path` ends with `.md`, is at most 200 characters, and must not start with `/` or a drive letter, contain a backslash, `..` or a null character, or name the same file twice (even under another spelling).
- `kind` is `note`, `decision`, `fact` or `commitment`.

No other keys are allowed on the manifest or on a file entry.

Here is a made-up example. `pack.json`:

```json
{
  "packVersion": 1,
  "name": "Garden Room",
  "life": "personal",
  "confidential": false,
  "files": [{ "path": "notes.md", "kind": "note" }]
}
```

And `notes.md`:

```markdown
- The garden room faces south.
- Use cedar cladding for the garden room.
```

Without `readAs`, a list item starts with `- ` at the left edge of a line; a line indented by two or more spaces continues the item above, joined with a space. With `"readAs": "notes"`, an item starts with `- `, `* `, `+ ` or a number followed by `.` or `)` and a space or tab (up to nine digits), with any spaces or tabs before it, and a line indented by two or more spaces or a tab that is not a new item continues the item above. Any other line ends the current item and is not loaded. With `"readAs": "notes"` a task box is dropped, a wikilink reads as its page or its shown words, an embed reads as its file's name, inline code stays as written, and an item left with no words is not kept; without it, task boxes, wikilinks and embeds are left in the words. Front matter and fenced code blocks are skipped either way. A file must be a regular file inside the pack folder: symbolic links are refused. `pack.json` may be at most 1 MB. Each listed file may be at most 1 MB, and all listed files together at most 20 MB.

To write `pack.json` for an existing folder of Markdown notes, run:

```
node apps/server/src/packs/from-folder-cli.ts --folder <notes folder> [--project <name>] [--life work|personal] [--confidential] [--paragraphs] [--write]
```

It reads local files only and changes no note. See [Bringing in a folder of notes](/run/notes-folder-import/).

## Loading a pack today

Loading is a command you run on the Record machine. Both folders must sit outside a git working copy. The pack folder and the data folder are never created or changed over the network:

```
node apps/server/src/packs/cli.ts <pack folder> <data folder>
```

For example, with a pack folder called `garden-room` and a data folder called `record-data`:

```
node apps/server/src/packs/cli.ts garden-room record-data
```

The command checks `pack.json`, reads the pack files, creates the data folder if it is missing, opens the record in the data folder, and imports the pack. The command prints only counts and file names, never an item's text:

```
pack <name>: <files> files, <items> items, <skipped> unchanged
```

It then prints one line for each file that had lines left out, such as a heading or a paragraph, with how many there were and why. When every file is unchanged, it prints only the line above. [Loading a knowledge pack](/run/packs-import/) explains each line.

It exits with 0 on success, 1 with a plain message on any error, and 2 with a usage line when the arguments are wrong. Errors include a missing or invalid manifest, a missing or unsafe file, a folder inside a git working copy, and a pack that is too large.

### What the load writes

- If the manifest names a `project`, the load uses that project, creating it with the manifest's `life` if no project has that name. Otherwise the items have no project.
- Each file becomes a source of kind `pack` with the title `<pack name>/<file path>`, identified by a hash of the file's fingerprint. No locator is set.
- Each list item becomes an ordinary record item with the file's `kind`, the manifest's `confidential` flag, and origin `said`. Its passage is `<file path>:<line>`, so it keeps the file and line it came from.
- The whole load runs in one transaction. If it fails, no part of that run is written.

The load is safe to run again. A file whose content fingerprint and title match a source already in the record is skipped, and the count line shows how many were unchanged. If a file's contents changed, its items are loaded again as a new source and new record items; the earlier source and its items stay in the record.

The command uses only local files and opens no network connection. See [Security](/reference/security/) for the repository's security model.

### The sample pack

**Look around with the sample**, on Today, in an empty Chat and on an empty Projects screen, loads the invented sample pack that ships with AGNTI and opens its project, **Garden room**, with 30 made-up items. If you already have a project of that name, the items join it. Doing it again adds nothing.

The project's page says **This is the sample project. Everything in it is made up.** and has **Take it out**, which asks first. The sample's items are then taken back, as with Undo but with no time limit: they are kept in the record, marked, and no longer show in lists, search, answers or **Packs**. A mark you made on one of its promises goes with it. Anything you added or corrected yourself stays, and so does the project while it holds anything of yours; once it is empty it leaves your list of projects. The sample can be loaded again afterwards.

The server does this at `POST /api/sample` and `POST /api/sample/take-out`. Both need sign-in and an empty body, so a request cannot name a folder or another pack. If the `packs/sample` folder did not come with your copy, the screen says so and nothing else is affected.

To try the commands instead, copy `packs/sample/` outside the repository, check it and load it:

```
cp -r packs/sample ~/agnti-sample
node apps/server/src/packs/cli.ts check ~/agnti-sample
node apps/server/src/packs/cli.ts ~/agnti-sample ~/.agnti-data
```

The check and the load each say that one line was left out of each file; that line is the file's heading. This loads the same items as the button, and **Take it out** takes them out in the same way. No other pack can be taken out as a whole.

## Using a loaded pack

Loaded items are ordinary items in the record. Searching your record finds them by their words: exact matches first, then full-text matches. When you ask Chat a question, the context builder searches the record for up to 40 matching items and gives the model the ones that fit the word budget, each with its number, kind, origin and text. See [Using Chat](/use/chat/) for how the model is asked to cite them.

An answer that uses a pack item shows it as a source. The source's title is `<pack name>/<file path>`, its passage is the file and line, and its kind is `pack`, so the answer treats it like a document. The Projects screen's pack sheet says `Ask Chat about the pack's subject, and answers will show the pack as their source.`

Items loaded with `confidential` set to `true` are marked confidential. Ordinary search and the context given to Chat leave confidential items out, so they are not used in answers today.

## Checking a pack

To check a pack folder without loading it, run:

```
node apps/server/src/packs/cli.ts check <pack folder>
```

The command checks `pack.json` and reads the pack files. It prints `pack <name>: <files> files, <items> items`, one line for each file that had lines left out, and then either `ready to load` or one or more `problem:` lines. It exits with 0 when the pack is ready, 1 when it is refused, and 2 with a usage line when the arguments are wrong. It does not open or create the record.

## Exporting a project as a pack

To write a project back out as a pack folder, run:

```
node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]
```

The command writes `notes.md`, `decisions.md`, `facts.md`, `promises.md` and `pack.json` into the output folder. Its `pack.json` has `packVersion`, `name`, `life`, `confidential` and `files`, with no `project` or `readAs` field; its `files` is an object mapping `notes`, `decisions`, `facts` and `promises` to `notes.md`, `decisions.md`, `facts.md` and `promises.md` in that order instead of a list of entries, so the check and load commands above refuse it. It leaves out retracted and superseded records, and it leaves out confidential records unless you pass `--confidential`. The manifest's `confidential` flag is `true` when at least one exported item is confidential.

The output folder and the data folder must sit outside a git working copy. If the output folder already exists it must be empty. The command prints only counts, never an item's text:

```
project <project>: <files> files, <items> items written
```

The file count includes `pack.json`. It exits with 0 on success, 1 with a plain message on any error, and 2 with a usage line when the arguments are wrong.

## Not yet

- Loading any other pack from a screen or web route is **Planned**. The Projects screen and `GET /api/packs` list loaded packs only.
- Automatic reloading, watching the pack folder for changes, is **Planned**.
- Loading a pack from a remote address or through a model is **Planned**.

Until then, the load command above is the only way to load a pack.

## Where this is in the code

- `packages/shared/src/pack.ts` checks the manifest against these rules.
- `apps/server/src/packs/read-pack.ts` reads the folder, fingerprints each file and collects its list items.
- `apps/server/src/packs/import.ts` writes the items into the record and skips unchanged files.
- `apps/server/src/packs/sample.ts` loads the sample and takes it out; `apps/web/src/sample.tsx` holds the button and its question.
- `apps/server/src/packs/list.ts` summarises loaded packs by name, file and item counts, and last import time for `GET /api/packs`.
- `apps/server/src/packs/cli.ts` is the command that ties the steps together, including checking and exporting a pack.
- `apps/server/src/packs/export.ts` writes a project back out as a pack folder.
- `apps/server/src/packs/from-folder-cli.ts` is the command that writes `pack.json` for a folder of Markdown notes.
- `apps/server/src/packs/from-folder.ts` reads that folder and writes nothing to the notes.
- `apps/web/src/screens/Projects.tsx` shows loaded packs and opens a pack's sheet.
- `apps/web/src/packs-api.ts` reads `GET /api/packs`.
- `apps/web/src/packs-model.ts` holds the pack section and sheet wording and the row summary.
- `docs/PACKS.md` is the shorter developer note about packs.

*Checked against the code on the 28th of December 2026.*
