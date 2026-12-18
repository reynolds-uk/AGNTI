---
title: The helper link
description: How the Record machine hands jobs to the workshop
sidebar:
  order: 5
---

The helper link is how the Record machine sends jobs to the workshop. When it is set, the Record server ticks the job runner on a timer, starts each queued job at the helper, checks its progress, collects its result, asks the helper to stop a job when you stop it and sends a new instruction to the helper when you redirect a running job. The helper never calls back to the Record machine: every call goes one way, from the Record machine to the workshop.

The Record machine holds the link token in memory. It sends the token in the `Authorization: Bearer` header of each request and never logs it.

## Settings

The link is off when `AGNTI_HELPER_URL` is unset or empty. When it is set, the other settings are checked at start; a wrong value keeps the link off and prints one line `helper link off: <message>`, and the server keeps running.

| Setting | Type | Default | What it does |
|---|---|---|---|
| `AGNTI_HELPER_URL` | web address | none (link off) | Address of the helper's door. It must use `https`, or `http` on `127.0.0.1` or `localhost` with a port from 1 to 65535. |
| `AGNTI_HELPER_TOKEN_PATH` | absolute file path | none | Where the link token file lives on the Record machine. It is read once at start. |
| `AGNTI_HELPER_EVERY_MS` | whole number (milliseconds) | `5000` | How often the runner ticks, from 1000 to 60000. |
| `AGNTI_HELPER_MAX_RUNNING` | whole number | `1` | The most jobs sent to the helper at once, from 1 to 4. |
| `AGNTI_ENGINE_RESEARCH` | adapter name | none | Adapter for research jobs: 1 to 40 characters of `a-z`, `0-9` or `-`. |
| `AGNTI_ENGINE_BUILD` | adapter name | none | Adapter for build jobs: 1 to 40 characters of `a-z`, `0-9` or `-`. |
| `AGNTI_ENGINE_VERSION` | version | none | Adapter version in the form `d.d.d`. |
| `AGNTI_JOB_MODELS` | comma-separated list | none | Model names allowed for jobs, 1 to 10 names, each 1 to 200 characters with no spaces. |
| `AGNTI_JOB_TIME_LIMIT_S` | whole number (seconds) | `1800` | A job's time limit, from 60 to 7200. |

## The token file

The token file has rules, checked when the server starts:

- It is an absolute path.
- It is a regular file, not a symbolic link and not a folder.
- It is owned by the service user.
- It has no group or other permission bits: only the owner may read it.
- It holds 20 to 200 characters after trimming whitespace.

A bad token file does not stop the server. The server prints one line `helper link off: <reason>` and runs with the link off.

## Ticks, logging and stopping

After the server starts and the token is read, it runs one tick of the runner every `AGNTI_HELPER_EVERY_MS`. A tick is skipped while the previous one is still running, so two ticks never overlap.

Each line the runner reports is logged with the prefix `link: `, such as a job started, a step, or a finished job. The log never carries a job's ask, prompt, manifest or output.

On shutdown the server stops the timer and waits for a running tick to finish before it closes the record.

## Planned

The helper's door and its dry runner exist today. Real engines behind the helper's door are **Planned**: the engines package has no real adapter yet, so a job sent to the helper runs against the stand-in until engines arrive after Review.

## Where this is in the code

- `apps/server/src/jobs/link.ts`
- `apps/server/src/jobs/dispatch.ts`
- `apps/server/src/jobs/runner.ts`
- `apps/server/src/jobs/runner-adapter.ts`
- `apps/server/src/http/server.ts`
- `apps/server/src/main.ts`
- `apps/helper/src/api.ts`
- `apps/server/test/link-wired.test.ts`

<!-- checked against the code: 17th December -->
