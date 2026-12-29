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

An answer is not saved to the record. What you said yourself is still kept in the record, as before.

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

Chat sends `POST /api/chat` with a question and the name of this exchange.

```
{ "question": "what did we decide about the roof?", "conversationId": "3f2a" }
```

The question is 1 to 2000 characters, after spaces at either end are trimmed.
The exchange name (`conversationId`) is 1 to 64 letters, digits or dashes.

The answer comes back as newline-delimited JSON: one object per line, in this order.

| Line | Holds |
|---|---|
| `sources` | First. The notes found, each with the number the answer may cite |
| `delta` | Then, repeated. A piece of the answer, as it is written |
| `done` | Last on success. The numbers the answer used |
| `error` | Instead of `done`. A kind, and words for the screen |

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
- The last 6 turns are kept in memory for 20 minutes, then dropped. At most 20 exchanges are kept in memory at once. They are never written to the record, a file or a log.
- Conversations stay within the sign-in session that asked. Different sign-in sessions never share turns.
- One answer at a time. A second question is told the first is still running, and is not queued.

## Not yet

Models on other machines, paid models, and choosing a model for each question are not in this version.
Those go through the gateway later, after review.
Notes marked confidential are left out of what any AI sees.

<!-- checked against the code: 17th December -->
