# apps/gateway

AGNTI's own gateway (order P4). The Workshop role's only door to a model. **No packages:** Node's `http` and `fetch`.

**What it does:** checks a job's key, the model, the request's size and the money; forwards to the model; counts what it cost; refuses everything else. **Any error refuses.**

| Part | File |
|---|---|
| The two doors: the jobs' chat route, and the helper's admin door | `src/gateway.ts` |
| One key per job, stored only as a hash; reserve and settle | `src/keys.ts` |
| The pinned price table, pence per million tokens | `src/prices.ts` |
| The upstream adapter (any chat server of the common shape). The only file that names one | `src/adapters/chat-compatible.ts` |
| Start-up from the environment | `src/main.ts` |

**Money:** before a request is forwarded, the worst case is held: every byte of the request as sent counted as a token, plus the request's `max_tokens`, at the model's price. If that would pass the job's budget, it is refused. After the reply, the real cost is charged and the rest released. **A charge above the hold closes the key** and writes an `overshoot` line to stderr. **No usage on a reply, a cut stream, or a failing model: the whole hold is charged.** So requests in flight together can never pass the cap.

**Doors:** both on loopback. The jobs' door (`4320`) has one route, `POST /v1/chat/completions`. The admin door (`4321`) needs the helper's token, has `POST /keys`, `GET /keys/:id` and `DELETE /keys/:id`, and is never among a job's doors.

**Logs:** key id, model, tokens, cost, result. Never the prompt, never a key.

## Limits to know

- **Request bodies are capped at 1,000,000 bytes.** A larger body is refused with 413.
- **Keys and spend live in memory.** A restart forgets every key. **Planned:** the Record side will treat a key it cannot read back as fully spent, so a job whose key vanished does not keep spending.
- **Expiry and closing are checked when a request starts.** A stream already running carries on until the helper stops the job.
- **A model priced at 0 has only the per-request limit.** Its cost does not count against the key's budget; `max_tokens` per request is the only cap.

**Not in code, and required before it is switched on** (rule R5): its own user; the provider key in a file only that user can read; outbound traffic limited, outside the gateway, to the model's host.

Its code was read and passed by review on 16th December.

<!-- checked against the code: 17th December -->
