---
title: Introduction
description: What AGNTI is, who it is for, and what it is not.
sidebar:
  order: 1
---

## What AGNTI is

AGNTI is a self-hosted app for people who run several projects. It is the layer you own, over AI you rent.

You own the record: knowledge, decisions and commitments, each with its source. You own the rules about what agents may read, change and spend. You own the spending caps and the checks that judge an agent's work from outside the agent, not on the agent's word.

The engines and models underneath are borrowed. Each one can be replaced. AGNTI does not treat an agent, its instructions or its promises as a security control. The operating system is the boundary. The [security policy](/reference/security/) sets out what is meant to be a boundary and what is not.

The word **record** means one place that keeps what you know, what you decided and what you promised, with where each item came from. The word **gateway** means the single door every metered model call will pass through, with a budget for each job.

AGNTI has three roles. The **Record** role keeps the record, serves the app and answers Chat. The **Workshop** role is built to run jobs in a sandbox and holds the gateway, the one door a job reaches a model through. The **Guard** role is **Planned** to pull backups, check the other two roles and send alerts. A role describes a job, not a separate computer: one machine can hold every role, and separate machines are an option for people who want the record and the place jobs run kept apart.

## Who it is for, and who it is not for

AGNTI is for one person who runs several projects and wants a record they can trust, bounds on what an agent can reach, and proof that a job stopped.

It is not for:

- **A team or an organisation.** AGNTI is run by one person and comes with no support.
- **Anyone wanting hosted service.** It is self-hosted. You run it on machines you control.
- **Anyone wanting a finished product today.** AGNTI is in development and there is nothing to install yet.
- **Anyone wanting a guarantee over hosted models.** Hosted models are not switched on yet (**Planned**). Anything sent to a hosted model leaves your machine. Subscription plans cannot be capped. **Planned:** their use is shown beside the money.
- **Anyone needing desktop control.** Desktop control is not in the first version.

## Where it stands

**AGNTI is in development. There is nothing to install yet.** The documents area itself is not live yet.

The security boundaries in the [security policy](/reference/security/) describe the design. Some are built and unit-tested against stand-ins, but none is switched on yet; the [security page](/run/security/) says what exists today.

What exists in the code today, from the repository's own notes:

| Part | Role | What is in the code |
|---|---|---|
| `apps/server` | The Record role | A server shell with sign-in and a strict content security policy; a record with sources, history, undo and full-text search on the database built into Node; projects; an address that builds the context a model reads (`/api/context`); and routes behind sign-in for chat (`GET` and `POST /api/chat`, with the chat settings read once at start; chat is on when `AGNTI_MODEL` is set and its settings are valid), records (`/api/records`), search (`/api/search`), projects (`/api/projects`), today and brief (`/api/today`, `/api/brief`), jobs (`/api/jobs`), schedules (`/api/schedules`), approvals (`/api/approvals`), passkeys (`/api/passkeys`), feedback (`/api/feedback`), model rules (`/api/rules`), workers (`/api/workers`), packs (`/api/packs`) and the factory status (`/api/factory`); changes also pass the same-origin check |
| `apps/web` | The wrapper | Today, Chat, Projects and Work screens on phone and desk, in Light and Dark or following the system; search over the record; an account sheet on phone and desk with theme, passkey setup, model rules and workers; what you type in Chat with a kind is kept in the record at once, with Undo for five minutes, while a question without a kind is sent to chat and its answer shown when chat is on and is not kept in the record |
| `apps/helper` | The Workshop role | Starting a job in the sandbox, keeping its lease, stopping it and proving it stopped; built and unit-tested against a stand-in for macOS and not switched on yet, with its privileged steps under review. The workshop probe suite is written and has not run |
| `apps/gateway` | The Workshop role's door to a model | Checking a job's key, model, request size and budget; holding the worst-case cost before forwarding and charging after; logs without prompts or keys; built, not switched on yet |
| `packages/shared` | Shared types | The job manifest schema, its validator and the job stages, plus approvals, model rules, schedules, worker profiles and pack checks |
| `packages/isolation` | Isolation adapters | macOS sandbox settings built by code and checked before writing, and masking of credentials in evidence; built and unit-tested against a stand-in, not switched on yet, and has not run on a Mac; Linux is **Planned** and not switched on yet |

The Guard role is **Planned** and not switched on yet. It will pull backups, check the other two roles and send alerts. It runs no agents and no models.

These parts are **Planned** or built but not switched on yet:

- `packages/checks`: built-in checks run outside the agent. The package is empty so far (**Planned**, not switched on yet).
- `packages/engines`: engine adapters. One adapter is built for research from files the owner supplied and is not switched on yet; other engines and build jobs are **Planned** and not switched on yet.
- `packages/isolation` on Linux: **Planned** and not switched on yet.
- `packs`: the sample Project Pack is in `packs/sample` and loads by command in the Record role. Loading a pack from a screen or over the network is **Planned** and not switched on yet.
- `deploy`: example service files, environment examples and the pack import script, as templates only. AGNTI does not install a service for you.
- Paid and remote models: **Planned** and not switched on yet. Chat reaches only a model on the same machine as the Record role: `AGNTI_MODEL_URL` must point at that machine.
- The gateway: built, and its code passed review on the 16th. It is not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway.

## How to read these docs

| If you want to | Read |
|---|---|
| See what you can do today, by journey | [What works today](/start/what-works-today/) |
| Learn the words AGNTI uses | [Key concepts](/start/concepts/) |
| See the borrowed parts and how they fit together | [How AGNTI fits together](/start/how-it-fits/) |
| Use Chat, and see what it does not do yet | [Using Chat](/use/chat/) |
| Save, find and replace items in your record | [Using the Record](/use/record/) |
| Understand the gateway and its spending caps | [Gateway and spending caps](/run/gateway/) |
| See the roles, apps and packages and how a request moves | [Architecture](/build/architecture/) |

For the repository's own documents, see [Developing](/reference/developing/), [Security](/reference/security/) and the [third-party list](/reference/third-party/).

## Where this is in the code

- `README.md`
- `AGENTS.md`
- `docs/SECURITY.md`
- `docs/DEVELOPING.md`
- `apps/server/README.md`
- `apps/web/README.md`
- `apps/helper/README.md`
- `apps/gateway/README.md`
- `packages/shared/README.md`
- `packages/isolation/README.md`
- `packages/checks/README.md`
- `packages/engines/README.md`
- `packs/README.md`
- `deploy/README.md`
- `docs/site/README.md`

*Checked against the code on the 25th of December 2026.*
