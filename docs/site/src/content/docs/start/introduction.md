---
title: Introduction
description: What AGNTI is, who it is for, and what it is not.
sidebar:
  order: 1
---

## What AGNTI is

AGNTI is a self-hosted app for people who run several projects. It is the layer you own, over AI you rent.

You own the record: knowledge, decisions and commitments, each with its source. AGNTI is designed so that you also own the rules about what agents may read, change and spend, the spending caps, and the checks that judge an agent's work from outside the agent, not on the agent's word. Some of these parts are built but not switched on yet; see [Not yet](#not-yet).

The engines and models underneath are borrowed. Each one can be replaced. AGNTI does not treat an agent, its instructions or its promises as a security control. The operating system is the boundary. The [security policy](/reference/security/) sets out what is meant to be a boundary and what is not.

The word **record** means one place that keeps what you know, what you decided and what you promised, with where each item came from. The word **gateway** means the single door every metered model call will pass through when the gateway is switched on, with a budget for each job.

AGNTI has three roles. The **Record** role keeps the record, serves the app and answers Chat when a model is set. The **Workshop** role is built to run jobs in a sandbox and holds the gateway; it is not switched on yet. The **Guard** role is **Planned** to pull backups, check the other two roles and send alerts. A role describes a job, not a separate computer: one machine can hold every role, and separate machines are an option for people who want the record and the place jobs run kept apart.

## Who it is for, and who it is not for

AGNTI is for one person who runs several projects and wants a record they can trust, bounds on what an agent can reach, and proof that a job stopped.

It is not for:

- **A team or an organisation.** AGNTI is made for one person, and there is no support service.
- **Anyone wanting hosted service.** It is self-hosted. You run it on machines you control.
- **Anyone wanting a finished product today.** AGNTI is in development. The Record, Today, Chat, Projects, search and System work now. Jobs run by agents are not switched on yet.
- **Anyone wanting a guarantee over hosted models.** A company's AI answers in Chat only if you connect it, and sees your notes only if you say so; see [Your AIs](/run/your-ais/). Jobs do not use one yet. Anything sent to a hosted model, including through a local bridge you set up, leaves your machine. Subscription plans cannot be capped; showing their use beside the money is **Planned**.
- **Anyone needing desktop control.** Desktop control is not in the first version.

## Where it stands

**AGNTI is in development. You can install it on one machine today, and [Get started](/start/install/) has the steps.** The documents area itself is not live yet, so these pages are read as files in the repository.

The security boundaries in the [security policy](/reference/security/) describe the design. Some are built and unit-tested against stand-ins, but none is switched on yet; the [security page](/run/security/) says what exists today.

What exists in the code today:

| Part | Role | What is in the code |
|---|---|---|
| `apps/server` | The Record role | A server with sign-in and a strict content security policy; a record with sources, history, undo and full-text search on the database built into Node; projects; the context builder (`/api/context`); Chat when `AGNTI_MODEL` names a model on this machine and the settings are valid (`GET` and `POST /api/chat`); and routes behind sign-in for records (`/api/records`, including **Correct** at `POST /api/records/<id>/replace` and **Earlier versions** at `GET /api/records/<id>/history`), search (`/api/search`), projects (`/api/projects`), today and brief (`/api/today`, `/api/brief`), jobs (`/api/jobs`), schedules (`/api/schedules`), approvals (`/api/approvals`), passkeys (`/api/passkeys`), feedback (`/api/feedback`), model rules (`/api/rules`), workers (`/api/workers`), packs (`/api/packs`), the factory status (`/api/factory`), the factories list (`/api/factories`) and the System report and settings (`/api/system`); changes also pass the same-origin check. Chat settings are read at start and again when an editable chat setting is changed in the app |
| `apps/web` | The wrapper | Today, Chat, Projects and Work screens on phone and desk, in Light and Dark or following the system; search over the record; an item reader with **Correct** and **Earlier versions**; an account sheet with theme, passkey setup, model rules, workers, **Factory** (with a picker when more than one factory is set) and the System screen; **Add a note** from any screen keeps its chosen project, while Chat has no project picker; what you type in Chat with a kind is kept in the record at once, with Undo for five minutes, while a question without a kind is sent to Chat and its answer shown when Chat is on and is not kept in the record |
| `apps/helper` | The Workshop role | Starts a job in a sandbox, keeps its lease, stops it and proves it stopped; built and unit-tested against a stand-in for macOS, with its privileged steps under review. The workshop probe suite has run on one of the project's own Macs |
| `apps/gateway` | The Workshop role's door to a model | Checks a job's key, model, request size and budget; holds the worst-case cost before forwarding and charges the real cost after; closes a key whose charge is above the hold; logs without prompts or keys |
| `packages/shared` | Shared types | The job manifest schema, its validator and the job stages, plus approvals, model rules, schedules, worker profiles and pack checks |
| `packages/isolation` | Isolation adapters | Builds macOS sandbox settings and checks them before writing, and masks credentials in evidence; built and unit-tested against a stand-in; Linux is **Planned** |
| `packages/checks` | Built-in checks | Exports only `part`; no checks yet |
| `packages/engines` | Engine adapters | One adapter for research from files the owner supplied, not switched on yet; build helpers, a build spec check and a build report exist, but other engines and running build jobs are **Planned** |
| `packs` | The sample Project Pack | A sample pack in `packs/sample`; loaded from Today with one tap, or by a command on the Record role |
| `deploy` | Service templates | Example service files, environment examples and the pack import script, as templates only. AGNTI does not install a service for you |

The Workshop parts in this table are built and tested against stand-ins but not switched on yet; see [Not yet](#not-yet).

## How to read these docs

| If you want to | Read |
|---|---|
| Install it on one machine | [Get started](/start/install/) |
| Look first, with made-up data | [Try it in a minute](/start/try-it/) |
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

## Not yet

- **The Workshop role and its parts.** The helper, its engine runner, the sandbox and the gateway are built and tested against stand-ins, not switched on yet. The helper's privileged steps are under review, and the workshop probe suite has run on one of the project's own Macs. `packages/isolation` has run on one of the project's own Macs; Linux isolation is **Planned**.
- **The gateway.** Built, and its code passed review on the 16th of December. It is not switched on yet. Before it is, it needs its own user, a file holding the provider key that only that user can read, and outbound traffic limited outside the gateway.
- **Built-in checks.** `packages/checks` exports only `part` and holds no checks yet. Checks that run outside the agent are **Planned**.
- **The Guard role.** **Planned** and not switched on yet. It will pull backups, check the other two roles and send alerts. It runs no agents and no models.
- **Engines and build jobs.** One adapter is built for research from files the owner supplied and is not switched on yet; build helpers, a build spec check and a build report exist and are unit-tested against a stand-in, but no real engine runs a build job, and other engines and running build jobs are **Planned**.
- **Jobs on models beyond this machine.** **Planned** and not switched on yet. In Chat you can connect a company's AI yourself; see [Your AIs](/run/your-ais/). Subscription use shown beside the money is **Planned**.
- **The monthly spending ceiling.** **Planned** and not checked by the running server.
- **Loading a pack from a screen or over the network.** **Planned**. Automatic reloading of a pack folder is **Planned**; the command on the Record machine is the only loader.
- **Starting a job from a worker profile or sending it to a named worker.** **Planned**.

*Checked against the code on the 28th of December 2026.*
