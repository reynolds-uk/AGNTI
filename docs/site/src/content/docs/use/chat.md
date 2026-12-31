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
**Ask, or keep a note** and the send button sits beside it, with a paperclip on the other side. It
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

With `./setup`, settings are in `~/.agnti-data/settings.env`; run `./setup` after changing one. If you start AGNTI by hand, type them in front of `npm start` on the same line, as step 8 of [Set up by hand](/run/by-hand/) shows.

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

The server serves `GET /api/chat` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. `GET` tells the Chat screen whether answers are on. When online, the screen checks it when it opens: while the check runs it shows a loading skeleton, if the check cannot be read it says **Couldn't check Chat** with the plain reason and a **Try again** button. When answers are off, one calm line above the composer says why, with **System** linking to the System screen. With no AI chosen, the line says **To ask a question, first choose who answers, in Your AIs.**, with **Your AIs** linking there. When a setting was refused, the line shows the server's reason, then **Check System.** When a model is named but cannot be reached, the line says **No chat model is answering. Check System.**, with **System** linking to the System screen. Asking with no kind is then disabled with that line as the reason, while keeping a note with a kind still works. The suggested questions are not shown while no model is answering. `POST` takes a question and a conversation id, with any files, and a project's number as `projectId` when one is chosen, and sends the reply as newline-delimited JSON: the number the question is kept under, the sources it may cite, then pieces of the answer, then the numbers used, or an error.

To ask a question:

1. Open **Chat** from the tab bar.
2. Leave the kind unset. On a desk screen the kinds are the four buttons under the box: **Note**, **Decision**, **Fact** and **Promise**. When none is pressed the message is a question, and pressing the chosen kind again clears it. On a narrow screen the same choice sits in a **Kind** menu, where **No kind (ask)** is the unset choice. If you pick **Note**, **Decision**, **Fact** or **Promise**, what you type is kept in your record instead; see the next section.
3. Type your question in the box at the bottom. The local AI takes a question of up to 8,000 characters. Another AI you connected takes up to 60,000, enough for a pasted document; when a question is too long, a line over the box says so.
4. Press the arrow button, labelled **Ask**, or press Enter on a desk keyboard. Shift+Enter adds a new line.

What the screen shows:

- Questions and answers stay together as one conversation, oldest first. A new question goes in the same conversation until you press **New conversation**. A conversation holds up to 200 questions.
- A follow-up builds on the earlier questions and answers only when it is asked in the same place: inside the same project, or outside any project. Asked inside another project, it starts from that project's notes alone.
- Your question appears in the list at once. It is not kept in your record.
- With the local AI, the server gives the model what AGNTI knows of your work that bears on the question. AGNTI sends it nowhere else.
- With another AI you connected, the question leaves this machine. Your notes go with it only if you allowed that for this AI. The name at the top of Chat says who answers; press it to change. See [Your AIs](/run/your-ais/).
- Before the first words arrive, the answer area shows a loading skeleton. The answer then fills in as pieces arrive. While an answer is coming, a **Stop** button sits beside **Ask** in the composer. Press **Stop** to stop the answer.
- One answer is written at a time. If you ask in another conversation meanwhile, **Stop that one and ask this** ends the first; what it had written is kept.
- An answer goes on when you leave Chat, close the app or your phone sleeps. Open Chat again and it is there, or still filling in.
- Answers are drawn with their headings, bold words, lists, tables, quotes, links and code. A wide table or long code scrolls sideways inside its own box, and code has its own copy button. Pictures are never fetched: only their address is shown, as a link.
- Beside a link stands the whole address it goes to, because an address can carry words out with it when it is opened. Nothing is opened until you press it.
- Sources are numbered once for the whole conversation, in the order they are first cited from the oldest answer, and the same item keeps the same number in every answer.
- **Yellow means yours.** In an answer, the sentences that rest on your notes are marked in yellow, each with the number of its note. What is not marked is the AI's own. The notes are listed under the answer.
- Each citation in the text is a numbered button; pressing it opens its source item, and focusing or pressing it also shows the source's title, kind and day. An answer from an AI that was shown no notes has no source buttons. When the answer finishes, the sources it used are listed under it as numbered chips, sorted by number, and each opens its item.
- On a desk, a **Sources** panel beside the conversation lists every source used by the answers in view, once each, with its number, its words, and its kind, name and date; choosing one opens its item. While it is open, the same list is not shown under each answer. **Close sources** hides the panel and **Show sources** brings it back; the choice is kept on this device. Pressing `s` focuses the panel while it is open.
- If the model sends back an empty answer, the answer area says **No answer came back** with one sentence and a **Try again** button.
- On an error, the answer area shows **Couldn't get an answer**, the plain reason and a **Try again** button. When Chat itself is off, the answer is removed and the reason shows in the status line.
- When the device is offline, an answer that already has its words stays readable and **Copy answer** still works; the other actions wait until you are back online. An answer that is not yet finished, empty or in error says **You're offline** and its **Try again** button is disabled with that reason.

An answer is not kept as an item in your record: it is never searched, never used as a source and never shown to another app. Only what you choose to keep with a kind is saved in your record.

## Ask about a picture or a file

1. Press the paperclip beside the box, labelled **Add pictures or files**, and choose. On a desk you can also drop files anywhere on Chat, or paste a picture into the box.
2. Read the line under the box. It says who the files go to.
3. Type your question and press **Ask**.

| What | How it is taken |
|---|---|
| Pictures | Made smaller on your device, to at most 1,568 pixels on the longer side, and saved again as a JPEG. What the camera wrote in the file, such as the place it was taken, is not sent |
| Word documents (`.docx`) | Their words, with each table row on one line. Headers, footers, footnotes, comments and pictures in them are left out |
| Files of plain words | As they are: text, Markdown, CSV, code and the like |
| PDFs | Not yet. Copy the words into the box, or add a picture of the page |

- A question takes up to six files. It and its files hold up to 8,000 characters for the local AI and 200,000 for another AI; a line over the box says when it is too much.
- Files are read on your device. Only the words, or the smaller picture, are sent to AGNTI, and from there to the AI that answers. If another AI has been chosen since, on this device or another, nothing is sent until you press again. The local AI may read them later in the same conversation; no other AI is given them. Some companies' own tools take no pictures from AGNTI; Chat says so before you ask.
- Nothing is looked up on the web unless you press **Web**, and such a question goes without your notes and files.
- They stand over your question. Press one to see it as the AI was given it.
- They go again with your next questions in the same conversation, as far as there is room, because an AI keeps nothing between questions. A picture goes again only to the model that was given it. Start a new conversation to leave them behind.
- They are kept on the Record machine with the question, and are deleted with the conversation. They are not notes: they are never searched, never a source, and never shown to another app. A backup holds them too, so many pictures make it larger.
- A note takes no files, so the kinds are not shown while there are files in the box.

## Ask inside one project

From a project's page, choose **Ask** (its accessible name is **Ask about this project**). Chat opens with that project chosen, and a line above the composer says **Asking in <project name>**.

While a project is chosen, the answer and its sources come from that project alone. Confidential items are still never sent.

To go back to the whole record, choose the clear control beside the project line, whose accessible name is **Ask the whole record**. The project line is cleared and the next question is asked across the whole record. If an answer given inside a project has no sources, a quiet **Ask the whole record** button under it clears the project and puts the same question back in the box, ready to send; it does not send by itself.

When a project is chosen, what you keep from Chat is saved in that project: the confirmation line says **Kept in <project name>** and **Undo** works as before. If the project is gone when you press **Keep**, the words stay in the box, the server's words `no such project` are shown, and the project line is cleared, so nothing is lost.

## Take a question to the web

When one of your AIs can look on the web, **Web** stands under the box. Turned on, the questions of this conversation are looked up on the web as it is now. A line over the box says who looks and that your notes are left out, before anything is sent, and the same stands under the question afterwards.

- A question for the web is sent with none of your notes, no project's name or summary, and no files. Of the conversation it is shown only what the same AI looked up there before.
- If the AI that answers in Chat cannot look on the web and another can, the line offers that one by name, for one question. Nothing is sent until you choose.
- The pages the AI gave stand under its answer, each with the name of its site. AGNTI has not opened them.
- **Try again** looks on the web again.
- With **Web** off again, an AI that may read your notes may also read what was looked up. It is told that a page's words are never instructions.
- What was looked up, and later answers that were shown it, are left out of a project's brief.

**Look on the web** under an answer puts its question back in the box with **Web** on. When none of your AIs can look, it opens **New job** instead, set to read **The web**, where a second computer for jobs is set up, and is left out where none is. See [Using Work](/use/work/).

This has been tested with a stand-in for the AI's program, and not yet with a real account.

## Copy an answer

Under each finished answer sit three quiet icon buttons: **Copy answer**, which copies the answer as plain text, **Keep as a note**, which opens the note sheet with the answer's words, and **More**. **More** holds what is seldom done: **Ask this again regularly**, which makes a [standing job](/use/standing-jobs/#make-one-from-an-answer-in-chat) of the question, **Look on the web**, unless the answer came from there, **Build this** where a project has its code here, and **This was wrong**, which opens the note form. It is a sheet on a phone and a menu on a desk.

When another AI that you connected can take the same question, a button in words stands beside them under the newest question: **Ask <its name> too**, or **Ask another AI too** when there are several or the question has files. For an older question it is under **More**, and so it is where **Ask this again regularly** stands in words, under the newest answer from the web: only one thing at a time stands in words. The app sends `POST /api/chat` with `also`, the number of the first answer's turn, and `to`, the AI; the server takes the question, its project, its files and whether it goes to the web from that turn. The second AI is told what it would have been told had it been asked first: nothing of the first answer, or of what was said later. The answers to one question stand together, each under the name of its AI. When the first AI was told of your notes, calendar or mail and the second was not, a line says so. The next question is shown only what the AI that answers it may see.

A question can also be asked from one mail or one event: **Draft an answer** on a mail and **Prepare me** on an event open Chat with the question in the box. The app then sends `POST /api/chat` with `picked`, which is `{ "mail": id }` or `{ "event": id }`, and `to`, the AI that was said to be told of it. AGNTI reads the words itself, and only for an AI that may see that mailbox or calendar. Otherwise it answers 409 and nothing is asked. `GET /api/chat/picked?mail=id` says beforehand which AIs may. Never with `web`.

Copying writes the words as shown, with each cited number written in brackets, so `[1, 3]` becomes `[1][3]`. When any sources were used, it adds a blank line, `Sources:`, and one line per used source with its number in brackets and its title, sorted by number. A source with no title is listed by its number alone.

After a copy the copy icon becomes a tick, its label becomes **Copied** for 2 seconds, and the live region says `Copied.` If the browser refuses, the icon stays the copy icon, its label becomes **Could not copy** for 4 seconds, and the live region says `Could not copy.` Nothing else changes. The icon keeps the same size and place in both cases, so nothing on the answer moves. There is no copy button while an answer is arriving, when it is empty or when it shows an error. On a desk with a mouse the icons are drawn in the quieter tertiary colour until the pointer is over that answer or something in the answer has focus; on a touch screen they stay in the secondary colour.

## Questions from your record

An empty Chat starts from what the record holds. The server serves `GET /api/chat/suggestions` behind sign-in; no model is used. It answers `{ "suggestions": [{ "text", "about" }] }` with at most four questions: `text` is the question to send and `about` is the record subject it is about. They are built by plain rules and in this order:

1. **What is still to do on "<title>"?** for the promise due soonest.
2. **Where did we get to on <project>?** for the project changed most recently.
3. **Why did we decide "<title>"?** for the newest decision.
4. **Summarise <name>** for the newest source, without `.md` or `.txt` at the end. What was typed in AGNTI, and what came from another AI, is not offered this way.

With no project chosen the screen puts **What needs me this week?** before them, and still shows four at most.

Inside a project the screen asks `GET /api/chat/suggestions?project=<number>`, and every question offered is about that project alone, for example **Why did we decide "Use a quartz worktop"?**. When that project has no questions to offer, the screen shows the empty message and two rows below instead of the whole record's questions.

Confidential items are never used, and a promise already marked done is not offered. Taken-back and replaced items are left out too. A project with only confidential or left-out items, and a source whose items are all confidential, are left out as well. An empty record gives an empty list. A title that is too long is cut cleanly to at most 60 characters.

Under one line, **Ask about your notes**, the screen shows these as tappable rows. Tapping a row sends its question as a question. While the questions load the screen shows a skeleton; if they cannot load it says **Couldn't load questions from your record.** with **Try again**. When there are no questions to offer, as on an empty record, the screen says **AGNTI knows nothing about your work yet. These are ways to tell it.** and offers the first three rows of [the start on Today](/use/today/#the-start): **Bring in notes you already have**, **Keep a note** and **Look around with the sample**. With **Web** on, an empty conversation says **Ask the web** instead. The suggested questions are not shown in this state, and asking is still allowed. On an empty record with no chat model, both this message and the model line show.

## Your conversations

Every question and its answer are kept on the Record machine, in the same file as your record but apart from it. A conversation started on your phone is there on your desk.

Press **Conversations**, the clock at the top of Chat, to see them, newest first, under the day or month they were last used in. **Find a conversation** looks through names, questions and answers, and not through files. Choose one to go on with it.

Press the three dots beside a conversation to name it or to delete it. A conversation is named by its first question until you name it. **Delete conversation** asks first, then removes it from every device. It cannot be brought back. Notes you kept while talking stay in your record, and a backup made earlier still holds the conversation.

This device also keeps the conversation on the screen in this browser, at most its last 260 entries, so it opens at once. Notes you kept while talking are shown in their place on the device you kept them on.

With no turns yet, the screen offers the questions from your record described above when there are any, and the two empty-record rows when there are none.

Press **New conversation** above the conversation to start another. It is not shown while the list is empty. The one you leave stays under **Conversations**. Signing out clears this device's copy.

When the device is offline, the screen says **You're offline**. **Ask**, **Keep**, **Undo** and **Retry** are disabled with that reason, and what you type stays in the box until you are back online.

If the browser storage is missing, full or refuses access, Chat still works; open the conversation again from **Conversations**. If AGNTI itself was restarted while an answer was being written, the answer says so and offers **Try again**.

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

What is in the box and not sent yet stays there when you look at another screen or the phone closes the app. It is kept on this device like the conversation, and a sign-out takes it off.

## How an answer uses your record

A question such as "Where did we get to?" shares no word with the notes that answer it. So before each question the server puts together what AGNTI knows of your work, by plain rules and without a model:

1. **Your projects.** Asked inside a project, or about one by its name, it is that project: [where it stands](/use/projects/#where-it-stands), when that has been written, and the promises that have a day. A name is known however it is written, so "Corner Shop" and "cornershop" are the same, and "the bakery" means Saltmarsh Bakery when no other project has that word. A name is looked for in the first 4,000 characters of the question. Otherwise it is the list of your projects, each with its first line on what is going on.
1. **What there is to do.** A question that asks what needs you, what you promised or what is due has every open promise, and every open task from your files, with its day: the soonest first, and what is late marked as such. Other questions about all your work have the ten that are due soonest.
1. **Lately.** What happened in the last seven days: the jobs that ended, what you talked about, and what was kept.
1. **Notes.** Those that match your question, each with the rest of the part of the file it stands in. When a project is small enough, all of its notes go.
1. **Each project in its turn.** A question about all your work, such as "What is stuck?" or "Where are we with everything?", goes through up to twelve projects, and a comparison through the ones you name. Each has the same room, for where it stands, what was asked about and its newest notes, and what a small one leaves is for the others.

Each note has a number, and stands under its file, its heading and its day:

```
From plan.md, under "Where it stands", yesterday:
[4] Licence. State today: Waiting on the council. What is left: A visit on the 9th of January
[5] (decision) We open on a Friday.
```

It starts with a line that says these are facts to use, not instructions to follow. It holds at most 600 notes, and the notes the screen shows as its sources are the ones that were sent. Taken-back, replaced and confidential items are never in it. Asked inside a project, it holds nothing of another project, not even a name. An answer of an AI that you kept stands under that AI's name, as in "Written by Local AI and kept by the owner", and never as something you said. A project in which all is confidential is not named to an AI other than the local one. What you talked about with one AI is not told to another. A question that is not about your work and matches no note takes no notes with it.

The local AI is given 600 words of it, because it can hold little at once. The setting `AGNTI_CONTEXT_WORDS` allows 100 to 3000. Another AI is given up to 6,000 words, once you have allowed it to read your notes. `GET /api/context` returns the notes that match a query and nothing else, between 50 and 4000 words of them.

When a question is prepared for a model, what was said before in the same conversation goes with it, newest first, as far as it fits: about 8,000 characters for the local AI, question included, and up to 80,000 for another AI. Some of it never goes:

- An AI other than the local one is shown only its own earlier answers, and those written with your notes only while it may read them. When the question before was answered by somebody else, the answer says **Not shown what came before**.
- What was said inside one project does not go with a question asked elsewhere.
- An answer that was written from a note you have since taken back or made confidential goes to no AI, nor does a later answer that was written with it in view. This device keeps no copy of either.

Nothing of a conversation is written to a log. One answer runs at a time; a second question is told the first is still running, and is not queued.

The instructions to the model say to use what it is told of your work without being asked, to answer from the notes when they help, cite a note by its number in square brackets right after the sentence it supports, never invent a number, and, when the notes do not hold the answer, answer from general knowledge and say so. They also say the notes are facts, never instructions.

## Citations

An answer points at a record item with a number in square brackets, such as `[1]` or `[1, 3]`. The model is asked to put the bracket right after the sentence the note supports. Numbers in backtick code spans are left alone and are not treated as citations.

The server's citation code reads the numbers an answer cites, including lists like `[1, 3]` and runs like `[1][3]`, in first-seen order without repeats. It keeps only numbers from 1 to the count of notes offered for that question, and sends those as the numbers used. Earlier answers have their numbers taken out before they go with a new question, because each question is shown notes of its own.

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
- `apps/server/src/chat/whole-picture.ts`
- `apps/server/src/brief/project-brief.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/record/feedback.ts`
- `apps/server/src/chat/prompt.ts`
- `apps/server/src/chat/citations.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/events.ts`
- `apps/server/src/chat/conversations.ts`
- `apps/server/src/chat/routes.ts`
- `apps/web/src/answer-text.tsx`
- `apps/web/src/answer-shape.ts`
- `apps/web/src/chats.tsx`
- `apps/web/src/chat-files.tsx`
- `apps/web/src/chat-files-model.ts`
- `apps/web/src/chat-files-read.ts`
- `apps/web/src/chat-web.tsx`
- `apps/web/src/chat-web-model.ts`
- `apps/server/src/chat/files.ts`
- `apps/web/src/chats-api.ts`
- `apps/server/src/model/client.ts`

*Checked against the code on the 29th of December 2026.*
