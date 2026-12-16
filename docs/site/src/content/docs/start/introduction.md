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

The word **record** means one place that keeps what you know, what you decided and what you promised, with where each item came from. The word **gateway** means the single door every metered model call passes through, with a budget for each job.

## Who it is for, and who it is not for

AGNTI is for one person who runs several projects and wants a record they can trust, bounds on what an agent can reach, and proof that a job stopped.

It is not for:

- **A team or an organisation.** AGNTI is run by one person and comes with no support.
- **Anyone wanting hosted service.** It is self-hosted. You run it on machines you control.
- **Anyone wanting a finished product today.** AGNTI is in development and there is nothing to install yet.
- **Anyone wanting a guarantee over hosted models.** Anything sent to a hosted model leaves your machine. Subscription plans cannot be capped; their use is shown, not limited.
- **Anyone needing desktop control.** Desktop control is not in the first version.

## Where it stands

**AGNTI is in development. There is nothing to install yet.** The documents area itself is not live yet.

The security boundaries in the [security policy](/reference/security/) describe the design. They are not built or tested yet, and that page will say when each one is.

What exists in the code today, from the repository's own notes:

| Part | Role | What is in the code |
|---|---|---|
| `apps/server` | The Record machine | A server shell with sign-in and a strict content security policy; a record with sources, history, undo and full-text search on the database built into Node; projects; and an address that builds the context a model will read |
| `apps/web` | The wrapper | Today, Chat, Projects and Work screens on phone and desk, in Light and Dark; what you say in Chat is kept in the record at once |
| `apps/helper` | The Workshop machine | Starting a job in the sandbox, keeping its lease, stopping it and proving it stopped, with unit tests against a stand-in for macOS |
| `apps/gateway` | The workshop's door to a model | Checking a job's key, model, request size and budget; holding the worst-case cost before forwarding and charging after; logs without prompts or keys |
| `packages/shared` | Shared types | The job manifest schema, its validator and the job stages |
| `packages/isolation` | Isolation adapters | macOS sandbox settings built by code and checked before writing, and masking of credentials in evidence; Linux is **Planned** |

Parts that are empty today and marked **Planned**:

- `packages/checks`: built-in checks run outside the agent.
- `packages/engines`: engine adapters.
- `packages/isolation` on Linux.
- `packs`: the sample Project Pack.
- `deploy`: service files, a compose file and install scripts, as templates.
- Answers from a model in Chat.
- The gateway being switched on: it still needs its own user, a key file only that user can read, outbound traffic limited outside the gateway, and its code read by a person.

## How to read these docs

| If you want to | Read |
|---|---|
| Learn the words AGNTI uses | [Key concepts](/start/concepts/) |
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
