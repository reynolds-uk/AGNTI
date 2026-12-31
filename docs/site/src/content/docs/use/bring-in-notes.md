---
title: Bringing in notes
description: Bring in text or Markdown files, or what another AI knows about your work.
sidebar:
  order: 6
---

**Bring in notes** takes notes you already have, as text or Markdown files, into the record. It can also take [what another AI knows](#from-another-ai) about your work. Open it from the **Projects** screen, or from the page of a project with nothing in it, which chooses that project for you.

1. Press **Choose files** and pick one or more files. On a phone they come from its files; on a desk you can also drop them on the app while the sheet is open.
2. Read what would come in. Nothing is kept yet. The sheet says how many notes come from how many files, such as `23 notes from 3 files`, and lists each file with its count, the lines left out, and why a whole file stays out.
3. Choose where they go: a project you have, or a new one with a name and **Work** or **Personal**. One file offers its own name for the project. A project keeps the part of life it has.
4. Turn on **Confidential** if they are. Search, lists and answers leave confidential notes out.
5. Press **Bring in 23 notes**. When they are in, **See them** opens the project. For confidential notes **Open the first one** opens that note, because a project's list does not show them.

## From another AI

The AI app you use now may remember a lot about your work. To move that into your own notes:

1. Open **Bring in notes** and choose **Another AI**.
2. Press **Copy the question** and paste it into the other AI. It asks for what you told it, one part for each project, and tells it to leave out guesses, passwords and account numbers.
3. Copy its whole answer, paste it under **Paste its answer**, and press **See what comes in**.
4. Press **Bring in**. When the answer is about several projects, each becomes a project of its own. A project you already have by that name is added to.

Each note says that it came from another AI. An AI can remember wrongly, so read them through and correct what is not right. AGNTI sends nothing to the other AI: you copy and paste both ways yourself.

## What becomes a note

Each paragraph becomes one note, with its wrapped lines joined. An empty line ends a paragraph. Each bullet point or numbered line becomes one note too, and a line indented under it continues it. Each row of a table becomes one note, with its first cell and then each other cell after the name of its column, such as `Licence. State today: Waiting on the council`. A task starts with `To do:` or `Done:`, and one that was ticked since you last brought the file in takes the place of the open one. Links and emphasis read as their words, and a quoted block reads as its words. A line straight under a bullet point that is not indented is a note of its own.

A heading is kept with each note under it, and a note can be found by the words in its heading. Code, pictures on their own and the addresses of links do not become notes, and their lines are counted as left out. Text files are read the same way as Markdown. Your files are not changed.

Each note keeps the file's name as its source, the headings it stands under and the line it came from. A file's name is only a label: anything before its last slash is dropped, and it is never opened as a file on the server.

Bringing the same file into a project twice adds nothing twice, even under another name. Another project keeps its own copy: the same checklist for two clients comes in for both. The sheet starts at the project that has most of the files already, and counts again when you choose another.

When a line is the same but for its day, and the file no longer holds the old line, the sheet shows both days. **Move the day** puts the new promise in the old one's place and keeps the old one in its history. **Keep both** leaves two. Where it is not plain which line became which, both stand.

An open task whose day has gone by comes in as a note. The sheet counts them, and **Put on Today** brings them in as promises. If a file has changed, or was first brought in when only lists were read, only the notes that are new come in; notes no longer in the file stay in the record.

## Limits

| Limit | What happens past it |
|---|---|
| Files ending in `.md`, `.markdown` or `.txt` | Any other file is left out. |
| 200 files at a time | The sheet says how many you chose and asks for fewer. |
| 1 MB a file | That file is left out. |
| 5 MB together | The sheet asks for fewer. |
| 5,000 notes at a time | The server refuses and nothing is kept. |
| 20,000 characters a note | That note is left out and counted. |

A file that is not readable text, or has lines too long and tangled to read, is left out. The server checks every limit again. For more than this, use [a folder of notes](/run/notes-folder-import/).

There is no single step that takes back everything one file brought in.

## Where the words go

The files are read on your device and their words are sent to your own server, once to count and once to keep. The sheet writes none of them to the browser's storage, and forgets them when it closes. Once they are in the record they are like any other note: a screen that lists them keeps its copy for when you are offline. No model is involved.

## What the server answers

Both addresses need sign-in and take JSON.

| Address | What it does |
|---|---|
| `POST /api/bring-in/check` | Takes `files`, a list of `{ name, text }`, and where they go: `projectId`, null for a new project, or `projectName`. With neither, it reads them for the project that has at least half of them already, and the answer's `projectId` says which. Answers with each file's `notes`, `leftOut`, `tooLong` and `already` counts and `why` it is left out, the total, and where they apply `promises`, `elsewhere`, `overdue` and `moved`. Saves nothing. |
| `POST /api/bring-in` | Takes `files`, `confidential`, and either `projectId` or `projectName` with `life`. `overdue: true` brings late tasks in as promises, and `keepBoth: true` leaves both days standing. Saves every note or none, and adds the project and the first note's number to the same answer. A `projectName` that is taken means that project. |

A request with any other field is refused. Too much in one request is refused with 413.

## Where this is in the code

- `apps/web/src/bring-in.tsx` is the sheet, and `apps/web/src/bring-in-model.ts` its words and rules.
- `apps/server/src/packs/bring-in.ts` checks and saves; it reads the words with `apps/server/src/packs/from-folder.ts`, the reader [a folder of notes](/run/notes-folder-import/) uses.
- `packages/shared/src/bring-in.ts` holds the limits and the rule for file names, for both.

*Checked against the code on the 31st of December 2026.*
