---
title: The ten-question test
description: Checking that chat answers from your own record
sidebar:
  order: 8
---

The ten-question test is a way to check that Chat answers from your own record. You write a small set of questions about your own projects, run them against a copy of your record, and read the answers together with the record sources used for them.

The questions file and the answers stay **outside the repository**: the command refuses a folder inside a repository for the questions file, the out file or the data folder, so your record and your questions are never added to the project files.

## The command

Run the command from the repository root on the Record machine:

```
node apps/server/src/chat/question-set.ts <questions file> <data folder> <out file>
```

- `<questions file>` is a file of plain-text questions, one per line.
- `<data folder>` is a folder holding `record.sqlite`, the record to ask about.
- `<out file>` is the file where the answers are written; any missing folder for it is made.

The folder holding the questions file, the data folder and the folder holding the out file must sit outside any repository. The out file must not exist yet: the command refuses to overwrite it, and the out file and any folder it makes have owner-only permissions. Chat must be on: `AGNTI_MODEL` must be set in the command's environment to a model name and the other chat settings must be valid. The command reads the chat settings from its environment; a value changed in the app is not read. See [Models and providers](/run/models/).

The command prints counts only:

```
asked 10, answered 10, failed 0, report in <out file>
```

`asked` is the number of questions, `answered` is the number the model replied to and `failed` is the number the model did not answer. The answers themselves are not printed: the command writes them to the out file for you to read. The out file is a Markdown report with one section for each question, holding the question, the answer, the record sources for the notes sent with it, and the time taken in milliseconds. On a refusal the command prints the reason on standard error and exits with code 1; with other than three arguments it prints the usage line and exits with code 1.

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

*Checked against the code on the 28th of December 2026.*
