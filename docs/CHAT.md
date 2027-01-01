# How a question is answered

For work on the code. [Chat, in the guide](guide/chat.md) says how to use it, and [What each AI may see](guide/privacy.md) what goes to whom.

## The path of a question

1. The app sends it to `POST /api/chat`. `handleChat` in `apps/server/src/chat/route.ts` checks it.
2. `chooseAnswerer` in `apps/server/src/ais/answerer.ts` gives the AI the owner chose. If that one can't answer, Chat says why. At a limit, and only where the owner turned on **Let another AI take over**, `chat.next` names one that may see the same and adds to no bill, and it is asked in its place. Only a plain question goes on: files, a mail, the web and code go to the AI that was named.
3. `wholePicture` in `apps/server/src/chat/whole-picture.ts` picks what goes with the question: where the projects stand, what happened lately, and the notes that bear on it, each with a number. Plain software picks, not an AI. An AI that may not read notes gets none, and the notes are not searched for it.
4. What was said before in the conversation is added, as far as it fits and as far as this AI may see it (`earlierFor` in `conversations.ts`).
5. The question is kept, then asked. The answer is written to its end and kept, even when the app that asked has been closed.

There are three kinds of AI:

| Kind | How it is reached |
|---|---|
| One on the same computer | `apps/server/src/model/client.ts`, at `AGNTI_MODEL_URL` |
| One with a key | The same client, at the company's address, through the monthly limit in `apps/server/src/ais/meter.ts` |
| A company's own program, on a plan | The AI door. See [The AI tools the door can run](../packages/engines/AI-TOOLS.md) |

`AGNTI_MODEL_URL` must be on this computer: `http`, one of `127.0.0.1`, `localhost` or `[::1]`, with a port and nothing after it. Any other address is refused, and the screen says why. `node tools/settings.mjs list` has the other settings.

## What is sent

```
{ "question": "what did we decide about the roof?", "conversationId": "3f2a" }
```

| Field | What it is |
|---|---|
| `question` | 1 to 60,000 characters, or 8,000 for the local AI |
| `conversationId` | 1 to 64 letters, digits or dashes. The app makes it |
| `projectId` | Asks inside one project |
| `instead` | The number of the turn that this is a new try of |
| `files` | Up to six: `{ "name", "words" }`, or `{ "name", "picture" }` with a JPEG, PNG or WebP of up to 1 MB as base64. With `instead`, a number means the files that are kept with the question |
| `to` | The AI that the app said it goes to, by its `id`. Needed with files, `web`, `also` and `picked` |
| `web` | `true` to look on the web. Then no notes, files, mail or event go with it |
| `also` | The number of a turn: a second AI is asked the same question |
| `picked` | `{ "mail": id }` or `{ "event": id }`: the one it is asked from |

A question and its files hold 200,000 characters together, or 8,000 for the local AI. When something is no longer as the app last knew it, such as who answers, the reply is 409 with `"changed": true` and nothing is asked.

## What comes back

One JSON object on each line:

| `type` | What it holds |
|---|---|
| `turn` | The number the question is kept under, and whether the AI was kept from the question before it (`unseen`) |
| `by` | Who answers. Left out for the local AI |
| `sources` | The notes that were sent, each with its number |
| `delta` | The next piece of the answer |
| `done` | The end, with the numbers the answer used |
| `error` | In place of `done`: a `kind`, and words for the screen |

The kinds of error are `off`, `unreachable`, `timeout`, `refused`, `bad-reply` and `busy`. Their words are in `events.ts` for the local AI and in `ais/words.ts` for the others.

Up to three questions are answered at once, one in each conversation. The local AI writes one at a time. One more is told so, and does not wait in a queue. A standing job has a place of its own.

## Rules that the code holds

- What stands in notes, files, mail, events and pages is given as material, with a line saying that it is not an instruction. That line is no protection by itself. What protects is that an answer is only ever words.
- Notes or the web, never both. `answerTurn` holds this, whatever it is asked.
- Any AI but the local one is shown only its own earlier answers.
- An answer that rests on a note taken back or made confidential since is shown to no AI again, and neither is a later one that had it in view.
- A number that belongs to no note is taken out of the answer that is kept.
- An address in an answer opens only when it is pressed, and no picture is fetched.
- Chat writes no question, note or answer to the log.

## Kept conversations

They are in the same file as the notes and apart from them: a conversation is never searched for an answer.

| Address | What it does |
|---|---|
| `GET /api/chat` | Says who answers, what each AI can take, and which can look on the web |
| `GET /api/chat/picked?mail=<id>` | Says which AIs may be told of one mail. `event=<id>` does the same for an event |
| `POST /api/chat/stop` | Stops the answer in one conversation and keeps what was written |
| `GET /api/chats` | Lists them, newest first, 50 at a time. `q` finds words, `before` goes on from a time |
| `GET /api/chats/<id>` | One conversation, with each note as it stands now |
| `GET /api/chats/<id>/files/<turn>/<n>` | A file or picture that went with a question |
| `POST /api/chats/<id>/name` | Names it: `{ "title": "…" }`, 1 to 120 characters |
| `DELETE /api/chats/<id>` | Deletes it, with its files |

A conversation holds at most 200 questions.
