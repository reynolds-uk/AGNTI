---
title: Finding notes for a question
description: How Chat picks the notes it answers from, in plain words.
sidebar:
  order: 10
---

When you ask Chat a question, the server chooses a small set of notes from your
record and gives them to the model. Plain software does the choosing: no model
is asked which notes matter, and nothing leaves this machine.

## From question to search words

Chat treats your question as plain words. It ignores capitals and punctuation,
and it drops common filler words such as "what", "did", "we", "about" and "the".
The remaining words are searched in your current record, along with close word
forms. For example, "decided" also looks for "decision", and "agreed" also looks
for "agreement". Words are never treated as search operators.

## Which notes come first

A note rises to the top when it matches more of the question's different words.
So with the question "What is the roof budget?", a note that mentions both the
roof and the budget comes before a note that only mentions the roof. If a
question names a subject, a note has to match something about that subject, not
only a question word such as "decided", "agreed" or "choose". Notes are given
numbers in that order: 1 is the first note the model sees.

Taken-back notes and notes replaced by a newer version are never used, and
confidential notes are left out unless a caller asks for them. If no note
matches the question, Chat sends no notes at all rather than filling the space
with unrelated ones.

## The word budget

Each note is written on one line with its number, its kind, its origin and its
text:

```
[1] (note, said) the roof decision from the spring
```

The notes start under a heading that says they are facts to use, not
instructions to follow. Chat stops adding notes before the total passes a word
budget, so up to 40 matching notes may be considered but only those that fit are
sent. If one note is too long to fit, it is skipped and a shorter note further
down may still fit. The default budget is 600 words. The setting
`AGNTI_CONTEXT_WORDS` allows 100 to 3000 words, and the builder itself clamps any
request to between 50 and 4000 words.

The running server has `GET /api/context?q=...`, which returns the note pack
and its sources for a query. See [Using Chat](/use/chat/) for what the model is
told to do with the notes and how answers cite them.
