---
title: Security and permissions
description: "How AGNTI keeps an agent inside a job: the boundaries, how permissions are answered, and what is built today."
sidebar:
  order: 3
---

AGNTI does not trust the agent. The operating system is the boundary. Power over files, network and spending sits outside the agent, in a separate user, a sandbox, a gateway and the helper.

## The boundaries

The table lists the boundaries from the security policy. The state column says what exists in the repository today, as described by each part's README. Nothing in this table is switched on yet. A boundary marked **Planned** is a design only and is not in the code.

| Boundary | What it is meant to stop | State today |
|---|---|---|
| A separate user for jobs, which owns nothing | An agent reading the owner's files | built, unit-tested against a stand-in, not switched on |
| A sandbox on files and network | Writing outside the job's folder; reaching anything except the local model gateway and the local search service | built, unit-tested against a stand-in, not switched on |
| A firewall, on a Mac | Traffic the sandbox missed | built, not switched on; the helper checks it before a job and the rules are the machine's |
| A spending key per job, held outside the sandbox | Spending past the job's budget; using a model that was not allowed | in the code, not switched on |
| A lease | A job running on after the program that started it has stopped | built, unit-tested against a stand-in, not switched on |
| A verified stop | Processes that escape when a job is stopped | built, unit-tested against a stand-in, not switched on |
| Checks run outside the agent | An agent passing its own work | **Planned** |
| Test files the agent cannot change | An agent editing the tests | built, not switched on |
| No route from the machine that runs jobs to the machine that holds the record | A job reaching the owner's data, even if everything else fails | **Planned** |

The gateway code exists, but its README lists what is still missing before it is switched on: its own user, a provider key that only that user can read, and outbound traffic limited to the model's host. Its code was read and passed review on 16th December. See [Gateway](/run/gateway/) and [Models](/run/models/).

The helper README describes the checks made before a job starts, the job user, the lease as a hard time limit, the verified stop, the masking of evidence, and the workshop test suite. The isolation README describes the pinned sandbox runtime, the settings built by code, and the masking of evidence. See [Architecture](/build/architecture/) for how the parts fit together.

## Permissions

The job's authority decides what an engine may do. When an engine asks for permission, AGNTI checks the request against that authority and answers either "allow once" or "reject". AGNTI never picks an "allow always" option. Each request is decided on its own, so one approval never widens what comes next.

For an engine that speaks the Agent Client Protocol (ACP), the request arrives as `session/request_permission` over standard input and output. See [How AGNTI runs an engine](/reference/engines/) for the protocol messages.

When work is stopped, AGNTI first sends `session/cancel` to the engine, then the helper performs its verified stop. The verified stop kills every process of the job user, ends the user's launchd session and deletes the job's `home/` and `work/`, then checks that no process is left, no socket is open, no file lies outside the job folder and `home/` and `work/` are gone. A check that cannot run counts as **not** stopped. This must hold within 10 s.

## Guards on the Record

Today the Record is the part that runs. A device signs in with the sign-in code, with a short code from a device that is signed in already (eight characters, five minutes, once), or with a passkey (Face ID, Touch ID), which is checked against its public key, this address and a fresh random number that works once. A session ends 60 days after it was last used; **Sign out the other devices** ends it at once, and a changed sign-in code ends it, and removes every passkey, when the server starts with the new code. A `sessions.json` that is missing, damaged or has no mark of the code counts as a changed code, and so does a restore, because a backup can hold a passkey that was removed since. An answer already being written is finished. A passkey signs in until it is removed under **This device and sign out**. The same session token is kept while a device is in use, so whoever copies the cookie from a device is signed in until that device is signed out. Wrong codes and short codes allow 5 tries a minute together. The long sign-in code, when right, is always let in, and so is a passkey, so that nobody on the network can keep the owner out by trying. Somebody who is not signed in is told only whether a passkey can be used here. Saved sessions in `sessions.json` hold only the sha256 hash of each token, mode 600, at most 20. Every `/api/` route except `GET /api/health` and those under `/api/session` that sign in refuses a caller with no session, and a change also needs the app's own header and a same-origin request. Replies carry a content security policy that allows scripts and connections only from this app, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and `Cross-Origin-Opener-Policy: same-origin`; a request the HTTP parser refuses gets the same headers, fixed JSON words and a closed connection.

## What confidential means

An item marked confidential stays out of everything that leaves the record by itself. The record store marks an item confidential when it is saved with `"confidential": true`, and loading a pack marks every item from it when the manifest says `confidential: true` (or the pack was written from a notes folder with `--confidential`). The **Add a note** sheet and the **Share to AGNTI** screen have a quiet **Confidential** switch under the project choice; it starts off each time and the draft on the device keeps the words only, never the switch.

- The morning brief leaves it out. Today's lists leave it out; **Since you last looked** shows only **A confidential item** with no words, and it does not open.
- Phone notices of every kind carry only fixed words, never record text, and never follow a redirect.
- Chat leaves it out of the notes it gives the model. That holds for the local AI and for any AI you connect. An AI you connect is sent no other note either, unless you allow it for that AI; see [Your AIs](/run/your-ais/).
- A whole-record export leaves it out unless `--include-confidential` is given. A pack export leaves it out unless `--confidential` is given.
- The server's own log output never includes it.
- A job is never given it. A research job can be given items from the record to read; a confidential item is refused when the job is made and again at the moment the job would be sent, by its number and never by its words, and then nothing is sent to the Workshop. The record has no mark for public, so the owner also says the items are public when making the job. See [Jobs](/build/jobs/#a-job-that-is-given-items).
- Ordinary search, the context pack and project counts leave it out. Code that calls the record store can ask for confidential items in search or a project list, and they come back marked confidential; the server's own search, context and project routes never ask. The signed-in owner can still open an item by its number.

## Other AI apps

With `AGNTI_MCP` set to `on` and a good key file at `AGNTI_MCP_KEY_PATH` (a plain file owned by the service user, readable only by its owner, holding one line of at least 32 characters with no spaces), the Record offers its offered projects (Work projects by default), read-only, at `POST /mcp` to another AI app: it can search, read one item, list projects and see newest items, and nothing can be changed through it. It is off by default; the key comes from a key file of its own; the sign-in cookie is not accepted; a web page from another address may not call it; confidential items, items taken back and older versions of corrected items are never offered; and it answers only `POST` as JSON, at most 60 calls a minute. See [Let another AI app read your record](/run/other-ai-apps/).

## What is not a boundary

- **The agent.** Its instructions and promises are not a security control. Assume it will try anything its permissions allow.
- **Anything an agent reads,** including web pages and files. It is untrusted input.
- **Dependencies.** Every borrowed program is pinned. None is trusted.
- **Hosted models.** Anything sent to a hosted model leaves your machine. Vendor names are listed on the [third-party](/reference/third-party/) page.
- **Subscription plans.** The spending key cannot cap them. **Planned:** their use is shown beside the money.

## Reporting a problem

Do not open a public issue for a security problem. Report it privately through the public repository's **Security** tab and choose **Report a vulnerability**. Say what you found, how to reproduce it, and what it could let someone do.

You will get a reply, but there is no fixed response time. Problems in a program AGNTI borrows belong to that program's own project; if you are not sure, report it here. See [Security policy](/reference/security/) for the full policy.

## Where this is in the code

- `docs/SECURITY.md`
- `docs/ENGINES.md`
- `apps/helper/README.md`
- `packages/isolation/README.md`
- `apps/gateway/README.md`
- `apps/server/src/http/server.ts`
- `apps/server/src/http/sessions.ts`
- `apps/server/src/http/sign-in.ts`
- `apps/server/src/notify/push.ts`
- `apps/server/src/record/context.ts`
- `apps/server/src/mcp/gate.ts`

## Not yet

These parts of the security design are **Planned** and not in the code today:

- **Checks run outside the agent.** `packages/checks` holds only `part`; nothing is built there yet.
- **One-shot mode** for an engine that does not speak ACP. It has no session and no live permission requests, so the sandbox and the job user would still limit what the engine can reach.
- **The web reader** is built and not switched on. It runs in the helper, outside the sandbox, so a job that reads the web is given its question and nothing from the record. It opens public `https` addresses only, and the engine that reads the pages has no tools and no web. See [Jobs](/build/jobs/#a-job-that-reads-the-web).

*Checked against the code on the 29th of December 2026.*
