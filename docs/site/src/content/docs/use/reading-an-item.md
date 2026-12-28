---
title: Reading an item
description: "Opening an item and reading it whole, with its source."
sidebar:
  order: 13
---

Choosing a result in **Find in your record**, a citation or source chip in a Chat
answer, or **Replaces** or **Replaced by** inside another item opens the item
reader. It is a sheet from the bottom on a phone and a side panel on the right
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
  opens the Projects list, not the project's own page; see **Not yet**.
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

At the bottom, **Copy** copies the item's words. It changes to **Copied** for
two seconds, or **Couldn't copy** if the browser refuses; a screen reader hears
`Copied.` or `Couldn't copy.`. **This was wrong** opens a note form labelled
**What was wrong? (optional)**, with **Send** and **Cancel**. The note can be up
to 500 characters; when it is sent the line says **Thanks. It is kept in your
record.** On a saved offline copy, **This was wrong** is disabled with the
reason **You're offline**.

## Where this is in the code

- `apps/web/src/item-reader.tsx` and `apps/web/src/item-reader-model.ts`: the
  reader, its states and words, and the address word `item`.
- `apps/web/src/item-api.ts`: reads `GET /api/records/<id>`.
- `apps/web/src/App.tsx`: opens the reader from the address.
- `apps/server/src/record/read-item.ts` and `apps/server/src/http/server.ts`:
  the whole item reply behind sign-in.

## Not yet

- Opening a project's own page from the **Project** row is **Planned**. The row
  links to `/projects?project=<id>`, which opens the Projects list and does not
  select the project; a project's own page at `/projects/<id>` opens from the
  Projects list. See [Using Projects](/use/projects/).

See also [Using the Record](/use/record/), [Finding notes for a question](/use/finding-notes/) and [Using Projects](/use/projects/).

*Checked against the code on the 26th of December 2026 (evening).*
