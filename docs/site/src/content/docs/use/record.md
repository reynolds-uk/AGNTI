---
title: Using the Record
description: Saving, finding and replacing what you know, each item with its source.
sidebar:
  order: 2
---

The Record is what you know, decided and promised, each item kept with its source.
Plain software saves and finds it: no model is involved.

## What an item holds

Each item has:

| Part | What it means |
|---|---|
| Kind | `fact`, `decision`, `commitment` (shown as **Promise**) or `note`. |
| Words | The item's text, from 1 to 20,000 characters. |
| Origin | `said` (you said it), `inferred` (worked out from something), or `checked` (checked against the source). |
| Source | Where it came from: a `conversation`, `file`, `web`, `pack`, `job` or `person`, with a title, an optional locator and an optional date. |
| Passage | The words in the source it came from. Required when the origin is `checked`. |
| Dates | The source's own date, when it was imported, when the event happened, when it is valid from and until, and when it was last checked. |
| Project | Optional. One of your projects, or none. |
| Confidential | A flag that keeps the item out of ordinary search. |

A source also keeps a fingerprint of its content (a 256-bit hash). The content
itself is not stored. A source is never deleted.

## Save something

In Chat, say what you want to keep, choose a kind, and press **Keep**.

1. Type what you want to keep.
2. Choose its kind: fact, decision, promise or note.
3. Press **Keep**.

The item is saved at once with origin `said`, a conversation source titled
**Said in AGNTI**, and no passage. Its text can be up to 20,000 characters long.
If saving fails, the item says so and offers to try again.

After it is kept you get an Undo for five minutes: undoing it within that
window keeps the item, marks it as taken back and leaves it out of search, and
undoing it after the window is refused. Superseding a decision keeps the older
item, marks it superseded and leaves it out of search by default, while search
finds the newer item instead; the database never deletes either.

The record store accepts another origin, a passage, a chosen source or a
project; these are not switched on yet in the screens. **Planned.**

## Add a note from anywhere

Use the quiet **+** in the frame on any screen, press `n` on a desk, or open
the command palette with `⌘K` or `Ctrl+K` and type what you want to add to find
**Add a note**. The **Keyboard shortcuts** sheet also lists `n`. On a phone `n`
does nothing.

The sheet has one text box labelled **Note** that grows as you type, a kind and a project. The hint says **Drafts stay on this device until you save.**

1. Type what you want to keep.
2. Choose **Note**, **Decision** or **Promise**. A promise shows a **Due day** field;
   the sheet writes that day into the promise's words, such as `by the 5th` or
   `by 15th December`, so the record works out when it falls due.
3. Choose the project, or **No project**. The sheet starts on the last project used on this
   device and you can change it.
4. Press **Save**, or press `⌘Enter` / `Ctrl+Enter`. **Cancel** closes the sheet.

After it is saved, a quiet line says **Saved to <project>** (or **Saved to your record** when no project is chosen) with **Undo** for ten seconds. The item itself still has the record store's five-minute Undo window.

While you are offline the sheet says **You're offline** and **A note can't be saved until you're back online. What you type stays here.** What you type is also kept as a draft on the device, so closing the sheet by mistake and opening it again brings the draft back. The last project used is kept on the device too. Assigning the saved item to that project in the record store is not switched on yet. **Planned.**

The **Add a note** surface in the gallery shows every state with made-up data:
empty, a promise with a due day, saving, saved with Undo, refused and offline.

## Find it again

Open **Find in your record** from the top bar.

1. Type the words you remember.
2. Press **Find**.

Search runs in two passes. First it looks for your exact words in the text,
newest first. Then it runs a full-text match, which finds other word forms and
words in any order, ranked best first.

The sheet says how many were found, such as **3 notes**. Each result shows its
kind in words, its words, its date and its source title. The kind reads **Note**,
**Decision**, **Promise**, **Fact** or, for an item loaded from a pack, the
pack's name. The date is when it was imported, written as **today**,
**yesterday**, **the 5th** or **5th November**, with the year added when it is
from another year. A result with no date shows no date. Results stay in the
order the server returned them, and a screen reader reads each result's kind and
date as part of its row name. Find is disabled with the reason while the field
is blank or you are offline. While a search runs the sheet shows loading cards
shaped like the results. If it fails, it says **Couldn't search your record**,
gives the reason and offers **Try again**. If nothing matches, it says
**Nothing found**, suggests trying fewer words or the words you used when you
said it, and offers **Ask in Chat**. While you are offline the sheet says so and
what you type stays there until you are back online.

The last search and its results stay in the search sheet for the rest of the
browser session. Closing and reopening the sheet, or reloading the page, brings
them back; closing the tab forgets them.

What you type is treated as plain words, never as query syntax. The search
address accepts up to 200 characters, and the full-text match uses up to sixteen
different words. The record store leaves out superseded and confidential items
unless asked; the search screen never asks for them. Taken-back items are always
left out. Limiting the search sheet to one project is not switched on yet.
**Planned.**

The context a model is given is built by searching your record and keeping up to
40 notes within a word budget. The default budget is 600 words. The setting
`AGNTI_CONTEXT_WORDS` allows 100 to 3,000 words, and the builder clamps any
request to between 50 and 4,000 words. The `GET /api/context` address accepts 50
to 2,000 words (600 when not given). Each line carries its source number so an
answer can show its source. See [Using Chat](/use/chat/) and [Gateway and spending caps](/run/gateway/).

## Replace, never delete

An item is replaced by being superseded, never edited or deleted.

- The record store's `supersede` takes the old item and a newer one. It saves
  the new item and marks the old one in one transaction.
- The old item stops being true exactly when the new item starts: its valid-until
  date is the new item's valid-from date. The new item keeps the old item's
  project unless one is given.
- The old item's words stay as they were, and search leaves it out by default.
- An item can be superseded only once.
- `history` returns every version of an item, oldest first.

The database refuses, whoever asks:

- deleting an item or a source;
- changing an item's words, origin or source after it is saved;
- superseding an item twice;
- an item marked `checked` without a passage.

Replacing an item from the screens is not switched on yet. **Planned.** Today the
record store's `supersede` does it; the server's record history address returns
every version of an item, and the database refuses anything else.

## Projects

Projects keep the things you work on apart. Each has a name of 1 to 80
characters and a part of your life: **Work** or **Personal**. Names are unique.

To add a project:

1. Open **Projects**.
2. Choose **Add project**, or **Add a project** when there are no projects yet.
3. Type its name. Spaces at the start and end are removed before it is saved.
4. Choose **Work** or **Personal**.
5. Press **Add project**.

The list shows each project's name and whether it is Work or Personal. If you
close the add sheet after typing a name, the app asks before discarding it.

Items in the record store can belong to a project, and the store can limit a
search to one project. The **Add a note** sheet remembers the last project
chosen on this device. Assigning the saved item to that project in the record
store, and viewing a project's items from the Projects screen, are not switched
on yet in the screens. **Planned.**

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/http/input-limits.ts`
- `apps/server/README.md`
- `apps/server/test/record.test.ts`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/screens/Search.tsx`
- `apps/web/src/search-model.ts`
- `apps/web/src/screens/Projects.tsx`

*Checked against the code on the 25th of December 2026.*
