---
title: The helper link
description: How the Record machine hands jobs to the workshop
sidebar:
  order: 5
---

**State today: built and tested, off unless a person sets it up.** The link is off when `AGNTI_HELPER_URL` is unset or empty. Setting `AGNTI_HELPER_URL` with the required settings below (`AGNTI_HELPER_TOKEN_PATH`, `AGNTI_ENGINE_RESEARCH`, `AGNTI_ENGINE_BUILD`, `AGNTI_ENGINE_VERSION` and `AGNTI_JOB_MODELS`) and a valid token file switches it on in the Record server. A wrong value or a bad token file keeps the link off, prints one line `helper link off: <message>`, and the server keeps running. On the Workshop machine the helper's door is off unless a person starts it with `node apps/helper/src/serve.ts <config.json>`.

The helper link is how the Record machine sends jobs to the workshop. When it is on, the Record server ticks the job runner on a timer, starts queued jobs at the helper (up to `AGNTI_HELPER_MAX_RUNNING` at once), checks their progress, collects their results, asks the helper to stop a job when you stop it and sends a new instruction to the helper when you redirect a running job. The link carries each job's manifest and prompt, a new instruction, and status, stop and result questions; it never carries the gateway's admin token or a job's gateway key. The helper never calls back to the Record machine: every call goes one way, from the Record machine to the workshop.

For a research job that was given items from the record, the start call also carries those items as files, each checked on the Record machine at that moment; a job whose items may not leave is finished as `failed` with `not sent: <reason>` and no call is made for it. When such a job passes, the Record server keeps its answer in the record. See [Jobs](/build/jobs/#a-job-that-is-given-items).

The Record machine reads the link token from `AGNTI_HELPER_TOKEN_PATH` once at start, holds it in memory, sends it in the `Authorization: Bearer` header of each request and never logs it.

## Settings

| Setting | Type | Default | What it does |
|---|---|---|---|
| `AGNTI_HELPER_URL` | web address | none (link off) | Address of the helper's door. It must use `https`, or `http` on `127.0.0.1` or `localhost` with a port from 1 to 65535. |
| `AGNTI_HELPER_TOKEN_PATH` | absolute file path | none; required when the link is on | Where the link token file lives on the Record machine. It is read once at start. |
| `AGNTI_HELPER_EVERY_MS` | whole number (milliseconds) | `5000` | How often the runner ticks, from 1000 to 60000. |
| `AGNTI_HELPER_MAX_RUNNING` | whole number | `1` | The most jobs sent to the helper at once, from 1 to 4. |
| `AGNTI_ENGINE_RESEARCH` | adapter name | none; required when the link is on | Adapter for research jobs: 1 to 40 characters of `a-z`, `0-9` or `-`. |
| `AGNTI_ENGINE_BUILD` | adapter name | none; required when the link is on | Adapter for build jobs: 1 to 40 characters of `a-z`, `0-9` or `-`. |
| `AGNTI_ENGINE_VERSION` | version | none; required when the link is on | Adapter version in the form `d.d.d`. |
| `AGNTI_JOB_MODELS` | comma-separated list | none; required when the link is on | Model names allowed for jobs, 1 to 10 names, each 1 to 200 characters with no spaces. |
| `AGNTI_JOB_TIME_LIMIT_S` | whole number (seconds) | `1800` | A job's time limit, from 60 to 7200. |

## The token file

The token file has rules, checked when the server starts:

- It is an absolute path.
- It is a regular file, not a symbolic link and not a folder.
- It is owned by the server's user.
- It has no group or other permission bits: only the owner may read it.
- It holds 20 to 200 characters after trimming whitespace.

A bad token file does not stop the server. The server prints one line `helper link off: <reason>` and runs with the link off.

## Ticks, logging and stopping

After the server starts and the token is read, the server ticks the runner every `AGNTI_HELPER_EVERY_MS`; the first tick comes after one interval. A tick is skipped while the previous one is still running, so two ticks never overlap.

Each line the runner reports is logged with the prefix `link: `, such as a job started, a step, or a finished job. A tick that throws logs `link: tick failed: <reason>`. The server's own log lines do not include the job's ask, prompt, manifest, files or output; a refused item is named by its number.

On shutdown the server stops the timer and waits for a running tick to finish before it closes the server and the record.

## Where this is in the code

- `apps/server/src/jobs/link.ts`
- `apps/server/src/jobs/dispatch.ts`
- `apps/server/src/jobs/runner.ts`
- `apps/server/src/jobs/runner-adapter.ts`
- `apps/server/src/jobs/job-files.ts`
- `apps/server/src/jobs/job-answer.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/main.ts`
- `apps/helper/src/api.ts`
- `apps/helper/src/serve.ts`
- `apps/helper/src/engine-runner.ts`
- `apps/server/test/link-wired.test.ts`

## Not yet

- **The Workshop helper, its engine runner and the sandbox are not switched on yet.** They are built and tested against stand-ins, and the helper's privileged steps are under review. The helper's door has a dry runner and an engine runner. The engine runner runs one job kind today, research from files the owner supplied, through one engine adapter; other engines and build jobs are **Planned**. See [Running AGNTI: the three roles](/run/roles/) and [Architecture](/build/architecture/).
- **The gateway is built, not switched on yet**, and paid models are **Planned** and not switched on yet. See [Gateway and spending caps](/run/gateway/).

*Checked against the code on the 28th of December 2026.*
