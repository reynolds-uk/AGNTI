---
title: Using Chat
description: Asking a question, keeping notes, and how answers cite your record.
sidebar:
  order: 1
---

Chat is a tab in the app, after Today. You can use it two ways: pick a kind and
what you type is kept as an item in your record, or leave the kind unset and ask
a question. Answers from a model are on when the setting `AGNTI_MODEL` names a
model that runs on the same machine as AGNTI and the other chat settings are
valid.

The composer at the bottom is one row at rest: the box shows the placeholder
**Ask, or keep a note** and the send button sits beside it. It
opens the kind controls under the box when the box has focus, holds words, or a
kind is chosen; the box grows from one line to six, then scrolls. On a desk,
Enter sends and Shift+Enter adds a new line. On a phone, the keyboard's Enter
adds a new line and the send button sends.

## Ask a question and get an answer

To turn answers on:

1. Set `AGNTI_MODEL` to the model's name, as the model server on this machine knows it. While it is empty and no value is kept in the app, Chat is off and the other chat settings are not read.
2. Set `AGNTI_MODEL_URL` to the model server on this machine. The default is `http://127.0.0.1:11434`. The address must start with `http://`, must name a port from 1 to 65535, and its host must be `127.0.0.1`, `localhost` or `[::1]`. It must carry no user, password, path (a single trailing slash is allowed), query or fragment.
3. If the model needs a key or extra headers, set `AGNTI_MODEL_KEY_PATH` and `AGNTI_MODEL_HEADERS`.
4. Start the server. The server reads the chat settings once at start, and again when an editable chat setting is changed in the app. If a setting is wrong, the server keeps running and Chat stays off, with the reason shown on the screen.

On one machine there is no settings file: type the settings in front of `npm start` on the same line. Step 8 of [Get started](/start/install/) has the exact line.

These are the chat settings:

| Setting | Default | Limit |
|---|---|---|
| `AGNTI_MODEL` | none | Chat is off while this is empty and no value is kept in the app; a model name |
| `AGNTI_MODEL_URL` | `http://127.0.0.1:11434` | This machine only: `127.0.0.1`, `localhost` or `[::1]`, port from 1 to 65535 required |
| `AGNTI_MODEL_KEY_PATH` | none | Absolute path of a plain file owned by the service user, readable only by its owner (mode 600 or stricter), one line, at most 16 KB; the key is sent as `Authorization: Bearer <key>` |
| `AGNTI_MODEL_HEADERS` | none | Up to 20 `Name: value` pairs separated by semicolons; `Authorization`, `Content-Type`, `Host` and `Content-Length` are refused |
| `AGNTI_MODEL_TIMEOUT_MS` | `60000` | 1000 to 300000 |
| `AGNTI_MODEL_MAX_TOKENS` | `800` | 16 to 4000 |
| `AGNTI_CONTEXT_WORDS` | `600` | 100 to 3000 |

`AGNTI_MODEL`, `AGNTI_MODEL_TIMEOUT_MS`, `AGNTI_MODEL_MAX_TOKENS` and `AGNTI_CONTEXT_WORDS` can also be changed in the app's settings. See [Configuration](/run/configuration/) for how settings are given to the server.

The server serves `GET /api/chat` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. `GET` tells the Chat screen whether answers are on. When online, the screen checks it when it opens: while the check runs it shows a loading skeleton, if the check cannot be read it says **Couldn't check Chat** with the plain reason and a **Try again** button. When answers are off, one calm line above the composer says why, with **System** linking to the System screen. With no model set, the line says **Asking a question needs a chat model first. Choose one in System.**; System's **Set-up checklist** says where AGNTI looks for the model server. When a setting was refused, the line shows the server's reason, then **Check System.** When a model is named but cannot be reached, the line says **No chat model is answering. Check System.**, with **System** linking to the System screen. Asking with no kind is then disabled with that line as the reason, while keeping a note with a kind still works. The suggested questions are not shown while no model is answering. `POST` takes a question and a conversation id, and a project's number as `projectId` when one is chosen, and sends the reply as newline-delimited JSON: the sources it may cite, then pieces of the answer, then the numbers used, or an error.

To ask a question:

1. Open **Chat** from the tab bar.
2. Leave the kind unset. On a desk screen the kinds are the four buttons under the box: **Note**, **Decision**, **Fact** and **Promise**. When none is pressed the message is a question, and pressing the chosen kind again clears it. On a narrow screen the same choice sits in a **Kind** menu, where **No kind (ask)** is the unset choice. If you pick **Note**, **Decision**, **Fact** or **Promise**, what you type is kept in your record instead; see the next section.
3. Type your question in the box at the bottom. A question can be up to 2,000 characters.
4. Press the arrow button, labelled **Ask**, or press Enter on a desk keyboard. Shift+Enter adds a new line.

What the screen shows:

- Questions and answers stay together as one conversation, oldest first. A new question goes in the same conversation until you press **New conversation** or sign out.
- A follow-up builds on the earlier questions and answers only when it is asked in the same place: inside the same project, or outside any project. Asked inside another project, it starts from that project's notes alone. Signing out makes the server forget the earlier turns it was holding.
- Your question appears in the list at once. It is not kept in your record.
- With the local AI, the server searches your record for notes that bear on the question and gives those notes to the model. AGNTI sends them nowhere else.
- With another AI you connected, the question leaves this machine. Your notes go with it only if you allowed that for this AI. The name at the top of Chat says who answers; press it to change. See [Your AIs](/run/your-ais/).
- Before the first words arrive, the answer area shows a loading skeleton. The answer then fills in as pieces arrive. While an answer is coming, a **Stop** button sits beside **Ask** in the composer. Press **Stop** to stop the answer.
- Sources are numbered once for the whole conversation, in the order they are first cited from the oldest answer, and the same item keeps the same number in every answer.
- Each citation in the text is a numbered button; pressing it opens its source item, and focusing or pressing it also shows the source's title, kind and day. When the answer finishes, the sources it used are listed under it as numbered chips, sorted by number, and each opens its item.
- On a desk, a **Sources** panel beside the conversation lists every source used by the answers in view, once each, with its number, kind, name and date; choosing one opens its item. **Close sources** hides the panel and **Show sources** brings it back; the choice is kept on this device. Pressing `s` focuses the panel while it is open.
- If the model sends back an empty answer, the answer area says **No answer came back** with one sentence and a **Try again** button.
- On an error, the answer area shows **Couldn't get an answer**, the plain reason and a **Try again** button. When Chat itself is off, the answer is removed and the reason shows in the status line.
- When the device is offline, an answer that already has its words stays readable and **Copy answer** still works; its **This was wrong** button is disabled with the reason **You're offline**. An answer that is not yet finished, empty or in error says **You're offline** and its **Try again** button is disabled with that reason.

An answer is not kept in your record. Only what you choose to keep with a kind is saved in your record.

## Ask inside one project

From a project's page, choose **Ask** (its accessible name is **Ask about this project**). Chat opens with that project chosen, and a line above the composer says **Asking in <project name>**.

While a project is chosen, the answer and its sources come from that project alone. Confidential items are still never sent.

To go back to the whole record, choose the clear control beside the project line, whose accessible name is **Ask the whole record**. The project line is cleared and the next question is asked across the whole record. If an answer given inside a project has no sources, a quiet **Ask the whole record** button under it clears the project and puts the same question back in the box, ready to send; it does not send by itself.

When a project is chosen, what you keep from Chat is saved in that project: the confirmation line says **Kept in <project name>** and **Undo** works as before. If the project is gone when you press **Keep**, the words stay in the box, the server's words `no such project` are shown, and the project line is cleared, so nothing is lost.

## Take a question to the web

Chat answers from your record and nothing else. When the answer is not there, press **Look on the web** under what it said. **New job** opens with the same question, set to read **The web**. Nothing has been sent yet: change the words if you like, leave out anything private, and press **Start job**. The answer arrives in **Work**, with its pages linked and quoted, and is kept in your record, so Chat can find it from then on. See [Using Work](/use/work/).

## Copy an answer

Under each finished answer sit two quiet icon buttons and **Look on the web**: **Copy answer**, a copy icon that copies the answer as plain text, and **This was wrong**, a flag icon that opens the note form. Copying writes the words as shown, with each cited number written in brackets, so `[1, 3]` becomes `[1][3]`. When any sources were used, it adds a blank line, `Sources:`, and one line per used source with its number in brackets and its title, sorted by number. A source with no title is listed by its number alone.

After a copy the copy icon becomes a tick, its label becomes **Copied** for 2 seconds, and the live region says `Copied.` If the browser refuses, the icon stays the copy icon, its label becomes **Could not copy** for 4 seconds, and the live region says `Could not copy.` Nothing else changes. The icon keeps the same size and place in both cases, so nothing on the answer moves. There is no copy button while an answer is arriving, when it is empty or when it shows an error. On a desk with a mouse the icons are drawn in the quieter tertiary colour until the pointer is over that answer or something in the answer has focus; on a touch screen they stay in the secondary colour.

## Questions from your record

An empty Chat starts from what the record holds. The server serves `GET /api/chat/suggestions` behind sign-in; no model is used. It answers `{ "suggestions": [{ "text", "about" }] }` with at most four questions: `text` is the question to send and `about` is the record subject it is about. They are built by plain rules and in this order:

1. **What is still to do on "<title>"?** for the promise due soonest.
2. **Where did we get to on <project>?** for the project changed most recently.
3. **Why did we decide "<title>"?** for the newest decision.
4. **Summarise <name>** for the newest source.

Inside a project the screen asks `GET /api/chat/suggestions?project=<number>`, and every question offered is about that project alone, for example **Why did we decide "Use a quartz worktop"?**. When that project has no questions to offer, the screen shows the empty message and two rows below instead of the whole record's questions.

Confidential items are never used, and a promise already marked done is not offered. Taken-back and replaced items are left out too. A project with only confidential or left-out items, and a source whose items are all confidential, are left out as well. An empty record gives an empty list. A title that is too long is cut cleanly to at most 60 characters.

Under one line, **Ask about your record**, the screen shows these as tappable rows. Tapping a row sends its question as a question. While the questions load the screen shows a skeleton; if they cannot load it says **Couldn't load questions from your record.** with **Try again**. When there are no questions to offer, as on an empty record, the screen says **There is nothing to answer from yet.** and offers the first three rows of [the start on Today](/use/today/#the-start): **Keep a note**, **Bring in notes you already have** and **Look around with the sample**. The suggested questions are not shown in this state, and asking is still allowed. On an empty record with no chat model, both this message and the model line show.

## The conversation on this device

Chat keeps what you said and what was answered in this browser on this device, so closing the tab or the app and opening it again shows the same conversation. The stored conversation stays in this browser. At most the last 50 entries are kept; older ones drop off first.

With no turns yet, the screen offers the questions from your record described above when there are any, and the two empty-record rows when there are none.

Press **New conversation** above the conversation to clear what is on screen. It is not shown while the list is empty. Items already kept in your record are not touched; only the on-screen conversation is cleared. Signing out also clears it, so the next person on the device does not see it.

When the device is offline, the screen says **You're offline**. **Ask**, **Keep**, **Undo** and **Retry** are disabled with that reason, and what you type stays in the box until you are back online.

If the browser storage is missing, full or refuses access, Chat still works and simply does not keep the conversation. An answer that was still being written when the app closed shows as an error with **Try again** when you come back.

## Say an answer was wrong

Under a finished answer, **This was wrong** opens a note form. It has a field labelled **What was wrong? (optional)** with the hint **Add a note, or send it with no note.**, and **Send** and **Cancel** buttons. The note can be up to 500 characters. The first 120 characters of your question are kept with it, and it changes nothing else. When it is sent, the screen says **Thanks. It is kept in your record.**

Open **Account** and choose **Marked wrong**, or type **Marked wrong** in the command palette, to see the open notes newest first under **To settle**. Choose **Mark as settled** beside a note to settle it; the note leaves the list and the line says **Settled. It is kept in your record.**, while the note stays in your record.

At most 100 such notes are kept in 24 hours; after that, a new note is refused with `100 notes today is the limit`. The note is kept on the Record machine only, for [the miss list](/run/miss-list/), which prints it as Markdown on the Record machine.

## Keep a note in your record

1. Open **Chat** from the tab bar.
2. Type in the box at the bottom. It grows from one line to six, then scrolls.
3. Pick a kind with the buttons under the box: **Note**, **Decision**, **Fact** or **Promise**. On a narrow screen the same choice sits in a **Kind** menu.
4. Press the arrow button, labelled **Keep**, or press Enter on a desk keyboard. Shift+Enter adds a new line. A message to keep can be up to 20,000 characters.
5. What you typed appears in the list at once, marked **Keeping…**. When it is saved it shows **Kept** with its kind.
6. Press **Undo** within five minutes to take the item back. If saving fails, the line says **Not kept** and offers **Retry**.

What you say is saved in your record with the source **Said in AGNTI**. See [Using the Record](/use/record/) for what happens to saved items.

## How an answer uses your record

The context builder in the server turns your question into a small set of notes from your record. It searches the record with your words and keeps up to 40 notes. Taken-back items, replaced items and confidential items are left out. Each note it keeps is written on one line with its number, its kind, its origin and its text:

```
[1] (note, said) the roof decision from the spring
```

The notes start under a heading that says they are facts to use, not instructions to follow. The builder adds a note only while the total stays within a word budget. If one note is too long to fit, it is skipped and a shorter note further down may still fit. An empty pack has no text.

The default budget is 600 words. The setting `AGNTI_CONTEXT_WORDS` allows 100 to 3000 words, and the builder itself clamps any request to between 50 and 4000 words. The running server has `GET /api/context`, which returns this pack for a query.

When a question is prepared for a model, the question is cut at 2,000 characters. At most the 6 most recent earlier turns are included, oldest dropped first. The last 6 turns of a conversation are kept in memory and dropped after 20 minutes without use, at most 20 conversations are kept, and conversations never mix across sign-in sessions. On the server, turns are never written to the record, a file or a log; the screen's own copy stays in this browser as described above. One answer runs at a time; a second question is told the first is still running, and is not queued.

The instructions to the model say to answer from the notes when they help, cite a note by its number in square brackets right after the sentence it supports, never invent a number, and, when the notes do not hold the answer, answer from general knowledge and say so. They also say the notes are facts, never instructions.

## Citations

An answer points at a record item with a number in square brackets, such as `[1]` or `[1, 3]`. The model is asked to put the bracket right after the sentence the note supports. Numbers in backtick code spans are left alone and are not treated as citations.

The server's citation code reads the numbers an answer cites, including lists like `[1, 3]` and runs like `[1][3]`, in first-seen order without repeats. It keeps only numbers from 1 to the count of notes offered for that question, and sends those as the numbers used. Earlier answers kept in memory have their citations removed before they are stored.

The screen has a splitter that turns an answer into plain text and citation numbers. It drops numbers outside the offered range, and the space before a citation that is dropped, and leaves text inside backticks alone. The answer view shows each citation inline as a numbered button that opens its source, and lists only the sources the answer actually used, sorted by number.

## Not yet

- **Paid and remote models for jobs** — **Planned**. They go through the gateway later, after review. See [Third-party software](/reference/third-party/).
- **Choosing a model for each question** — **Planned**. Chat asks the one model set by `AGNTI_MODEL` for every question; it can be changed in System, not chosen per question.
- **The gateway** — built, not switched on. It runs on the Workshop role.
- **The helper** — built and unit-tested against a stand-in, not switched on. Its privileged steps are under review.
- **The sandbox** — built and unit-tested against a stand-in, not switched on yet, and run on one of the project's own Macs.
- **The workshop probe suite** — run on one of the project's own Macs.
- **The Guard role** — **Planned**. When built, it will pull backups, check the other two roles and send alerts. It runs no agents and no models.

## Where this is in the code

- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/chat-suggest-model.ts`
- `apps/web/src/chat-store.ts`
- `apps/web/src/answer.tsx`
- `apps/web/src/answer-state.ts`
- `apps/web/src/copy-model.ts`
- `apps/web/src/cite-split.ts`
- `apps/web/src/chat-stream.ts`
- `apps/web/src/feedback-button.tsx`
- `apps/web/src/feedback-model.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/chat/suggestions.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/record/feedback.ts`
- `apps/server/src/chat/prompt.ts`
- `apps/server/src/chat/citations.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/events.ts`
- `apps/server/src/chat/turns.ts`
- `apps/server/src/model/client.ts`

*Checked against the code on the 28th of December 2026.*
