---
title: Workers
description: What a worker is, how to add a second one, what is proven today and what is not.
sidebar:
  order: 16
---

A worker is one place a job can run. On the Record machine a worker is described by one JSON profile file in the folder named by `AGNTI_WORKERS`. The profile gives the worker's name, role, lane, adapter, model, budget, time limit and what it may ask for. The account sheet reads the profiles from that folder, and the System screen lists them in its Workers section.

The Record machine reaches the workshop through the helper link, set by `AGNTI_HELPER_URL`. The helper link and its token are described on [The helper link](/run/helper-link/) page. Workers and the helper link are two views of the same workshop today: one helper address, and one or more worker profiles describing the work each worker can take. Sending a job to a named worker is not switched on yet; see [Not yet](#not-yet).

## What a worker profile holds

Only `.json` files directly in the `AGNTI_WORKERS` folder are read. Each file is one worker, for example `research-1.json`:

```json
{
  "profileVersion": 1,
  "id": "research-1",
  "role": "Researcher",
  "lane": "research",
  "adapter": "local-worker",
  "model": null,
  "budgetPence": 250,
  "timeLimitSeconds": 300,
  "mayAskFor": ["more-time", "a-decision"]
}
```

The fields are:

- `profileVersion`: must be `1`.
- `id`: 3 to 40 lower-case letters, digits and dashes; unique in the folder.
- `role`: 1 to 40 characters on one line.
- `lane`: `research` or `build`, which is the job kind the worker takes.
- `adapter`: 1 to 40 lower-case letters, digits and dashes.
- `model`: `null` to use the model chosen by rule, or a model name of up to 80 letters, digits or `. _ : / -`.
- `budgetPence`: a whole number from 0 to 5000.
- `timeLimitSeconds`: a whole number from 60 to 7200.
- `mayAskFor`: a list of distinct choices from `more-time`, `more-budget` and `a-decision`.

A file that is not valid JSON or breaks these rules is reported by `GET /api/workers` and left out; the other profiles still load.

## How to add a second worker

1. Choose a folder outside every repository for the worker profiles and set `AGNTI_WORKERS` on the Record machine's service to that folder's full path. Restart the Record service so it reads the new setting.
2. Keep the first worker's JSON file in the folder, for example `research-1.json` above.
3. Add a second file with its own `id`, for example `build-2.json`:

```json
{
  "profileVersion": 1,
  "id": "build-2",
  "role": "Builder",
  "lane": "build",
  "adapter": "local-worker",
  "model": null,
  "budgetPence": 500,
  "timeLimitSeconds": 600,
  "mayAskFor": ["more-time", "more-budget"]
}
```

4. Open the System screen or reload the account sheet. Both workers are read from the folder: `GET /api/workers` returns both profiles, and `GET /api/system` lists each worker under `workers` with its `name`, `kinds`, `reachable` and `checkedAt`.

The reachability check uses the same check as the other status rows: it asks the configured helper address, waits at most two seconds, and keeps the answer for 30 seconds. The System screen shows each worker with its tone and plain words, and when no profile is set it says **No worker connected. Jobs cannot run yet.** with a link to this page. See [System](/use/system/) for the screen and [Configuration](/run/configuration/) for the settings.

## What is proven

- Two worker profiles in one folder are both listed by `GET /api/workers`, sorted by `id`.
- `GET /api/system` reports each worker separately with its own `name`, `kinds`, `reachable` and `checkedAt`, and the same reachability check and 30-second keep as the rest of the status report.
- The System screen lists each worker with its tone and words, and shows the no-worker line when the list is empty.
- Tests cover two profiles in one folder (`apps/server/test/system-route.test.ts`), the web model's worker rows and the gallery states.

## Not yet

- Sending a job to a named worker is **Planned** and not switched on. `POST /api/jobs` refuses a `worker` field, the running server reads only one helper link (`AGNTI_HELPER_URL`), and `applyProfile` and `startForWorker` in `apps/server/src/jobs/` are code with tests that the server does not call.
- A separate address and token per worker is **Planned**. Today every worker profile is checked against the one configured helper address, so two workers cannot yet report one reachable and the other unreachable in the running server.
- The journey test for two stand-in workers sending a job to each by name is written and skipped, marked `Flagged`, until per-worker routing exists under `apps/server/src/jobs`.

## Where this is in the code

- `apps/server/src/jobs/profiles.ts`
- `apps/server/src/jobs/link.ts`
- `apps/server/src/http/profiles-routes.ts`
- `apps/server/src/settings/registry.ts`
- `apps/server/src/settings/status.ts`
- `apps/web/src/system-model.ts`
- `apps/web/src/system.tsx`
- `packages/shared/src/worker-profile.ts`

*Checked against the code on the 27th of December 2026.*
