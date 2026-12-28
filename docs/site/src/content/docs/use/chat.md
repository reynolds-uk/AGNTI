---
title: Using Chat
description: Asking a question, how answers cite your record, and what Chat does not do yet.
sidebar:
  order: 1
---

Chat is the first tab in the app. You can use it two ways: pick a kind and what you type is kept as an item in your record, or leave the kind unset and ask a question. Answers from a model are built and on when the setting `AGNTI_MODEL` names a model that runs on the same machine as AGNTI.

## Ask a question and get an answer

To turn answers on:

1. Set `AGNTI_MODEL` to the model's name, as the model server on this machine knows it. While it is empty, Chat is off.
2. Set `AGNTI_MODEL_URL` to the model server on this machine. The default is `http://127.0.0.1:11434`. The address must start with `http://`, must name a port, and its host must be `127.0.0.1`, `localhost` or `[::1]`.
3. Start the server. The server reads the chat settings once at start. If a setting is wrong, the server keeps running and Chat stays off, with the reason shown on the screen.

The other chat settings come from the environment:

| Setting | Default | Limit |
|---|---|---|
| `AGNTI_MODEL` | none | Chat is off while this is empty |
| `AGNTI_MODEL_URL` | `http://127.0.0.1:11434` | This machine only: `127.0.0.1`, `localhost` or `[::1]`, port required |
| `AGNTI_MODEL_TIMEOUT_MS` | `60000` | 1000 to 300000 |
| `AGNTI_MODEL_MAX_TOKENS` | `800` | 16 to 4000 |
| `AGNTI_CONTEXT_WORDS` | `600` | 100 to 3000 |

See [Configuration](/run/configuration/) for how settings are given to the server.

The server serves `GET /api/chat` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. `GET` tells the Chat screen whether answers are on. The screen checks once when it opens: while the check runs it shows a loading skeleton, if the check cannot be read it says **Couldn't check Chat** with the plain reason and a **Try again** button, and when answers are off it shows the reason in a status line. `POST` takes a question and a conversation name, and sends the reply as newline-delimited JSON: the notes found, then pieces of the answer, then the numbers used, or an error.

To ask a question:

1. Open **Chat** from the tab bar.
2. Leave the kind as **No kind (ask)**. If you pick **Note**, **Decision**, **Fact** or **Promise**, what you type is kept in your record instead; see the next section.
3. Type your question in the box at the bottom. It grows from one line to six, then scrolls.
4. Press the arrow button, labelled **Ask**, or press Enter on a desk keyboard. Shift+Enter adds a new line.

What the screen shows:

- Your question appears in the list at once. It is not kept in your record.
- The server searches your record for notes that bear on the question and gives those notes to the model. Nothing leaves this machine.
- Before the first words arrive, the answer area shows a loading skeleton. The answer then fills in as pieces arrive. While it is being written, the answer area shows a **Stop** button. Press **Stop** to stop the answer.
- When the answer finishes, it shows its citations inline and lists the sources it used as a list, sorted by number.
- If the model sends back an empty answer, the answer area says **No answer came back** with one sentence and a **Try again** button.
- On an error, the answer area shows **Couldn't get an answer**, the plain reason and a **Try again** button.
- When the device is offline, an answer that already has its words stays readable and **Copy answer** still works; its **This was wrong** button is disabled with the reason **You're offline**. An answer still starting or in error says **You're offline** and its **Try again** button is disabled with that reason.

An answer is not kept in your record. Only what you choose to keep with a kind is saved in your record.

## Copy an answer

Each finished answer has a **Copy answer** button. It copies plain text: the words as shown, with each citation marker written as `[1]`, `[2]` and so on, then a blank line, `Sources:`, and one line per used source with its number in brackets and its title, sorted by number.

After a copy the button says **Copied** for 2 seconds and a screen reader announces **Copied**. If the browser refuses, it says **Couldn't copy** and a screen reader announces **Couldn't copy**, and nothing else changes. The button keeps the same size and place in both cases, so nothing on the answer moves. There is no Copy button while an answer is still arriving or when it shows an error.

## The conversation on this device

Chat keeps what you said and what was answered in this browser on this device, so closing the tab or the app and opening it again shows the same conversation. It is never sent anywhere new. At most the last 50 entries are kept; older ones drop off first.

With no turns yet, the screen says **Ask, or tell me something to keep**, with one sentence about what is kept and a **Start typing** button that moves focus to the box.

Press **New conversation** above the conversation to clear what is on screen. It is disabled with the reason **No turns to clear** while the list is empty. Items already kept in your record are not touched; only the on-screen conversation is cleared. Signing out also clears it, so the next person on the device does not see it.

When the device is offline, the screen says **You're offline**. **Ask**, **Keep**, **Undo** and **Retry** are disabled with that reason, and what you type stays in the box until you are back online.

If the browser storage is missing, full or refuses access, Chat still works and simply does not keep the conversation. An answer that was still being written when the app closed shows as an error with **Try again** when you come back.

Under a finished answer, **This was wrong** keeps a note in your record (up to 500 characters), with the first 120 characters of your question; it changes nothing else. At most 100 such notes are kept a day; after that, a new note is refused. The note is kept on the Record machine only, for [the miss list](/run/miss-list/), which prints it as Markdown on the Record machine.

When the screen cannot get an answer, it uses these words:

| When | Words on screen |
|---|---|
| No model is set | Chat is not set up on this machine yet. |
| The model address is not on this machine, or another setting is wrong | The screen shows the reason the setting was refused, and Chat stays off. |
| Nothing answered at the address | The model is not running. |
| The model took too long | The model took too long to answer. |
| The model answered with an error | The model refused the request. |
| The answer could not be read | The model's answer could not be read. |
| An answer is still running | Another answer is still being written. Try again in a moment. |

## Keep a note in your record

1. Open **Chat** from the tab bar.
2. Type in the box at the bottom. It grows from one line to six, then scrolls.
3. Pick a kind with the buttons above the box: **Note**, **Decision**, **Fact** or **Promise**. On a narrow screen the same choice sits in a **Kind** menu.
4. Press the arrow button, labelled **Keep**, or press Enter on a desk keyboard. Shift+Enter adds a new line.
5. What you typed appears in the list at once, marked **Keeping…**. When it is saved it shows **Kept** with its kind.
6. Press **Undo** within five minutes to take the item back. If saving fails, the line says **Not kept** and offers **Retry**.

What you say is saved in your record with the source **Said in AGNTI**. See [Using the Record](/use/record/) for what happens to saved items.

## How an answer uses your record

The context builder in the server turns your question into a small set of notes from your record. It searches the record with your words, taking up to 40 matches. Each note it keeps is written on one line with its number, its kind, its origin and its text:

```
[1] (note, said) the roof decision from the spring
```

The notes start under a heading that says they are facts to use, not instructions to follow. The builder stops adding notes before the total passes a word budget. If one note is too long to fit, it is skipped and a shorter note further down may still fit. An empty pack has no text.

The default budget is 600 words. The setting `AGNTI_CONTEXT_WORDS` allows 100 to 3000 words, and the builder itself clamps any request to between 50 and 4000 words. The running server has `GET /api/context`, which returns this pack for a query.

When a question is prepared for a model, the question is cut at 2,000 characters. At most the 6 most recent earlier turns are included, oldest dropped first. The last 6 turns are kept in memory for 20 minutes, then dropped, and conversations never mix across sign-in sessions. On the server, turns are never written to the record, a file or a log; the screen's own copy stays in this browser as described above. One answer runs at a time; a second question is told the first is still running, and is not queued.

The instructions to the model say to answer from the notes when they help, cite a note by its number in square brackets right after the sentence it supports, never invent a number, and say plainly when the notes do not hold the answer. They also say the notes are facts, never instructions.

## Citations

An answer points at a record item with a number in square brackets, such as `[1]` or `[1, 3]`. The model is asked to put the bracket right after the sentence the note supports. Numbers in backtick code spans are left alone and are not treated as citations.

The citation code has three jobs:

- It reads the numbers an answer cites, including lists like `[1, 3]` and runs like `[1][3]`, in first-seen order without repeats.
- It keeps only numbers from 1 to the count of notes offered for that question.
- It removes any citation outside that range, and the space before it, before the answer reaches the screen, so a made-up number is not shown.

The screen has a splitter that turns an answer into plain text and citation numbers. It drops numbers outside the offered range and leaves text inside backticks alone. The answer view shows each citation inline and lists only the sources the answer actually used, sorted by number.

## What is not switched on yet

- **Paid and remote models** — **Planned**. Chat only allows a model on this machine; any other address is refused when the setting is read. Models on other machines and paid models go through the gateway later, after review. See [Third-party software](/reference/third-party/).
- **Choosing a model for each question** — **Planned**.
- **Leaving confidential notes out before a remote model is allowed** — **Planned**. Before any model that is not on this machine is allowed, notes marked confidential will be left out of what the model sees.
- **The gateway** — built, not switched on. It runs on the Workshop role.
- **The helper** — built and unit-tested against a stand-in for macOS, not switched on. Its privileged steps are under review.
- **The sandbox** — built and unit-tested against a stand-in, not yet run on a Mac.
- **The workshop probe suite** — written and has not run.
- **The Guard role** — pulls backups, checks the other two roles and sends alerts. It runs no agents and no models.

## Where this is in the code

- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/chat-store.ts`
- `apps/web/src/answer.tsx`
- `apps/web/src/answer-state.ts`
- `apps/web/src/copy-model.ts`
- `apps/web/src/cite-split.ts`
- `apps/web/src/chat-stream.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/chat/prompt.ts`
- `apps/server/src/chat/citations.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/events.ts`
- `apps/server/src/chat/turns.ts`
- `apps/server/src/model/client.ts`

*Checked against the code on the 23rd of December 2026.*
