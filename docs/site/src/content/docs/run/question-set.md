---
title: The ten-question test
description: Checking that chat answers from your own record
sidebar:
  order: 8
---

The ten-question test is a way to check that Chat answers from your own record. You write a small set of questions about your own projects, run them against a copy of your record, and read the answers together with the record sources used for them.

The questions file and the answers stay **outside the repository**: the command refuses a questions file, data folder or out file folder inside a repository, so your record and your questions are never added to the project files.

## The command

Run the command from the repository root on the Record machine:

```
node apps/server/src/chat/question-set.ts <questions file> <data folder> <out file>
```

- `<questions file>` is a file of plain-text questions, one per line.
- `<data folder>` is a folder holding `record.sqlite`, the record to ask about.
- `<out file>` is the file where the answers are written.

The three paths must be outside the repository. The out file must not exist yet: the command refuses to overwrite it. Chat must be on: the setting `AGNTI_MODEL` must name a local model and the other chat settings must be valid; see [Models and providers](/run/models/).

The command prints counts only:

```
asked 10, answered 10, failed 0, report in <out file>
```

`asked` is the number of questions, `answered` is the number the model replied to and `failed` is the number the model did not answer. The answers themselves are not printed: the command writes them to the out file for you to read. The out file is a Markdown report with one section for each question, holding the question, the answer, the record sources for the notes sent with it, and the time taken in milliseconds.

## The questions file

The questions file is plain text as the code reads it:

- one question per line; lines are trimmed;
- blank lines are ignored;
- lines that start with `#` are treated as comments and ignored;
- there must be at least one question, and at most 20.

For example, a questions file about an invented garden project might look like this:

```
# Garden project: ten questions
What did we decide about the beds along the north wall?
Which month did we plan to plant the apple trees?
Who is bringing the compost for the raised beds?
What was the reason for choosing drip watering?
How much did we budget for the shed?
Which tools did we agree to borrow rather than buy?
What did we decide about the path between the greenhouse and the gate?
When is the next day set aside for weeding?
Which seeds did we order for the southern patch?
What did we decide to do about the broken fence?
```

Use your own questions and your own record. Keep the questions file, the data folder and the answers outside the repository, and delete them when you are done if they contain anything private.

*Checked against the code on the 27th of December 2026.*
