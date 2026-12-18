---
title: Gateway and spending caps
description: How every metered model call goes through one gate with a budget the agent cannot pass.
sidebar:
  order: 1
---

**State today: built and tested, not switched on.** The gateway's code and its tests are in the repository. It does not run on any machine yet. The steps needed first are listed under [State today](#state-today).

## Why one gate

Every metered model call a job makes goes through the gateway. It is AGNTI's own small program, with no packages: it uses only what the runtime provides.

- **The agent never holds a provider key.** It holds a job key, which only the gateway accepts.
- **Any error refuses.** If the gateway cannot check something, the request does not go out.
- **One route for jobs.** The jobs' door listens on the machine itself (loopback) and has one route: `POST /v1/chat/completions`.
- **A separate admin door.** `agnti-priv`, the helper's one root program, uses it to make and close each job's key, under caps set in root's own config. It needs the admin token, which only root and the gateway's own user can read; the helper never holds it. It is never one of a job's doors.

## Settings

The gateway reads its settings from the environment. Both the admin token and the model provider key are **paths to files**, never values written into a page or the environment: the gateway reads the file and keeps the value in memory. The admin token file is required; the provider key file is optional and is left out for a local model.

| Variable | What it is | Default |
|---|---|---|
| `AGNTI_GW_PRICES` | Path to the pinned price table (JSON) | Required |
| `AGNTI_GW_UPSTREAM` | Base address of the model server | Required |
| `AGNTI_GW_UPSTREAM_KEY` | Path to a file holding the model provider key | Optional; none for a local model |
| `AGNTI_GW_ADMIN_TOKEN` | Path to a file holding the admin token (`agnti-priv` keeps its own root-only copy to mint keys) | Required |
| `AGNTI_GW_PORT` | Port for the jobs' door | `4320` |
| `AGNTI_GW_ADMIN_PORT` | Port for the helper's admin door | `4321` |

Both doors listen on loopback only. The price table maps each model name to whole pence per million input tokens and per million output tokens.

## Keys and budgets

There is **one key per job**. The key is shown once, when it is made. The gateway keeps only its hash, so it cannot read the key back.

Each key carries:

| Field | What it means |
|---|---|
| Job | The job the key belongs to |
| Budget | Whole pence the job may spend |
| Models | The models this key may use |
| Expiry | When the key stops working |
| Tokens per request | The largest `max_tokens` a request may ask for |

### Reserve first, settle after

Before a request is forwarded, the gateway **reserves the worst case**:

1. Every byte of the request as sent is counted as a token.
2. The request's `max_tokens` is added.
3. Both are priced at the model's price.

If that reserve would take the job past its budget, the request is refused. Requests running at the same time each hold their own reserve, so together they cannot pass the cap.

After the reply, the reserve is **settled** to the real cost and the rest is released. If a reply carries no usage, the stream is cut, or the model fails, the **whole reserve is charged**. If a cost ever goes over the reserve, the key is closed.

## What is refused

| Status | Why |
|---|---|
| 400 | Not JSON, or not a JSON object. A field that is not on the allowed list. `max_tokens` missing, or above the key's limit. No `messages`. Anything but text messages |
| 401 | The key is missing, unknown, expired or closed. On the admin door: no admin token |
| 402 | Over budget: the reserve would pass the job's budget |
| 403 | The model is not allowed for this key, or has no price |
| 404 | Any route but the chat route. On the admin door: no such key |
| 405 | A method the admin door does not allow |
| 413 | The request is too large |
| 500 | The gateway failed. It fails closed: nothing is forwarded |
| 502 | The model provider returned an error |

## Prices

Prices are pinned in a table, in **whole pence per million tokens**, input and output, per model.

- A model with no price is refused.
- Cost is rounded up: a fraction of a penny counts as a penny.
- **A model priced at 0** costs nothing against the budget. Its only limit is the key's tokens per request.

## Logs

Each request writes one line: key id, model, tokens, cost and result. **Never a prompt, never a key.**

## Limits to know

- **Keys and spend live in memory.** A restart forgets every key. **Planned:** the Record side will treat a key it cannot read back as fully spent.
- **Expiry and closing are checked when a request starts.** A stream already running carries on until the helper stops the job.
- **Which hosts the gateway may reach is enforced outside it,** by the machine's firewall, not by the gateway itself.

## State today

The gateway is **not switched on**. Before it is, these must be in place (**Planned**):

- it runs as its own user;
- the provider key is in a file only that user can read;
- outbound traffic is limited, outside the gateway, to the model's host.

Its code was read and passed by review on 16th December. What remains are the switch-on proofs on the Workshop machine.

For how the parts fit together, see [Architecture](/build/architecture/). For the wider safety rules, see [Security](/reference/security/).

## Where this is in the code

- `apps/gateway/README.md`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/keys.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/test/gateway.test.ts`
- `docs/GATEWAY.md`

<!-- checked against the code: 17th December -->
