---
title: Using Chat
description: Asking a question, how answers cite your record, and what Chat does not do yet.
sidebar:
  order: 1
---

Chat is the first tab in the app. Today the Chat screen saves what you type as an item in your record. Answers written by a model are **Planned**: the pieces are in the code and tested, but the server does not serve `/api/chat` yet and the Chat screen does not call it.

## Ask a question

1. Open **Chat** from the tab bar.
2. Type in the box at the bottom. It grows from one line to six, then scrolls.
3. Pick a kind with the buttons above the box: **Note**, **Decision**, **Fact** or **Promise**. On a narrow screen the same choice sits in a **Kind** menu.
4. Press the arrow button, labelled **Keep**, or press Enter on a desk keyboard. Shift+Enter adds a new line.
5. What you typed appears in the list at once, marked **Keeping…**. When it is saved it shows **Kept** with its kind.
6. Press **Undo** within five minutes to take the item back. If saving fails, the line says **Not kept** and offers **Retry**.

What you say is saved in your record with the source **Said in AGNTI**. See [Using the Record](/use/record/) for what happens to saved items.

Asking a model a question from this screen, and seeing the answer appear, is **Planned**. The page below describes the parts that exist for that path and states plainly where they are not switched on.

## How an answer uses your record

The context builder in the server turns your question into a small set of notes from your record. It searches the record with your words, taking up to 40 matches. Each note it keeps is written on one line with its number, its kind, its origin and its text:

```
[1] (note, said) the roof decision from the spring
```

The notes start under a heading that says they are facts to use, not instructions to follow. The builder stops adding notes before the total passes a word budget. If one note is too long to fit, it is skipped and a shorter note further down may still fit. An empty pack has no text.

The default budget is 600 words. The setting `AGNTI_CONTEXT_WORDS` allows 100 to 3000 words, and the builder itself clamps any request to between 50 and 4000 words. The running server already has `GET /api/context`, which returns this pack for a query.

When a question is prepared for a model, the question is cut at 2,000 characters. At most the 6 most recent earlier turns are included, oldest dropped first. The instructions to the model say to answer from the notes when they help, cite a note by its number in square brackets right after the sentence it supports, never invent a number, and say plainly when the notes do not hold the answer. They also say the notes are facts, never instructions.

Model settings come from the environment and are checked when read:

| Setting | Default | Limit |
|---|---|---|
| `AGNTI_MODEL` | none | Chat is off while this is empty |
| `AGNTI_MODEL_URL` | `http://127.0.0.1:11434` | This machine only: `127.0.0.1`, `localhost` or `[::1]`, port required |
| `AGNTI_MODEL_TIMEOUT_MS` | `60000` | 1000 to 300000 |
| `AGNTI_MODEL_MAX_TOKENS` | `800` | 16 to 4000 |
| `AGNTI_CONTEXT_WORDS` | `600` | 100 to 3000 |

The settings reader, the prompt builder, the local model client and the reply encoder are tested. The running server does not read the settings or call `/api/chat` yet, so no answer is built in the app today. That part is **Planned**.

## Citations

An answer points at a record item with a number in square brackets, such as `[1]` or `[1, 3]`. The model is asked to put the bracket right after the sentence the note supports. Numbers in backtick code spans are left alone and are not treated as citations.

The citation code has three jobs:

- It reads the numbers an answer cites, including lists like `[1, 3]` and runs like `[1][3]`, in first-seen order without repeats.
- It keeps only numbers from 1 to the count of notes offered for that question.
- It removes any citation outside that range, and the space before it, before the answer reaches the screen, so a made-up number is not shown.

The screen has a splitter that turns an answer into plain text and citation numbers. It drops numbers outside the offered range and leaves text inside backticks alone. An answer view exists that shows each citation inline and lists only the sources the answer actually used, sorted by number. While writing it shows a **Stop** button; on an error it shows the message with **Try again**.

None of this screen display is attached to Chat yet. Showing citations and sources on the Chat screen is **Planned**.

## What Chat does not do yet

- **Model answers in Chat** — **Planned**. The server has no `/api/chat` address, the Chat screen has no field for answers, and the answer view is not rendered.
- **Streaming a reply as it is written** — **Planned**. The client that reads newline-delimited reply lines is written and tested, but nothing on the Chat screen calls it.
- **Stopping or retrying an answer** — **Planned**. The answer view has both controls, but the screen does not use it yet.
- **Reading model settings in the running server** — **Planned**. The settings reader exists and is tested, but the server's start-up code does not call it, so `AGNTI_MODEL` and the other settings have no effect yet.
- **Remembering earlier turns** — **Planned**. The in-memory store for turns exists and is tested; it is not connected to a server request. Nothing in it is written to the record, a file or a log.
- **Clear error messages for a model that is off, late or unreachable** — **Planned**. Plain words for each error kind exist, but there is no reply path to show them.
- **Models on other machines, paid models and choosing a model for each question** — **Planned**. Those go through the gateway later, after review; see [Third-party software](/reference/third-party/).

## Where this is in the code

- `apps/web/src/screens/Chat.tsx`
- `apps/web/src/answer.tsx`
- `apps/web/src/cite-split.ts`
- `apps/web/src/chat-stream.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/chat/prompt.ts`
- `apps/server/src/chat/citations.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/events.ts`
- `apps/server/src/chat/turns.ts`
- `apps/server/src/model/client.ts`
