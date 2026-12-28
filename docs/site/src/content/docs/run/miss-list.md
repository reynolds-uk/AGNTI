---
title: The miss list
description: Reading the "this was wrong" notes kept in the record as one Markdown page.
sidebar:
  order: 13
---

The **This was wrong** button in Chat, on a finished job and when reading an item keeps a note in the record. At most 100 notes are kept in any 24 hours; a further note is refused with `100 notes today is the limit`, and settling a note does not free a place. A note can be settled in the app: open **Account**, choose **Marked wrong**, and under **To settle** choose **Mark as settled** beside it (the server route is `POST /api/feedback/<id>/close`). Settling keeps the note in the record. The miss list reads every note in the record, so a settled note is still listed. The miss list turns every such note into plain Markdown, so the owner can read them together and use them as the next backlog. It only reads the record: it opens no network connection and needs no sign-in.

## The command

Run this on the Record machine from the repository root:

```
node apps/server/src/record/feedback-cli.ts --data <folder> [--since YYYY-MM-DD] [--out <file>]
```

`<folder>` is the data folder that holds `record.sqlite`. It is required. Each option accepts either `--option value` or `--option=value`, and no option may be repeated:

| Option | What it does |
|---|---|
| `--data <folder>` | The data folder to read. The command never changes it. |
| `--since YYYY-MM-DD` | Leaves out misses made before that day, in UTC; `--since` keeps misses from that day onward. The date must be a real calendar day. |
| `--out <file>` | Also writes the same Markdown to this file. The file must not already exist: if it does, the command prints `The output file already exists.` and exits with code 1; if the file cannot be written, it prints `The output file could not be written.` and exits with code 1. In either case it prints no Markdown to standard output. |

Unknown options, a missing or empty value, a repeated option, no `--data`, or a date that is not `YYYY-MM-DD` print the usage line on standard error and exit with code 1:

```
usage: node apps/server/src/record/feedback-cli.ts --data <folder> [--since YYYY-MM-DD] [--out <file>]
```

## What it prints

The command prints one Markdown page to standard output, starting with `# Miss list`, with each miss under a heading such as `## the 5th of December` (the UTC date in words), newest miss first. Each miss has:

- `- Kind:`, one of `answer`, `job` or `screen`;
- `- What was asked:`, the question or subject kept with the miss, or `(not recorded)` when there is none;
- `- What was answered:`, the answer cut at 400 characters, or `(not recorded)` when the record does not know it;
- `- Note:`, only when the owner left one;
- `- Model:`, only when the record knows which model answered.

For a `job` miss, the record also looks for a matching job, by id or title, and fills in its ask, its verdict or last step, and its model when the miss has none of its own. Whitespace in each line is folded to single spaces and Markdown characters are escaped, so the record's own words show as text and cannot change the page's layout. The 400-character cut counts whole characters, so an emoji at the boundary is not split.

A record with no misses prints `No misses are recorded.` under `# Miss list` and exits with code 0.

## Errors and keeping paths private

On standard error, with exit code 1:

- `The data folder does not exist.` when the folder is missing or is not a folder;
- `There is no record in that folder.` when it holds no `record.sqlite` file;
- `That record does not keep feedback.` when the record has no feedback table;
- `The record could not be read.` when the record cannot be opened or read.

The command never prints the data folder's path, the sign-in code or any token. Its error messages name the problem in plain words only.

## Where this is in the code

- `apps/server/src/record/feedback-cli.ts`
- `apps/server/src/record/feedback.ts`
- `apps/server/test/feedback-cli.test.ts`
- `apps/server/test/feedback-cli-edges.test.ts`

*Checked against the code on the 28th of December 2026.*
