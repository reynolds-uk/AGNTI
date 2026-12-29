---
title: Running AGNTI: the three roles
description: "The Record, Workshop and Guard roles: what each runs, what each may reach, and what is switched on today."
sidebar:
  order: 5
---

AGNTI has three roles. Each role has one job, and the boundaries between
them are part of the design. A role describes what a part does, not a
separate computer: one machine can hold every role, and separate machines
are the option for people who want the walls between them. This page
explains what each role runs, what it may reach, and how much of it is
switched on today.

## The three roles

| Role | What it runs | What it may reach | State today |
|---|---|---|---|
| Record | The server, the record, and chat | The record data, a model server at a local address, and, when set, the helper link and the push address | Server and record are on. Chat is on when `AGNTI_MODEL` names a model and the chat settings are valid. |
| Workshop | The helper, the sandbox, the engine runner and the gateway | Jobs, the model gateway and built-in checks (**Planned**, not switched on yet) | Helper, sandbox, engine runner and gateway are built, not switched on yet. |
| Guard | Backups, health checks and alerts | Backup storage, the other two roles | **Planned** and not switched on yet. It runs no agents and no models. |

## Record role

The Record role holds the record. The server in `apps/server` reads and
writes it.

Chat is built and on when `AGNTI_MODEL` names a model and the chat settings
are valid. If a setting is wrong, the server keeps running and Chat stays off
with the reason shown. The server reads the chat settings when it starts and
again when an editable chat setting is changed in the app. It serves `GET`
and `POST /api/chat` behind sign-in, and `POST` also needs the same-origin
check. The Chat screen calls it and shows the answer.

`AGNTI_MODEL_URL` must point at an address on the same machine as the Record
role (`127.0.0.1`, `localhost` or `[::1]`). A local bridge can forward requests
to a hosted provider, which sees what Chat sends it. Direct models at remote
addresses and paid routing through the gateway are **Planned** and not switched
on yet. See [Models and providers](/run/models/).

## Workshop role

The Workshop role is built to run the work. None of it is switched on yet.

- The helper starts jobs in the sandbox, keeps their leases, stops them and
  checks that they stopped. The helper is built and unit-tested against a
  stand-in for macOS. It is not switched on yet. Its privileged steps are
  under review. Its door has a dry runner and an engine runner; the engine
  runner runs one job kind today, research from files the owner supplied,
  through one engine adapter, and is not switched on yet. Other engines and
  build jobs are **Planned**. The workshop probe suite has run on one of the project's own Macs.
- The macOS sandbox is built and unit-tested against a stand-in. It is not
  switched on yet and has run on one of the project's own Macs. Linux isolation is **Planned**
  and not switched on yet.
- The gateway is the Workshop role's only door to a model. It is built, not
  switched on yet.

The helper link is one-way: only the Record machine calls the helper, and the
helper never calls back. Keeping a job with no route to the machine that runs
the Record role, including across separate machines, is **Planned** and not
switched on yet. The Guard role is meant to pull backups from the other
roles, so the connection never runs from a job toward the record.

## Guard role

The Guard role is **Planned** and not switched on yet. When built, it will pull
backups, check the other two roles and send alerts. It will run no agents and
no models. It is meant to give the owner a view of the other roles without
putting a job on the machine that holds the record.

## Service templates

The `deploy/` folder holds templates: example launchd service files for the
Record role and its nightly backup, environment examples
(`deploy/record/record.env.example` and `deploy/record/chat.env.example`),
and the pack import script. Real values such as machine names, addresses and
keys are never committed there. `chat.env.example` holds example chat
settings for the Record role's service.

## One machine or separate machines

One machine can hold every role, and only the Record role is switched on
today. On one machine the roles share that computer, so you do not get the
separation between the record and the place jobs run: a job that breaks out
of its sandbox reaches the same machine that holds the record. Separate users
and the firewall limit what it can reach, but they are not a second machine.
Running the Record role and the Workshop role on separate machines is the
option for people who want that separation; the boundary meant to leave a
job with no route to the record is **Planned** and not switched on yet. The
[security page](/run/security/) explains what each boundary is meant to stop.

## Where this is in the code

- The Record server, the record and the chat route are in `apps/server`.
- The Chat screen is in `apps/web`.
- The Workshop helper is in `apps/helper`. Its README is `apps/helper/README.md`.
- The gateway is in `apps/gateway`. Its README is `apps/gateway/README.md`.
- The sandbox and isolation settings are in `packages/isolation`.
- The checks that run outside the agent are **Planned** in `packages/checks`
  and not switched on yet; nothing is built there yet and it exports only `part`.
- The job manifest and stages are in `packages/shared`.
- Engine adapters are in `packages/engines`.
- The service templates are in `deploy/`. Its README is `deploy/README.md`.
- The security design and its known weak points are in `docs/SECURITY.md`.

See also [the gateway](/run/gateway/), [models](/run/models/),
[security](/run/security/) and [architecture](/build/architecture/).

## Not yet

- The Workshop helper, its engine runner, the sandbox and the gateway: built and tested, not switched on yet. The helper's privileged steps are under review.
- Linux isolation, other engines, build jobs and built-in checks: **Planned**.
- The Guard role: **Planned** and not switched on yet.
- No route from a job to the machine that holds the record across separate machines: **Planned** and not switched on yet.

*Checked against the code on the 28th of December 2026.*
