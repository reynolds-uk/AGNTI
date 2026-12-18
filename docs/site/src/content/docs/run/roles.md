---
title: Running AGNTI: the three roles
description: "The Record, Workshop and Guard roles: what each runs, what each may reach, and what is switched on today."
sidebar:
  order: 5
---

AGNTI is meant to run across three roles. Each role has one job, and the
boundaries between them are part of the design. This page explains what each
role runs, what it may reach, and how much of it is switched on today.

## The three roles

| Role | What it runs | What it may reach | State today |
|---|---|---|---|
| Record | The server, the record, and chat | The record data, and a model on the same machine | Server and record are on. Chat is on when `AGNTI_MODEL` is set. |
| Workshop | The helper, the sandbox and the gateway | Jobs, checks and the model gateway | Built, not switched on. |
| Guard | Backups, checks and alerts | Backup storage, the other two roles | Defined by its job. It runs no agents and no models. |

## Record machine

The Record machine holds the record. The server in `apps/server` reads and
writes it.

Chat is built and on when the setting `AGNTI_MODEL` is set. The server reads
the chat settings once at start. It serves `GET` and `POST /api/chat` behind
sign-in and the same-origin check. The Chat screen calls it and shows the
answer.

The model must be on the same machine. `AGNTI_MODEL_URL` must point at this
machine. Paid and remote models are **Planned**.

## Workshop machine

The Workshop machine runs the work:

- The helper starts jobs in the sandbox, keeps their leases, stops them and
  checks that they stopped. The helper is built and unit-tested against a
  stand-in for macOS. It is not switched on. Its privileged steps are under
  review.
- The sandbox is built and unit-tested against a stand-in. It has not yet run
  on a Mac.
- The gateway is the Workshop role's only door to a model. It is built, not
  switched on. The workshop probe suite is written and has not run.

The Workshop machine never opens a connection to the Record machine. A job
has no route to the machine that holds the record, even if everything else
fails. The Guard role pulls backups from the Record machine, so the direction
of the connection never runs from a job toward the record.

## Guard machine

The Guard role pulls backups, checks the other two roles and sends alerts. It
runs no agents and no models. It gives the owner a view of the other machines
without putting a job on the machine that holds the record.

## Service templates

The `deploy/` folder holds service files, a compose file and install scripts
as templates. Real values such as machine names, addresses and keys are never
committed there. For example, `deploy/record/chat.env.example` holds the chat
settings for the Record machine's service.

## One machine instead of three

You can run all three roles on one machine. That is weaker. On one machine,
user separation and the firewall do the work a second machine would. A
separate machine for the record is a stronger boundary because a job has no
route to the record at all. The [security page](/run/security/) explains what
each boundary is meant to stop.

## Where this is in the code

- The Record server, the record and the chat route are in `apps/server`.
- The Chat screen is in `apps/web`.
- The Workshop helper is in `apps/helper`. Its README is `apps/helper/README.md`.
- The gateway is in `apps/gateway`. Its README is `apps/gateway/README.md`.
- The sandbox and isolation settings are in `packages/isolation`.
- The checks that run outside the agent are in `packages/checks`.
- The job manifest and stages are in `packages/shared`.
- Model adapters are in `packages/engines`.
- The service templates are in `deploy/`. Its README is `deploy/README.md`.
- The security design and its known weak points are in `docs/SECURITY.md`.

See also [the gateway](/run/gateway/), [models](/run/models/),
[security](/run/security/) and [architecture](/build/architecture/).

<!-- checked against the code: 17th December -->
