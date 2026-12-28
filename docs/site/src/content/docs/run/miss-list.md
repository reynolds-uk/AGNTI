---
title: The miss list
description: Reading the "this was wrong" notes kept in the record as one Markdown page.
sidebar:
  order: 13
---

The **This was wrong** button in Chat and on a finished job keeps a note in the record. The miss list turns every such note into plain Markdown, so the owner can read them together and use them as the next backlog. It only reads the record: it opens no network connection and needs no sign-in.

## The command

Run this on the Record machine from the repository root:

```
node apps/server/src/record/feedback-cli.ts --data <folder> [--since YYYY-MM-DD] [--out <file>]
```

`<folder>` is the data folder that holds `record.sqlite`. It is required. The other options are optional:

| Option | What it does |
|---|---|
| `--data <folder>` | The data folder to read. The command never changes it. |
| `--since YYYY-MM-DD` | Leaves out misses made before that day, in UTC. The date must be a real calendar day. |
| `--out <file>` | Also writes the same Markdown to this file. |

Unknown options, a missing value or a date that is not `YYYY-MM-DD` print the usage line and exit with code 1.

## What it prints

The command prints one Markdown page to standard output, newest miss first. Each miss has a heading with its date written as words, such as `the 5th of December`, then:

- its kind: `answer`, `job` or `screen`;
- **What was asked**: the question or subject kept with the miss, or the job's ask when the record has a matching job;
- **What was answered**: the answer, cut at 400 characters, or the job's verdict when the record has one; `(not recorded)` when the record does not know it;
- **Note**, only when the owner left one;
- **Model**, only when the record knows which model answered.

A record with no misses prints `No misses are recorded.` and exits with code 0.

## Errors and keeping paths private

A missing data folder prints `The data folder does not exist.` on standard error and exits with code 1. A folder without `record.sqlite` prints `There is no record in that folder.` and exits with code 1. A record that cannot be read prints `The record could not be read.` and exits with code 1.

The command never prints the data folder's path, the sign-in code or any token. Its error messages name the problem in plain words only.

## Where this is in the code

- `apps/server/src/record/feedback-cli.ts`
- `apps/server/src/record/feedback.ts`
- `apps/server/test/feedback-cli.test.ts`

*Checked against the code on the 23rd of December 2026.*
