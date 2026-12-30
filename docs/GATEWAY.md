# The gateway

Built and tested. **Not switched on**, like all of [jobs on a second computer](ENGINES.md#jobs-on-a-second-computer). Nothing else in AGNTI uses it: Chat and standing jobs reach an AI from the server, where [the monthly limit](guide/limit.md) holds.

The gateway is a job's only way to a model. It checks the job's key, the model, the size of the request and the money, passes the request on, counts what it cost, and refuses the rest. When something goes wrong in it, it refuses.

## Its two doors

Both listen on `127.0.0.1` of the second computer. A job reaches one route, `POST /v1/chat/completions`. The other door makes, shows and closes keys. It needs a token that no job is given, and the port is not one that a job's sandbox opens.

## Keys

Each job has a key of its own. The key is shown once, when it is made, and only its hash is kept. It carries the job's number, a budget in whole pence, the models it may use, the time it ends, the most tokens for one answer, and whether it may use tools.

No job's key may use tools today. On such a key the gateway takes the offer of tools out of a request, refuses a conversation that already holds a call to a tool, and takes any call out of the answer.

## Money

1. Before a request goes on, the dearest it can be is held: every byte counted as a token, and all the tokens the answer may have, at the model's price. If that does not fit in the budget, the request is refused.
2. Afterwards the real cost is charged and the rest is let go.
3. When the model says nothing of what it used, fails, or breaks off, the whole hold is charged.
4. A cost above the hold is charged in full and closes the key.

## Before it can be switched on

The code does not do these, so whoever sets it up has to:

- **A user of its own.** The company's key belongs in a file that only this user can read. The gateway does not check who can.
- **A firewall round it** that lets it reach the model's address and nothing else.

[apps/gateway](../apps/gateway/README.md) has the files, the settings and the limits to know.
