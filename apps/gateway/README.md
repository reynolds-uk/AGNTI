# apps/gateway

The only way a job on a second computer reaches a model. [The gateway](../../docs/GATEWAY.md) says what it is for, how it holds the money, and that it is not switched on. No packages: Node's own `http` and `https`.

| Part | File |
|---|---|
| The two doors: the jobs' chat route, and the one for keys | `src/gateway.ts` |
| One key for each job, kept only as a hash. Holds and settles the money | `src/keys.ts` |
| What a key without tools may not send or receive | `src/tools.ts` |
| The price table, in pence for a million tokens | `src/prices.ts` |
| The way to the model server. The only file that names a company | `src/adapters/chat-compatible.ts` |
| Starts it | `src/main.ts` |

## Start it

```
node apps/gateway/src/main.ts
```

| Setting | What it is |
|---|---|
| `AGNTI_GW_PRICES` | Required. The file with the price table: `{ "<model>": { "inPerMillion": 0, "outPerMillion": 0 } }`, in whole pence |
| `AGNTI_GW_UPSTREAM` | Required. The model server's address |
| `AGNTI_GW_ADMIN_TOKEN` | Required. The file with the token for the keys' door |
| `AGNTI_GW_UPSTREAM_KEY` | The file with the company's key, when it needs one |
| `AGNTI_GW_THINKING` | `off` asks every model to answer without thinking first |
| `AGNTI_GW_PORT`, `AGNTI_GW_ADMIN_PORT` | 4320 and 4321 |

The keys' door has `POST /keys`, `GET /keys/<id>` and `DELETE /keys/<id>`.

## Limits to know

- **A request can hold 1,000,000 bytes.** A larger one is refused with 413. Only text messages are taken, and only the fields on the list in `src/gateway.ts`.
- **Keys and what they spent are in memory.** A restart forgets them all.
- **The end of a key is looked at when a request starts.** An answer that is being written goes on until the helper stops the job.
- **A model with the price 0** is held back only by the most tokens for one answer.

## The log

One line for each request that a good key made: the key's id, the model, the tokens, the cost and how it went. On a key without tools it also says what was taken out: the fields, how many tools and calls, and up to 20 names, cleaned and cut short. It never holds a prompt or a key, or what a tool was described as. A request with no good key, and one refused because it would pass the budget, leave no line.
