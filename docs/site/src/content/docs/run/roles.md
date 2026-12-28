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
| Record | The server, the record, and chat | The record data, and a model on the same machine | Server and record are on. Chat is on when `AGNTI_MODEL` names a model and the chat settings are valid. |
| Workshop | The helper, the sandbox and the gateway | Jobs, the model gateway and built-in checks (**Planned**, not switched on yet) | Helper, sandbox and gateway are built, not switched on yet. |
| Guard | Backups, health checks and alerts | Backup storage, the other two roles | **Planned** and not switched on yet. It runs no agents and no models. |

## Record machine

The Record machine holds the record. The server in `apps/server` reads and
writes it.

Chat is built and on when `AGNTI_MODEL` names a model and the chat settings
are valid. If a setting is wrong, the server keeps running and Chat stays off
with the reason shown. The server reads the chat settings once at start. It
serves `GET` and `POST /api/chat` behind sign-in, and `POST` also needs the
same-origin check. The Chat screen calls it and shows the answer.

The model must be on the same machine. `AGNTI_MODEL_URL` must point at this
machine. Paid and remote models are **Planned** and not switched on yet.

## Workshop machine

The Workshop machine runs the work. None of it is switched on yet.

- The helper starts jobs in the sandbox, keeps their leases, stops them and
  checks that they stopped. The helper is built and unit-tested against a
  stand-in for macOS. It is not switched on yet. Its privileged steps are
  under review. The workshop probe suite is written and has not run.
- The macOS sandbox is built and unit-tested against a stand-in. It is not
  switched on yet and has not yet run on a Mac. Linux isolation is **Planned**
  and not switched on yet.
- The gateway is the Workshop role's only door to a model. It is built, not
  switched on yet.

The design is that the Workshop machine never opens a connection to the Record
machine, so a job has no route to the machine that holds the record even if
everything else fails. That boundary is **Planned** and not switched on yet.
The Guard role is meant to pull backups from the other roles, so the connection
never runs from a job toward the record.

## Guard machine

The Guard role is **Planned** and not switched on yet. When built, it will pull
backups, check the other two roles and send alerts. It will run no agents and
no models. It is meant to give the owner a view of the other machines without
putting a job on the machine that holds the record.

## Service templates

The `deploy/` folder holds templates: example launchd service files for the
Record and its nightly backup, environment examples, and the pack import
script. Real values such as machine names, addresses and keys are never
committed there. For example, `deploy/record/chat.env.example` holds the chat
settings for the Record machine's service.

## One machine instead of three

The roles are meant to share one machine or sit on separate machines. Only the
Record role runs today. Running all three on one machine is weaker: user
separation and the firewall do the work a second machine would. A separate
machine for the record is a stronger boundary, because it is meant to leave a
job with no route to the record. That boundary is **Planned** and not switched
on yet. The [security page](/run/security/) explains what each boundary is
meant to stop.

## Where this is in the code

- The Record server, the record and the chat route are in `apps/server`.
- The Chat screen is in `apps/web`.
- The Workshop helper is in `apps/helper`. Its README is `apps/helper/README.md`.
- The gateway is in `apps/gateway`. Its README is `apps/gateway/README.md`.
- The sandbox and isolation settings are in `packages/isolation`.
- The checks that run outside the agent are **Planned** in `packages/checks`
  and not switched on yet; the package is empty today.
- The job manifest and stages are in `packages/shared`.
- Model adapters are in `packages/engines`.
- The service templates are in `deploy/`. Its README is `deploy/README.md`.
- The security design and its known weak points are in `docs/SECURITY.md`.

See also [the gateway](/run/gateway/), [models](/run/models/),
[security](/run/security/) and [architecture](/build/architecture/).

*Checked against the code on the 19th of December 2026.*
