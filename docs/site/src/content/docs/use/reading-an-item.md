---
title: Reading an item
description: "Opening an item and reading it whole, with its source."
sidebar:
  order: 13
---

Choosing a result in **Find in your record**, a citation or source chip in a Chat
answer, **Replaces** or **Replaced by** inside another item, or a version in
**Earlier versions** opens the item reader. It is a sheet from the bottom on a phone and a side panel on the right
on a desk. While it loads, or when it cannot show an item, it is titled
**Item**. Once an item is shown, the title is its kind in a word: **Note**,
**Decision**, **Fact**, **Promise** or **Source**. An item of an unknown kind is
titled **Item**.

The item's number is kept in the address as `?item=<number>`, so a reload keeps
the same item open and closing removes `item` from the address. The reader asks
the server for `GET /api/records/<number>`. Without a session the server answers
401; an unknown number answers 404 with `no such record`. A confidential item
still opens for its signed-in owner.

While the item is on its way the reader shows loading rows labelled **Loading
the item**. When offline, a saved copy shows with `As of <time>. You are
offline.`; with no saved copy it says **You're offline** and **The item can't be
loaded until you're back online.**, with **Try again** disabled for the reason
**You're offline**. When there is no such item it says **Item not found** and
**There is no item with that number in the record.** If loading fails it says
**Couldn't load the item**, gives the reason and offers **Try again**.

Under the title it shows `Saved <day, time>` and, when the item is confidential,
a **Confidential** tag. A taken back item adds: **This item was taken back. It
stays in the record but is left out of search.** Its words follow as saved, with
line breaks kept.

Below the words:

- **Project**, when it belongs to one: a row in a card with a small **Project**
  label, the project's name on two lines at most, and a chevron. A longer name
  is cut with an ellipsis and the full name appears on hover. Choosing the row
  opens the project's own page at `/projects/<id>`. An old link of the form
  `/projects?project=<id>` opens the same page.
- **Replaced by** and **Replaces**, each naming the other item's kind and words
  and opening it when chosen.
- **Event date**, **Checked** and **Valid until** lines when those dates are
  known.
- **Source**: the source title, or **Source not named**; its kind in words
  (**Conversation**, **File**, **Web**, **Pack**, **Job**, **Person** or
  **Source**); where it came from (**You said it**, **Checked against its
  source**, **Inferred** or **From the record**); `Source dated <day>` when
  known; the locator; and the passage, when there is one. The kind, where it
  came from and the date sit on one line separated by dots; the locator and
  the passage sit below it.

When an item has more than one version, the reader shows **Earlier versions**.
It starts closed; opening it asks `GET /api/records/<number>/history`, shows
**Loading earlier versions** and then the count. Offline it says **You're offline**
and **Earlier versions can't be loaded until you're back online.** If it fails
it says **Couldn't load earlier versions**, gives the reason and offers
**Try again**. Every version is listed newest first, showing its words on up to
three lines, its kind when that differs from the current one, `until <day>` when
it stopped being current, `In <project> then` or `In no project then` when it was
in a different project, **This one** on the current version and **Confidential**
when that version is confidential. Choosing a row opens that version.

At the bottom, **Copy** copies the item's words. It changes to **Copied** for
two seconds, or **Could not copy** for four seconds if the browser refuses; a
screen reader hears `Copied.` or `Could not copy.`. **This was wrong** opens a
note form labelled **What was wrong? (optional)**, with **Send** and **Cancel**.
The note can be up to 500 characters; when it is sent the line says
**Thanks. It is kept in your record.** On a saved offline copy, **This was wrong**
is disabled with the reason **You're offline**.

Next to **Copy**, a current **Note**, **Decision** or **Fact** offers
**Correct**. It is not offered for a **Promise**, a version that has been
replaced or an item taken back; the reader says
`A promise is changed with Done or a new due day`,
`This version has been replaced: correct the newest one` or
`This item was taken back`.

Next to **Copy**, a current item of any kind offers **Mark as checked**: choosing it
tells the Record machine the item was read again against its source and still holds,
so its **Checked** line reads **Checked today** while its words, kind, project and
versions stay as they are. It is not offered for a version that has been replaced or
for an item that was taken back. Offline it is disabled with **You're offline**;
while it runs it says **Marking as checked**, and a refusal is shown beside it with
its plain reason.

**Correct** opens the sheet **Correct the item**. It holds the item's words in
**Words**, a **Kind** choice of **Note**, **Decision** or **Fact**, a **Project**
choice and **Save** and **Cancel**. **No project** is offered when the item is in
no project; otherwise only projects of the same part of life are listed, with
**Only Work projects are shown: an item stays in Work or in Personal.** or
**Only Personal projects are shown: an item stays in Work or in Personal.** when
there are projects of the other part. While the projects load it says **Loading
projects**; if they cannot be read it says **Projects could not be read.** and
the words and kind can still be corrected. It says **The earlier version is
kept.**, and for a confidential item it adds **The corrected item stays
confidential.**. Save waits while nothing has changed, and the sheet says
`Type the corrected words.`, `Keep the words under 20,000 characters.` or
`Change the words, kind or project to save.` when it cannot save. Offline it says
**You're offline** and
`A correction can't be saved until you're back online. What you type stays here.`.
While saving it says **Saving the correction** and
`Saving the correction. Wait for it to finish.`. A failed save says
**Couldn't save the correction** with the reason, or
`The correction could not be saved. Try again.` when the reason is blank.

The server refuses a promise with 400
`a promise is not corrected: mark it done or move its due day`,
a kind other than fact, decision or note with 400
`kind must be fact, decision or note`, blank or overlong words with 400
`Text must be 1 to 20,000 characters`, an unchanged item with 409
`nothing was changed`, a version already replaced with 409
`this item has already been replaced`, a taken-back item with 409
`this item was taken back`, a missing number with 404 `no such record`, a
project number that is not a whole number with 400
`project must be a project number`, a project that does not exist with 404
`no such project`, a move between Work and Personal with 400
`a Work item can only move to another Work project` or
`a Personal item can only move to another Personal project`, and a
version replaced meanwhile with 409 `this item is no longer current`. Without a
session it answers 401. Taking a corrected item back with Undo is refused with
409 `a correction cannot be undone; correct it again`: a correction has no Undo.

On save the corrected item replaces the old one, keeps its project unless
another is chosen, keeps its event date and whether it is confidential, and
names its source `Corrected in AGNTI`.
The old version stays in the record under **Earlier versions**, and the reader
opens the new version.

## Where this is in the code

- `apps/web/src/item-reader.tsx` and `apps/web/src/item-reader-model.ts`: the
  reader, its states and words, and the address word `item`.
- `apps/web/src/item-history-model.ts`: the **Earlier versions** section, its
  rows and states.
- `apps/web/src/item-correct.tsx` and `apps/web/src/item-correct-model.ts`:
  **Correct**, its sheet, rules and words.
- `apps/web/src/item-api.ts`: reads `GET /api/records/<id>` and its `/history`,
  and sends `POST /api/records/<id>/checked` and `POST /api/records/<id>/replace`.
- `apps/web/src/App.tsx`: opens the reader from the address.
- `apps/server/src/record/read-item.ts`, `apps/server/src/record/correct-item.ts`
  and `apps/server/src/http/server.ts`: the whole item reply, correction checks
  and routes behind sign-in.

See also [Using the Record](/use/record/), [Finding notes for a question](/use/finding-notes/) and [Using Projects](/use/projects/).

*Checked against the code on the 28th of December 2026.*
