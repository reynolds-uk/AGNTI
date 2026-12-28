---
title: Questions
description: Short answers to the questions people ask first.
sidebar:
  order: 4
---

## Can I install it?

No, not yet. AGNTI is in development and there is nothing to install yet. See [Get started](/start/install/) for the steps to run the Record role from the source.

## What does it cost?

The software is free and open source under the Apache License 2.0. Today you pay nothing: Chat uses a model on the same machine. Hosted models are **Planned** and not switched on yet. When they are, you will pay only for the hosted models you choose, through their own providers. The [third-party list](/reference/third-party/) lists the borrowed parts and their licences.

## Does it send my data anywhere?

Not by itself. AGNTI runs on machines you control. Chat calls only a model on the same machine, so nothing leaves that machine. If you set `AGNTI_PUSH_URL`, the server sends fixed push notices to that address; they carry no notes, job titles or spend. Hosted models are **Planned** and not switched on yet. When they are, a hosted model you choose will receive what you send it, and anything sent to it leaves your machine. For chat, the local model client logs nothing and keeps no copy of the messages. The [security policy](/reference/security/) sets out what is and is not a boundary.

## Which models can it use?

Chat uses one model on the same machine, named by `AGNTI_MODEL`. Chat answers are built and on when `AGNTI_MODEL` is set and the other chat settings are valid. The server reads the chat settings once at start and serves `GET` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. The Chat screen calls it and shows the answer.

`AGNTI_MODEL_URL` defaults to `http://127.0.0.1:11434`. When set, it must be `http://` on `127.0.0.1`, `localhost` or `[::1]` with a port and no path, query, fragment, user or password. Paid and remote models are **Planned** and not switched on yet.

When hosted models are switched on, every job call will go through the gateway. Its price table lists each allowed model in whole pence per million tokens, input and output, and a model with no price is refused. The gateway is built and its code passed review on the 16th. It is not switched on yet: it still needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway. See [Models](/run/models/) for details.

## Can an agent spend more than I allow?

The gateway's budget per job is meant to stop that. It checks the job's key, the allowed model, the request size and the money. Before forwarding a request, it holds the worst-case cost; after the reply, it settles the real cost. A charge above the hold closes the key. Each job's manifest and spending key carry its budget. A spending key cannot cap subscription plans; showing their use beside the money is **Planned** and not switched on yet. The gateway is built but not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway. See [Gateway and spending caps](/run/gateway/) for what is still required.

## Is it safe to point it at my real files?

Not yet. Some boundaries are built and unit-tested against a stand-in, but none is switched on yet. A job is meant to run under a separate user and a sandbox that limits its files and network. Until these boundaries are switched on, do not point AGNTI at real files. See [Security](/run/security/) for what exists today.

## Who makes it, and is there support?

AGNTI is run by one person. It comes with no support. You will get a reply to a reported problem, but there is no fixed response time. The [security policy](/reference/security/) states this plainly.

## How do I report a security problem?

Report it privately. Do not open a public issue for a security problem. Use the repository's Security tab and choose **Report a vulnerability**, saying what you found, how to reproduce it and what it could let someone do. See [Security](/reference/security/) for the full steps.

## Can I help?

Yes. Read [Developing](/reference/developing/) for what you need, the commands to run and the repository checks. Every borrowed program is pinned and listed in the [third-party list](/reference/third-party/). Changes are reviewed by a person before they are pushed.

## Where this is in the code

- `docs/SECURITY.md`
- `docs/DEVELOPING.md`
- `docs/THIRD-PARTY.md`
- `LICENSE`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/src/prices.ts`
- `apps/gateway/README.md`
- `apps/server/src/model/client.ts`
- `apps/server/src/chat/settings.ts`
- `apps/server/src/chat/route.ts`
- `apps/server/src/notify/push.ts`
- `packages/shared/src/manifest.ts`
- `packages/isolation/src/settings.ts`

*Checked against the code on the 19th of December 2026.*
