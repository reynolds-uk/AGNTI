---
title: Questions
description: Short answers to the questions people ask first.
sidebar:
  order: 4
---

## Can I install it?

No, not yet. AGNTI is in development and there is nothing to install today. See [Install](/start/install/) for what is still needed before you can run it.

## What does it cost?

The software is free and open source under the Apache License 2.0. You pay only for hosted models that you choose to use, through their own providers. Local models and the rest of AGNTI cost nothing beyond the machine you run it on. The [licence](/reference/third-party/) and the third-party list describe the borrowed parts.

## Does it send my data anywhere?

Not by itself. AGNTI runs on machines you control and does not call an outside service unless you choose a hosted model. A hosted model you choose receives what you send it, and anything sent to it leaves your machine. For chat, the local model client logs nothing and keeps no copy of the messages. The [security policy](/reference/security/) sets out what is and is not a boundary.

## Which models can it use?

A model is a name on an allowed route with a price in pence per million tokens, and a model with no price is refused. The model table names no provider in one place: provider names appear only in the gateway's adapter, and the [third-party list](/reference/third-party/) lists them.

Chat answers are built and on when the setting `AGNTI_MODEL` is set. The server reads the chat settings once at start and serves `GET` and `POST /api/chat` behind sign-in and the same-origin check. The Chat screen calls it and shows the answer. The model must be on the same machine: `AGNTI_MODEL_URL` defaults to `http://127.0.0.1:11434`, and when set must be `http://` on `127.0.0.1`, `localhost` or `[::1]` with a port and no path.

Hosted models go through the gateway, which runs as its own user, outside the sandbox. It is built but not switched on. Paid and remote models are **Planned**. See [Models](/run/models/) for details.

## Can an agent spend more than I allow?

The gateway's budget per job is meant to stop that. It checks the job's key, the allowed model, the request size and the money, holds the worst-case cost before forwarding and settles the real cost afterwards. Each job's manifest and spending key carry its budget. A spending key cannot cap subscription plans; showing their use beside the money is **Planned**. The gateway runs as its own user, outside the sandbox and is built but not switched on yet. See [Gateway and spending caps](/run/gateway/) for what is still required.

## Is it safe to point it at my real files?

Not yet. The boundaries are design and are not built or tested yet. A job is meant to run under a separate user and a sandbox that limits its files and network. Until each boundary is built and tested, do not point AGNTI at real files. See [Security](/run/security/) for what exists today.

## Who makes it, and is there support?

AGNTI is made and run by one person. It comes with no support and no fixed response time. You will get a reply to a reported problem, but there is no guaranteed response time. The [security policy](/reference/security/) states this plainly.

## How do I report a security problem?

Report it privately. Do not open a public issue for a security problem. Use the repository's Security tab and choose to report a vulnerability, saying what you found, how to reproduce it and what it could let someone do. See [Security](/reference/security/) for the full steps.

## Can I help?

Yes. Read [Developing](/reference/developing/) for what you need, the commands to run and the repository checks. Every borrowed program is pinned and listed in the [third-party list](/reference/third-party/). Changes are reviewed by a person before they are pushed.

## Where this is in the code

- `docs/SECURITY.md`
- `docs/DEVELOPING.md`
- `docs/THIRD-PARTY.md`
- `LICENSE`
- `apps/gateway/src/gateway.ts`
- `apps/gateway/src/main.ts`
- `apps/gateway/README.md`
- `apps/server/src/model/client.ts`
- `apps/server/src/chat/settings.ts`
- `packages/shared/src/manifest.ts`
- `packages/isolation/src/settings.ts`

<!-- checked against the code: 17th December -->
