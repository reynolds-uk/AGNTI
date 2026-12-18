# The gateway

Built and tested. Not switched on.

The gateway is AGNTI's own door to a model. Every model call a job makes
passes through it. It checks the job's key, the model, the size of the
request and the money, forwards the request, counts what it cost, and
refuses everything else. Any error refuses.

## One route

The jobs' door listens on loopback and has one route: `POST
/v1/chat/completions`. The helper's admin door is separate and is never
among a job's doors.

## Keys

There is one key per job. The key itself is shown once, when it is
minted. Only its hash is kept, so the gateway cannot read the key back.
Each key carries:

- the job it belongs to;
- a budget in whole pence;
- the models it may use;
- an expiry time;
- a limit on tokens per request.

The key view on the helper's admin door shows how many times the key overshot, and so was closed.

## Money

Before a request is forwarded, the gateway holds the worst case for the
whole request: every byte of the request counted as a token, plus the
request's `max_tokens`, at the model's price. If that hold would pass
the job's budget, the request is refused. Fields not on the list are
refused. `stream_options` is accepted only as `{"include_usage": true}` or
`false`, and the caller's value is never forwarded: with `stream` on
the gateway sends its own `{"include_usage": true}`, so it can always
read the stream's usage; without `stream` it sends none. After the reply, the hold is settled to the actual cost and
the rest is released. An overshoot closes the key. A reply with no
usage, a cut stream or a failing model is charged the whole hold.

## Required before it is switched on

These are required before it is switched on, and are not done:

- **Its own user.** The gateway must run as its own user. The provider
  key must live in a file that only that user can read. The helper's
  admin token is never given to a job.
- **Its outbound list.** The list must be enforced outside the gateway,
  by the firewall: only the named model hosts and the local model's port. The
  gateway does not enforce that list itself. Real hosts are kept in the
  private instance repository, not here.

## Logs

Each request writes one line: key id, model, tokens, cost, result.
Never a prompt or a key.

<!-- checked against the code: 17th December -->
