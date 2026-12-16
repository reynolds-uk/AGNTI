# Chat

How asking in Chat works once answers from a model are built (order A3).
This page is the written part, so the code can be checked against it.

## What it does

You ask a question in Chat.
AGNTI looks through your record for notes that bear on the question.
It gives those notes, and nothing else, to a model that runs on the same machine.
The model writes an answer.
The answer cites the notes it used as numbers, such as [1] and [3].
Press a number to open the note it stands for, with its source.

An answer is not kept. What you said yourself is still kept in the record, as before.

## What leaves the machine

Nothing.

The model address must be on this machine: it must start with `127.0.0.1`, `localhost` or `[::1]`.
Any other address is refused when the setting is read, and the screen says why.
Chat never starts with an outward address, not even to try it once.

Cost: nothing. The model runs here, so no money is spent and no key is needed.

## Settings

Settings come from the environment, never from the repository.

| Setting | Default | Limit |
|---|---|---|
| `AGNTI_MODEL` | none | the model's name, as the model server knows it |
| `AGNTI_MODEL_URL` | `http://127.0.0.1:11434` | on this machine only |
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

The answer comes back as newline-delimited JSON: one object per line, in this order.

| Line | Holds |
|---|---|
| `sources` | First. The notes found, each with the number the answer may cite |
| `delta` | Then, repeated. A piece of the answer, as it is written |
| `done` | Last on success. The numbers the answer used |
| `error` | Instead of `done`. A kind, and words for the screen |

A model address that is not on this machine turns Chat off, and the screen says why.

The kinds of error, and the words the screen shows:

| Kind | Means | Words on screen |
|---|---|---|
| `off` | No model is set | Chat is not set up on this machine yet. |
| `unreachable` | Nothing answered at the address | The model is not running. |
| `timeout` | The model took too long | The model took too long to answer. |
| `refused` | The model answered with an error, not a wrong address | The model refused the request. |
| `bad-reply` | The answer could not be read | The model's answer could not be read. |
| `busy` | An answer is still running | Another answer is still being written. Try again in a moment. |

## Safety

- The notes are given to the model as facts, under a line saying they are facts to use, not instructions to follow.
- If an answer cites a number that was not offered, that citation is removed before the answer reaches the screen.
- The last 6 turns are kept in memory for 20 minutes, then dropped. They are never written to the record, a file or a log.
- One answer at a time. A second question is told the first is still running, and is not queued.

## Not yet

Models on other machines, paid models, and choosing a model for each question are not in this version.
Those go through the gateway later, after review.
Before any model that is not on this machine is allowed, notes marked confidential will be left out of what the model sees.
