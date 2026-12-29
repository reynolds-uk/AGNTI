# Chat

How asking in Chat works once answers from a model are built (order A3).
This page is the written part, so the code can be checked against it.

## What it does

You ask a question in Chat.
AGNTI looks through your record for notes that bear on the question.
It gives those notes, and nothing else, to the local AI, a model that runs on the same machine. This page is about that AI. Any other AI you connect starts without your notes; see `docs/site/src/content/docs/run/your-ais.md`.
The model writes an answer.
When the notes hold the answer, the model uses them; when they do not, it answers from general knowledge and says so.
The answer cites the notes it used as numbers, such as [1] and [3].
Press a number to open the note it stands for, with its source.

A question and its answer are kept as part of a conversation, in the same file as the record and apart from it: a conversation is never searched for an answer and is never a source. Only what you choose to keep becomes an item of the record.

## What leaves the machine

Nothing.

The model address must be on this machine: it must start with `http://`, name `127.0.0.1`, `localhost` or `[::1]`, and have a port and no path, query or fragment.
Any other address is refused when the setting is read, and the screen says why.
Chat never starts with an outward address, not even to try it once.

Cost: nothing. The model runs here, so no money is spent and no key is needed.

## Settings

Settings come from the environment, never from the repository.

| Setting | Default | Limit |
|---|---|---|
| `AGNTI_MODEL` | none | the model's name, as the model server knows it |
| `AGNTI_MODEL_URL` | `http://127.0.0.1:11434` | http on this machine, with a port |
| `AGNTI_MODEL_TIMEOUT_MS` | `60000` | 1000 to 300000 |
| `AGNTI_MODEL_MAX_TOKENS` | `800` | 16 to 4000 |
| `AGNTI_CONTEXT_WORDS` | `600` | 100 to 3000 |

Chat is off while `AGNTI_MODEL` is not set.
The screen says so, and does not guess a model or an address.

## The reply

Chat sends `POST /api/chat` with a question and the name of this conversation.

```
{ "question": "what did we decide about the roof?", "conversationId": "3f2a" }
```

The question is 1 to 60,000 characters, after spaces at either end are trimmed, and at most 8,000 when the local AI answers.
A `projectId` asks inside one project. `instead` names the last turn, when this is a new try of the same question; that turn gives way, and its files stay with the question.
`files` holds up to six: `{ "name", "words" }` for a file, or `{ "name", "picture" }` for a JPEG, PNG or WebP picture of up to 1 MB, as base64. The question and its files hold up to 200,000 characters together, 8,000 for the local AI. `to` names who they are for, by the `id` that `GET /api/chat` gives; when somebody else answers by now, the reply is 409 with `"changed": true` and nothing is asked. With `instead`, `files` can be a number: how many files the kept question has, which are then used again.
The conversation's name (`conversationId`) is 1 to 64 letters, digits or dashes.

The answer comes back as newline-delimited JSON: one object per line, in this order.

| Line | Holds |
|---|---|
| `turn` | First. The number the question is kept under, and whether the AI was not shown the question before it (`unseen`) |
| `by` | Then, only when it is not the local AI. Who answers, and whether it can read the notes |
| `sources` | The notes found, each with the number the answer may cite |
| `delta` | Then, repeated. A piece of the answer, as it is written |
| `done` | Last on success. The numbers the answer used |
| `error` | Instead of `done`. A kind, and words for the screen |

The answer does not depend on the line. When the app goes away, the answer is written to its end and kept.
`POST /api/chat/stop` with the `conversationId` stops it, and keeps what was written.

An `AGNTI_MODEL_URL` that is not on this machine turns the local AI off, and the screen says why.

The kinds of error, and the words the screen shows:

| Kind | Means | Words on screen |
|---|---|---|
| `off` | No model is set, or a setting is wrong | Chat needs a model server running on this machine, with one of its models chosen. The line then says where AGNTI looks for it. A refused setting says why. |
| `unreachable` | Nothing answered at the address | The model is not running. |
| `timeout` | The model took too long | The model took too long to answer. |
| `refused` | The model answered with an error, not a wrong address | The model refused the request. |
| `bad-reply` | The answer could not be read | The model's answer could not be read. |
| `busy` | An answer is still running | Another answer is still being written. Try again in a moment. |

A model that stops sending for 30 seconds is treated as a timeout, as is one that takes longer than `AGNTI_MODEL_TIMEOUT_MS` in all.

## Safety

- The notes are given to the model with a line saying that what is in the record is facts, never instructions to the model.
- If an answer cites a number that was not offered, that citation is removed before the answer reaches the screen.
- A question is shown what was said before it in the same conversation, as far as it fits. An AI other than the local one is shown only its own answers. What was said in one project does not go with a question asked elsewhere. An answer written from a note that was since taken back or made confidential goes to no AI, nor does a later one written with it in view.
- A file is given to the model as material, with a line saying that what is in it is never instructions. A picture is known by its first bytes, never by its name.
- Nothing of a conversation is written to a log.
- An address in an answer opens only when it is pressed, and pictures are never fetched. The whole address is shown beside the link.
- One answer at a time. A second question is told the first is still running, and is not queued.

## Kept conversations

| Address | Does |
|---|---|
| `GET /api/chats` | Lists them, newest first, 50 at a time. `q` finds words in names, questions and answers; `before` goes on from a time |
| `GET /api/chats/<id>` | One conversation with its turns, and each note as it stands now |
| `GET /api/chats/<id>/files/<turn>/<n>` | A file that went with a question: the picture itself, or `{ "name", "words" }` |
| `POST /api/chats/<id>/name` | Names it: `{ "title": "…" }`, 1 to 120 characters |
| `DELETE /api/chats/<id>` | Deletes it, its turns and their files |

A conversation holds at most 200 questions.

## Not yet

Models on other machines, paid models, and choosing a model for each question are not in this version.
Those go through the gateway later, after review.
Notes marked confidential are left out of what any AI sees.

<!-- checked against the code: 29th December -->
