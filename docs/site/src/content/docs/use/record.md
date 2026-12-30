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
| Confidential | A flag that keeps the item out of model context, ordinary search, project pages and counts, Today's brief and lists, and exports unless the export asks for it. **Since you last looked** shows it as **A confidential item**. |

A source also keeps a fingerprint of its content (a 256-bit hash). The content
itself is not stored. A source is never deleted.

## Save something

In Chat, say what you want to keep, choose a kind, and press **Keep**.

1. Type what you want to keep.
2. Choose its kind: **Note**, **Decision**, **Fact** or **Promise**.
3. Press **Keep**.

The item is saved at once with origin `said`, a conversation source titled
**Said in AGNTI**, and no passage. Its text can be up to 20,000 characters long.
While it is being saved it shows **Keeping…**; when it is kept it shows **Kept**
with its kind. If saving fails, the line says **Not kept** and offers **Retry**.

After it is kept you get an **Undo** for five minutes: taking it back keeps the
item, marks it as taken back and leaves it out of search. The server refuses a
take-back after the five minutes with `too late to undo; supersede it instead`.
Undo on a note you corrected since takes back the note as it is now, with
its corrections.
Superseding an item keeps the older item, marks it superseded and leaves it out
of search by default, while search finds the newer item instead; the database
never deletes either.

On a finished job's sheet in Work, **Keep in my record** keeps the result as a
note. The note has origin `said`, the source **Said in AGNTI** and the job's
project when it has one. After saving it says **Kept in the record in
<project>.** or **Kept in the record.** and offers **Undo**; taking it back says
**Taken back. It is no longer a current note.** The record store's five-minute
Undo window applies. A research job that was given notes keeps its own checked
answer when it passes, so its sheet says **Kept in the record.** with **Open**
and does not offer this.

The record store accepts another origin, a passage or a chosen source. Of these
the screens send only the answer that a note is kept from.

## Marked wrong

**This was wrong**, under a finished answer in Chat, on a finished job and in
the item reader, keeps a note in the record. Open the sheet from **Account** or
the command palette; it is titled **Marked wrong** and lists the open notes
newest first under **To settle**. Each note has **Mark as settled**; choosing it
removes the note from the list and the line says **Settled. It is kept in your
record.** The note stays in the record.

## Add a note from anywhere

Use the quiet **+** in the frame on any screen, press `n` on a desk, or open
the command palette with `⌘K` or `Ctrl+K` and type what you want to add to find
**Add a note**. The **Keyboard shortcuts** sheet also lists `N` for **Add a
note**. On a phone `n` does nothing.

The sheet has one text box labelled **Note** that grows as you type, a kind, a
project and a quiet **Confidential** switch. The hint says **Drafts stay on
this device until you save.**
Chat and the **Add a note** sheet can each add a **Note**, a **Decision**, a
**Fact** or a **Promise**.

1. Type what you want to keep.
2. Choose **Note**, **Decision**, **Fact** or **Promise**. A promise shows a **Due day**
   field; the sheet writes that day into the promise's words, such as `by the
   5th` or `by 15th December`, so the record works out when it falls due.
   Where the short words could mean another day, they are written out: `by 27th
   December 2026`. Where the note names another day already, it ends with `Due
   27th December 2026`, and that is the day that counts.
3. Choose the project, or **No project**. A blank sheet starts on the last
   project used on this device, and you can change it; a draft keeps its own
   project.
4. Turn on **Confidential** to keep the note private. The line under the switch
   says **Never sent to a model. Left out of search and of exports unless you
   ask for it.** The switch starts off every time the sheet opens, and the
   draft kept on the device keeps the words, kind, due day and project, never
   the switch; while it is on the sheet says **The draft keeps the words, not
   this switch.**
5. Press **Save**, or press `⌘Enter` / `Ctrl+Enter`. **Cancel** closes the sheet.

When it is saved the sheet closes, and a line at the foot of the screen says
**Saved to <project>**, **Saved to your record** when no project is chosen, or
**Saved as confidential**, with **Undo** for a few seconds. The record store's
own Undo window is still five minutes after the line goes.

**Keep as a note** under an answer in Chat opens the same sheet with the
answer's words, without source numbers and Markdown. They are not kept on the
device as a draft. The app sends the conversation and the turn, and the server
reads there who wrote it: the item's origin is `inferred`, its source is named
after the AI and the conversation, and the source's locator is the
conversation's address. When the answer rests on an item that was taken back or
made confidential since, the server saves the note as confidential, whatever
the app asked for.

While you are offline the sheet says **You're offline** and **A note can't be
saved until you're back online. What you type stays here.** What you type is
also kept as a draft on the device, so closing the sheet by mistake and opening
it again brings the draft back. A sign-out takes the draft off the device; when
the session was ended on another device, the open page still has it after you
sign in. The last project used is kept on the device
too. The sheet sends the chosen project when it saves, so the saved item
belongs to it.

When the reply is lost on the way, press **Save** again: each save has a number,
and AGNTI gives back the note it has already instead of making a second one. It
remembers the numbers for a day, until it is restarted. The back button closes
an open sheet first, and the page behind it stays.

The **Add a note** surface in the gallery shows every state with made-up data:
empty, a typing draft, a promise with a due day and without, saving, refused
and offline.

## Days in a promise

A promise that is typed in Chat gets its due day from its words. The first day
that is named counts, worked out from the day the promise was saved:

| Words | The day |
|---|---|
| `today`, `tomorrow`, `the day after tomorrow` | Counted from the day it was saved |
| `by Friday`, `on Friday` | The next Friday to come. Said on a Friday, a week later |
| `this Friday` | The next Friday to come, or today |
| `next Friday`, `on Friday next week` | The Friday of the week that starts next Monday |
| `by Friday week`, `a week on Friday` | A week after the next Friday to come |
| `by the 5th` | The 5th of this month, or of the next one when it has gone |
| `by the 5th of December`, `by 5 Dec`, `by December 5th` | The next time that day comes |
| `by the 5th of December 2027`, `on 5/12/2027`, `by 2027-12-05` | That day. In figures the day comes before the month |
| `by Friday the 8th` | The 8th, when it is a Friday |
| `by the end of the month`, `by the end of April` | The last day of that month |

Words that look like a day and cannot be understood give no day, and the promise
shows under **No date**: a month that is spelt wrong, a day that does not exist,
such as `the 31st of November`, or a weekday and a date that do not agree.

## Share to AGNTI from another app

On Android, share a page or selected text to AGNTI from another app's share
sheet; sharing to AGNTI is not yet on iPhone. The screen is titled **Share to
AGNTI**. It shows the words in a **Note** box, with **From** and the address
when one was shared.

1. Edit the words if you need to.
2. Choose **Note**, **Decision**, **Fact** or **Promise**. A promise shows a
   **Due day** field and writes that day into its words, the same as Add a
   note.
3. Choose the project, or **No project**. It starts on the last project used
   on this device.
4. Turn on **Confidential** if the item should stay private. The switch sits
   under the project choice with the same words and the same meaning as in Add
   a note, and starts off.
5. Press **Keep** to keep it, or **Don't keep** to leave without saving.

**Keep** is the full-width main button and **Don't keep** is the quiet button
under it. What is kept goes through the same request as Add a note, so the
chosen kind, project and confidential switch are saved with it, and its source is **Said in AGNTI**.
After **Keep**, the screen says **Kept as a <kind> in your record** or **Kept as
a <kind> in <project>**, such as **Kept as a note in your record** or **Kept as
a promise in <project>**, with **Undo** for ten seconds and **Open item** to
open the item reader. Taking it back says **Taken back**; if taking it back
fails, it says **Not taken back** with the reason. **Don't keep** leaves for
Today and says **Nothing was kept**.

If nothing usable was shared, the screen says **Nothing to keep**. Text past
20,000 characters says **Too much to keep** and shows the limit. While saving,
**Keep** waits and the screen says **Keeping the note**. If the server refuses
it, the screen says **Couldn't keep the note** with the reason and keeps the
words in the field. Offline, **Keep** is off and says **You're offline**.

The **Share** surface in the gallery shows every state with made-up data,
including saving, kept, refused and offline.

## Find it again

Open **Find in your record** with the search button in the top bar on Chat on a
phone, **Search** in the side bar on a desk, or the command palette (`⌘K` or
`Ctrl+K`).

1. Type the words you remember.
2. Press **Find**.

Search runs in two passes. For two or more characters, or a single one such as €
or a Chinese character, it first looks for your exact words as a phrase in the
text, newest first. Then it runs a full-text
match on all the words together, which also finds other word forms, ranked best
first and the newest among equals. If both passes find nothing, it tries any of the words as a fallback.
Capitals do not matter, and full-text matching finds accented and unaccented
spellings alike.

The sheet says how many were found, such as **3 results**, or **5 of 20
results in decisions** when narrowed. Results are grouped under their kind word, with the
count for each group: **Note**, **Decision**, **Promise**, **Fact**, or the
pack's name for an item from a pack. Each row
shows its words and its source title when there is one, with matched words
marked. A date line starts with **Imported** and then **today**, **yesterday**,
**the 5th**, **5th November**, or the day and year when it is from another
year. A row with no readable date shows no date line. Within each kind group,
results stay in the order the server returned them. A screen reader reads a
row's kind, date, words and source title as its name. Choosing a row opens the
item in the item reader.

Find is disabled with the reason `Type what you're looking for` while the field
is blank, or `You're offline` while offline. While a search runs the sheet
shows loading cards shaped like the results and announces **Searching your
record**. If it fails, it says **Couldn't search your record**, gives the
reason and offers **Try again**. If nothing matches, it says **Nothing found**,
says **Try fewer words, or ask in Chat.** and offers **Ask in Chat**. While
you are offline the sheet says **You're offline** and **Search can't run until
you're back online. What you type stays here.**

Once results are found, one row of quiet filters narrows them by kind and
project. The kind chips read **Notes**, **Decisions**, **Promises** and
**Sources** (for facts), each with the true count for the words typed before
any chip is chosen; a chip with no matches is disabled unless it is already
chosen. Choosing a kind chip narrows at once, choosing it again widens the
results, and more than one kind can be chosen.

When the matching items span more than one project, a project control sits at
the end of that row. Until one is chosen it is a **Project** chip with a
chevron; choosing it opens the projects with results in the search, each with
its count for the words typed, most results first, in a menu on a desk and a
sheet from the bottom on a phone. Choosing a project replaces any earlier
choice and closes the list, and the control then shows the project's name with
a **Clear project** button. Only one project is chosen at a time. Kinds and the
project narrow together, and results with no project are left out while a
project is chosen. The filters work on the results already found in the
browser. The server's `GET /api/search` address also accepts an optional
`project` number.

With no words typed and while online, the sheet lists the last five successful
searches run from it on this device, newest first, under **Recent searches**,
with **Clear** to forget them. A repeated search moves to the top. Choosing a
recent search runs it again. This list is kept in the browser's local storage.
The last search and its results stay in the search sheet for the rest of the
browser session. Closing and reopening the sheet, or reloading the page, brings
them back; closing the tab forgets them.

When the words match the name of a project (two or more characters, up to
three projects), a **Projects** list appears above the results; choosing a
project opens its page.

What you type is treated as plain words, never as query syntax. The search
address accepts up to 200 characters, and the full-text match uses up to
sixteen different words. The record store leaves out superseded and
confidential items unless asked; the server's search route and the screen never
ask. Taken-back items are always left out.

The context a model is given is built by searching your record and keeping up
to 40 notes within a word budget. The default budget is 600 words. The setting
`AGNTI_CONTEXT_WORDS` allows 100 to 3,000 words, and the builder clamps any
request to between 50 and 4,000 words. The `GET /api/context` address takes a
query and an optional `words` from 50 to 2,000; with no `words` it uses the
setting's budget (600 by default). Each line carries its source number so an
answer can show its source. See [Using Chat](/use/chat/), [Finding notes for a
question](/use/finding-notes/) and [Gateway and spending caps](/run/gateway/).

## Replace, never delete

An item is replaced by being superseded, never edited or deleted.

- The record store's `supersede` takes the old item and a newer one. It saves
  the new item and marks the old one in one transaction.
- The old item stops being true exactly when the new item starts: its valid-until
  date is the new item's valid-from date. The new item keeps the old item's
  project unless one is given.
- The old item's words stay as they were, and search leaves it out by default.
- An item can be superseded only once, and a taken-back item cannot be
  superseded.
- `history` returns every version of an item, oldest first.

The database refuses, whoever asks:

- deleting an item or a source;
- changing an item's words, origin, source or other fixed fields after it is saved;
- superseding an item twice;
- an item marked `checked` without a passage.

**Correcting an item.** The server replaces an item with corrected words at
`POST /api/records/<id>/replace`, signed in only, with
`{ "text": …, "kind": … }` (`kind` is optional) and an optional `projectId`
(an existing project's number). The old item is kept and marked as replaced;
the new one takes its place, keeps the day it is about, keeps the project it
was in unless another is chosen, keeps whether it is confidential, and names
the source `Corrected in AGNTI`. A note that was kept from an AI's answer keeps
its own source and origin instead, so that it still says who wrote it. The earlier version stays as it was. An item
moves only between projects of the same kind, Work or Personal: the server
refuses any other move in plain words, and an item in no project may be filed
in either.
`GET /api/records/<id>/history` returns every version, oldest first. The limits:

- The words pass the same check as a new item's: 1 to 20,000 characters. Some
  characters, such as emoji, count as several.
- The kind may change between fact, decision and note.
  **A promise is not corrected:** its due day is read from its words when it was
  saved, so it is changed with Done or a new due day.
- **A confidential item stays confidential.** A correction cannot change who may
  see it.
- An item that was already replaced, or taken back, is not corrected (409).
  Correct the newest version instead.
- **A correction is not taken back with Undo** (409); it is corrected again.

From the item reader, **Correct** is offered for a current **Note**, **Decision**
or **Fact**, and not for a **Promise**, a version that has been replaced or an
item taken back. The reader gives the reason as
`A promise is changed with Done or a new due day`,
`This version has been replaced: correct the newest one` or
`This item was taken back`. **Correct** opens **Correct the item**, with the
item's words in **Words**, a **Kind** choice of **Note**, **Decision** or
**Fact**, a **Project** choice, and **Save** and **Cancel**. The Project choice
lists only projects of the same part of life as the item, Work or Personal; when
there are projects of the other part it says **Only Work projects are shown: an
item stays in Work or in Personal.** or **Only Personal projects are shown: an
item stays in Work or in Personal.** **No project** is offered only when the
item is in no project. While the projects load it says **Loading projects**. If
the projects list cannot be read, the Project part says **Projects could not be
read.** and offers nothing to choose, while the words and kind can still be
corrected. The sheet says
**The earlier version is kept.**, and for a confidential item
**The corrected item stays confidential.**. Before saving it refuses blank words
(`Type the corrected words.`), more than 20,000 characters
(`Keep the words under 20,000 characters.`) and an unchanged draft
(`Change the words, kind or project to save.`). Offline it says **You're offline** and
`A correction can't be saved until you're back online. What you type stays here.`;
while saving it says **Saving the correction**. A failed save says
**Couldn't save the correction** with the reason, keeping what
was typed and chosen. A sheet that was closed by mistake has the words again
when it opens, as long as the app is open; **Cancel** lets go of them. When the
item was corrected on another device meanwhile, the sheet says so, and the
words wait under **Correct** of the newer one. On save the reader opens the new version, and the old
version stays under **Earlier versions**. A version that was in another
project says **In Kitchen then** (using that project's name), or **In no
project then** when it had none.

The server refuses with plain words:

- a promise: 400 `a promise is not corrected: mark it done or move its due day`;
- a kind other than fact, decision or note: 400 `kind must be fact, decision or note`;
- words that are blank or over 20,000 characters: 400 `Text must be 1 to 20,000 characters`;
- a missing number: 404 `no such record`;
- words and kind that did not change: 409 `nothing was changed`;
- a project number that is not a whole number: 400 `project must be a project number`;
- a project number that does not name an existing project: 404 `no such project`;
- a move between Work and Personal: 400 `a Work item can only move to another Work project` or `a Personal item can only move to another Personal project`;
- a version already replaced: 409 `this item has already been replaced`;
- an item taken back: 409 `this item was taken back`;
- a version replaced while the request was in flight: 409 `this item is no longer current`;
- taking a correction back with Undo: 409 `a correction cannot be undone; correct it again`.

## Projects

Projects keep the things you work on apart. Each has a name of 1 to 80
characters and a part of your life: **Work** or **Personal**. Names are unique.

To add a project:

1. Open **Projects**.
2. Choose **Add project** in the top bar on a desk, or the plus button labelled
   **Add project** on a phone. The sheet is titled **Add a project**.
3. Type its name. Spaces at the start and end are removed before it is saved.
4. Choose **Work** or **Personal** under **Part of your life**.
5. Press **Add project**.

The list groups projects under **Work** and **Personal** headings, each with a
count. A row shows the project's name and a line such as `4 items · last
changed today` or `4 items · last changed not known`. If you close the add
sheet after typing a name, the app asks **Discard this project?** with
**Discard** and **Keep editing** before discarding it.

Choosing a project opens its own page at `/projects/<id>`. The page shows its
name, **Work** or **Personal**, when it last changed, its counts by kind, and
up to three groups, each showing five rows at first:

- **Due**: promises with a due day, earliest first. Each row shows the
  promise's words and `Due today` or `Due <day>`, such as `Due the 17th`; a late
  promise also carries an **Overdue** tag.
- **Recent**: current items, newest first, with their kind, `Added <day>` and
  source title.
- **Jobs**: running and waiting jobs, with the job's title, its status as a tag
  and its kind, **Build** or **Research**.

A group with more than five rows offers **Show all**, which loads up to 200
current items for Recent, and **Show fewer** once opened. Each row opens what
it shows: a **Due** or **Recent** row opens that item in the item reader, and a
**Jobs** row opens that job's detail. Closing the reader or the job's detail
returns to the project's page.

Under the title, **Projects** (whose accessible name is **Back to Projects**)
at the left and **Rename** at the right share the top line; **Rename** opens
the **Rename project** sheet to change the name, from 1 to 80 characters. Below
them is one row of actions: **Ask**, **Note**, **Job** and a magnifier icon for
**Find** at the right end. They keep their fuller words as accessible names:
**Ask about this project**, **Add a note to this project**, **New job for this
project** and **Find in this project**. **Ask** opens Chat inside that project,
and the answer and its sources come from that project alone; the line above the
composer says `Asking in <project name>`, and **Ask the whole record** clears
the project. **Note** opens the **Add a note** sheet with this project chosen.
**Job** opens the New job sheet on the **Summarise a project** starter filled
with the project's name. **Find** opens Search narrowed to this project. See
[Using Projects](/use/projects/).

Items in the record store can belong to a project, and the store can limit a
search to one project. The **Add a note** sheet and the share screen remember
the last project chosen on this device and send the chosen project when
saving. Chat asks inside a project when **Ask** opens it from that project's
page, what you keep there is saved in that project, and **Ask the whole
record** returns to the whole record. **Job** opens the New job sheet for that
project, but the job is saved with no project. **Planned.**

## Where this is in the code

- `apps/server/src/record/schema.ts`
- `apps/server/src/record/record.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/record/project-page.ts`
- `apps/server/src/record/correct-item.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/http/input-limits.ts`
- `apps/server/README.md`
- `apps/server/test/record.test.ts`
- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/capture.tsx`
- `apps/web/src/capture-model.ts`
- `apps/web/src/share-note.tsx`
- `apps/web/src/share-model.ts`
- `apps/web/src/screens/Search.tsx`
- `apps/web/src/search-model.ts`
- `apps/web/src/search-filters-model.ts`
- `apps/web/src/screens/Projects.tsx`
- `apps/web/src/project-page.tsx`
- `apps/web/src/project-page-model.ts`
- `apps/web/src/result-view.tsx`
- `apps/web/src/item-history-model.ts`
- `apps/web/src/marked-wrong.tsx`
- `apps/web/src/marked-wrong-model.ts`
- `apps/web/src/account-rows-model.ts`
- `apps/web/src/item-correct.tsx`
- `apps/web/src/item-correct-model.ts`
- `apps/web/src/item-api.ts`

*Checked against the code on the 28th of December 2026.*
