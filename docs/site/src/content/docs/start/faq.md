---
title: Questions
description: Short answers to the questions people ask first.
sidebar:
  order: 4
---

## Can I install it?

Yes, on one machine, from the source. There is no packaged release yet. One command sets it up: see [Get started](/start/install/), and [What works today](/start/what-works-today/) says which parts are switched on.

## What does it cost?

The software is free and open source under the Apache License 2.0. A model on this machine costs nothing to run here. If you set up a local bridge to a hosted provider, that provider may charge you; AGNTI itself bills nothing. The [third-party list](/reference/third-party/) lists the borrowed parts and their licences.

## Does it send my data anywhere?

Not by itself. AGNTI runs on machines you control and sends no telemetry of its own. Unless you connect another AI yourself (see [Your AIs](/run/your-ais/)), Chat sends requests only to the address in `AGNTI_MODEL_URL`, which must be on this machine (`127.0.0.1`, `localhost` or `[::1]`). A model that runs there keeps the data on this machine. If that address is a local bridge to a hosted provider, the bridge forwards each request and what Chat sends leaves the machine.

If you set `AGNTI_PUSH_URL` to an `https://` address with one topic path, the server sends fixed phone notices to that address. They carry a fixed title and line, with a link to an approval or job in Work, to the Factory, or none for the morning brief; they carry no notes, job titles or spend. See [Rules and workers](/use/settings/).

For Chat, the local model client logs nothing and keeps no copy of the messages. Your conversations are kept on the Record machine until you delete them, and the one on the screen is also kept in this browser. They are not items of your record. [Using Chat](/use/chat/) says how to delete one.

## Can another AI app read my record?

Not unless you switch it on. With `AGNTI_MCP=on` and a good key file at `AGNTI_MCP_KEY_PATH`, AGNTI offers the record, read-only, through the Model Context Protocol at `POST /mcp`; the app can only read, and confidential items, items taken back and older versions of corrected items are never offered. See [Let another AI app read your record](/run/other-ai-apps/).

## Which models can it use?

Chat uses one model at an address on the same machine, named by `AGNTI_MODEL`. Chat answers are built and on when `AGNTI_MODEL` is set and the other chat settings are valid. The server reads the chat settings at start and again when an editable chat setting is changed in the app. It serves `GET` and `POST /api/chat` behind sign-in; a `POST` also needs the same-origin check. The Chat screen calls it and shows the answer.

`AGNTI_MODEL_URL` defaults to `http://127.0.0.1:11434`. When set, it must be `http://` on `127.0.0.1`, `localhost` or `[::1]` with a port, and no path (a single trailing slash is allowed), query, fragment, user or password. `AGNTI_MODEL_KEY_PATH` and `AGNTI_MODEL_HEADERS` can give a local model server or local bridge a key and extra headers. Chat reaches only an address on this machine. See [Not yet](#not-yet).

## Can an agent spend more than I allow?

Not today. No job runs on a real engine without a person watching yet, and the gateway that would cap a job's spend is built but not switched on. A spending key cannot cap subscription plans. The [monthly limit](/run/your-ais/#your-monthly-limit) does stop the AIs you pay for by use. See [Not yet](#not-yet) and [Gateway and spending caps](/run/gateway/).

## Is it safe to point it at my real files?

Not yet. Until the separate job user and the sandbox are switched on, do not point AGNTI at real files. See [Not yet](#not-yet) and [Security](/run/security/).

## Who makes it, and is there support?

It is an open-source project, made in the open. There is no support service: you report a problem as an issue and get a reply, with no fixed response time. The [security policy](/reference/security/) states this plainly.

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
- `apps/server/src/chat/conversations.ts`
- `apps/server/src/mcp/tools.ts`
- `apps/server/src/mcp/gate.ts`
- `apps/server/src/settings/store.ts`
- `apps/server/src/notify/push.ts`
- `packages/shared/src/manifest.ts`
- `packages/isolation/src/settings.ts`

## Not yet

- **The helper, sandbox and gateway.** The Workshop role's helper, engine runner, sandbox and gateway are built and tested against stand-ins and not switched on yet. The helper's privileged steps are under review, and the workshop probe suite has run on one of the project's own Macs. No job runs on a real engine without a person watching today. Some security boundaries are built and unit-tested against a stand-in, but none is switched on yet.
- **The gateway, and paid or remote models for jobs.** The gateway is built and its code passed review on the 16th of December; it is not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway. A model at a remote address is **Planned**. When the gateway is switched on, every job call to a model will go through it; its pinned price table lists each allowed model in whole pence per million tokens, input and output, and a model with no price is refused. It holds the worst-case cost before forwarding and refuses a request that would pass the job's budget; after the reply it charges the real cost and releases the rest. If no usage can be read, the whole hold is charged. A charge above the hold closes the key, but that charge is taken in full and can pass the job's budget. Each job's manifest and spending key carry its budget. See [Gateway and spending caps](/run/gateway/).
- **Showing subscription use beside the money.** A spending key cannot cap subscription plans; showing their use beside the money is **Planned**.
- **The Guard role.** **Planned** and not switched on yet; it will pull backups, check the other two roles and send alerts.

*Checked against the code on the 28th of December 2026.*
