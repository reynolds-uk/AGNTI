---
title: Gateway and spending caps
description: How every metered model call goes through one gate with a budget the agent cannot pass.
sidebar:
  order: 1
---

**State today: built and tested, off unless a person sets it up.** The gateway's code and tests are in `apps/gateway`. Nothing starts it by default. A person starts it with `node apps/gateway/src/main.ts` after setting `AGNTI_GW_PRICES`, `AGNTI_GW_UPSTREAM` and `AGNTI_GW_ADMIN_TOKEN` (plus any optional settings below). Before it is switched on, the steps under [Not yet](#not-yet) must also be in place. **No paid model goes through it today.**

## Why one gate

The gateway is AGNTI's own small program and the one door a job has to a model. It uses no packages: only what the runtime provides.

- **The agent never holds a provider key.** It holds a job key, which only the gateway accepts.
- **Any error refuses.** A request the gateway cannot check is not forwarded.
- **One route for jobs.** The jobs' door listens on the machine itself (loopback) and has one route: `POST /v1/chat/completions`.
- **A separate admin door.** `agnti-priv`, the helper's one root program, uses it to make and close each job's key, under caps set in root's own config. The admin door has three routes: `POST /keys` (make a key, 201), `GET /keys/:id` (read its state) and `DELETE /keys/:id` (close it). It needs the admin token, which only root and the gateway's own user can read; the helper never holds it. It is never one of a job's doors.

## Settings

The gateway reads these settings from the environment when it starts. Both the admin token and the model provider key are **paths to files**, never values written into a page or the environment: the gateway reads the file and keeps the value in memory. The admin token file is required; the provider key file is optional and is left out for a local model.

| Variable | What it is | Default |
|---|---|---|
| `AGNTI_GW_PRICES` | Path to the pinned price table (JSON) | Required |
| `AGNTI_GW_UPSTREAM` | Base address of the model server | Required |
| `AGNTI_GW_UPSTREAM_KEY` | Path to a file holding the model provider key | Optional; none for a local model |
| `AGNTI_GW_ADMIN_TOKEN` | Path to a file holding the admin token (`agnti-priv` keeps its own root-only copy to mint keys) | Required |
| `AGNTI_GW_THINKING` | `off` asks every model to answer without thinking first. A model on your own machine can use its whole reply on thinking and answer nothing | Optional; left out, nothing is asked |
| `AGNTI_GW_PORT` | Port for the jobs' door | `4320` |
| `AGNTI_GW_ADMIN_PORT` | Port for the helper's admin door | `4321` |

Both doors listen on loopback only. The price table is JSON mapping each model name to `inPerMillion` and `outPerMillion`: whole, non-negative pence per million tokens.

## Keys and budgets

There is **one key per job**. The key is shown once, when it is made. The gateway keeps only its hash, so it cannot read the key back.

Each key carries:

| Field | What it means |
|---|---|
| Job | The job the key belongs to |
| Budget | Whole pence the job may spend |
| Models | The models this key may use |
| Expiry | When the key stops working |
| Tokens per request | The largest `max_tokens` (or `max_completion_tokens`) a request may ask for |
| Tools | Whether the job may use tools. **A key that does not say `tools: true` may not** |

### Reserve first, settle after

Before a request is forwarded, the gateway **reserves the worst case**:

1. Every byte of the request as the gateway forwards it is counted as a token.
2. The request's `max_tokens` (or `max_completion_tokens`) is added.
3. Both are priced at the model's price.

If that reserve would take the job past its budget, the request is refused. Requests running at the same time each hold their own reserve, so together they cannot pass the cap.

After the reply, the reserve is **settled** to the real cost and the rest is released. If a reply carries no usage, the stream is cut, or the model fails, the **whole reserve is charged**. If a cost ever goes over the reserve, the key is closed; that charge is taken in full, so the job's spend can pass its budget.

When the job ends, the helper reads the key back as it closes it. If it cannot, the job fails with `what the job spent could not be read back`, and its whole budget is counted as spent.

## Tools

**A key may use tools only if it was made with `tools: true`.** A key made without that field may not. `agnti-priv` never sends it, so no job's key allows tools today, and there is no setting that changes this.

On a key without tools, the gateway:

1. **Removes the offer.** `tools` and `tool_choice` are taken out of the request, whatever shape they have, before it is priced and forwarded. The request still goes through, because an engine may offer a tool on every request and have no way to stop.
2. **Refuses a conversation that already used a tool.** A message with the role `tool` or `function`, or one that holds a tool call, gets a 400.
3. **Removes tool calls from the reply.** If the model asks for a tool anyway, the engine gets the reply without the call, whole or streamed, and a finish reason of `stop`. The cost is charged as usual.

What was removed is counted on the key (`toolsDropped` and `toolCallsDropped` on the admin door) and in the log.

**What this does not do:** it does not stop an engine from running its own tools without asking the model, and it does not read a tool call that the model writes as ordinary text. The sandbox is what limits those.

## What is refused

The jobs' door accepts only these fields: `model`, `messages`, `max_tokens`, `max_completion_tokens`, `stream`, `stream_options`, `temperature`, `top_p`, `stop`, `tools`, `tool_choice` and `seed`. `stream_options` is accepted only as `{"include_usage": true}` or `{"include_usage": false}`; the caller's value is never forwarded. With `stream: true` the gateway sends its own `{"include_usage": true}`; without `stream` it sends none.

| Status | Why |
|---|---|
| 400 | Not JSON, or not a JSON object. A field not on the allowed list. `stream_options` in another shape. `max_tokens` (or `max_completion_tokens`) missing, not a whole number of at least 1, or above the key's limit. `messages` missing or not a list. A message whose content is not text or a list of text parts (a null content is allowed only with `tool_calls`). On a key without tools, a message that holds a tool call or a tool's answer. On the admin door: malformed JSON or an invalid key spec |
| 401 | The key is missing, unknown, expired or closed. On the admin door: the admin token is missing or wrong |
| 402 | Over budget: the reserve would pass the job's budget |
| 403 | The model is not allowed for this key, or has no price |
| 404 | On the jobs' door, any route or method other than `POST /v1/chat/completions`. On the admin door: no such key or route |
| 405 | A method other than `GET` or `DELETE` on an existing `/keys/:id` |
| 413 | The request is too large: over 1,000,000 bytes on the jobs' door, or over 16,384 bytes on the admin door |
| 500 | On the jobs' door: the gateway failed (an error other than a refusal). It fails closed: a request it could not check is not forwarded |
| 502 | The model provider answered with an error (a non-2xx reply) |

## Prices

Prices are pinned in a table, in **whole pence per million tokens**, input and output, per model.

- A model with no price is refused.
- Cost is rounded up: a fraction of a penny counts as a penny.
- **A model priced at 0** adds nothing to spend. The key's tokens-per-request limit and other checks still apply.

## Logs

Each `POST /v1/chat/completions` request with a valid key writes one line to standard output: key id, model, token counts when known, cost and result. Requests refused before a key is checked, and requests refused as over budget, write no line. **Never a prompt, never a key.**

On a key without tools, the line also says what was removed:

| Field | What it means |
|---|---|
| `dropped` | The request fields that were removed |
| `toolsDropped` | How many tools they offered |
| `toolNames` | The first 20 names, 64 characters each at most. Anything but plain letters, digits and `_ . : / -` becomes `?` |
| `toolCallsDropped` | How many tool calls were removed from the reply |

Tool descriptions, arguments and results are never written. The names come from the engine, so read them as the engine's own words.

## Limits to know

- **Keys and spend live in memory.** A restart forgets every key.
- **Expiry and closing are checked when a request starts.** A stream already running carries on until the helper stops the job.
- **Which hosts the gateway may reach is enforced outside it,** by the machine's firewall, not by the gateway itself.

For how the parts fit together, see [Architecture](/build/architecture/). For the wider safety rules, see [Security](/reference/security/).

## Where this is in the code

- `apps/gateway/README.md`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/keys.ts`
- `apps/gateway/src/tools.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/test/gateway.test.ts`
- `apps/gateway/test/gateway-no-tools.test.ts`
- `docs/GATEWAY.md`

## Not yet

- The gateway is **not switched on yet**, and paid models are **Planned** and not switched on yet. Before it is switched on, these must be in place: it runs as its own user; the provider key is in a file only that user can read; outbound traffic is limited, outside the gateway, to the model's host. Its code was read and passed by review on 16th December; the rule for [tools](#tools) was written after that and has not been. What remains are the switch-on proofs on the Workshop machine.

*Checked against the code on the 28th of December 2026.*
