---
title: Swapping a part
description: For each part AGNTI is built on, the join it depends on and what it takes to replace it.
sidebar:
  order: 4
---

AGNTI is meant to have no lock-in: any part underneath it should be replaceable. This page lists each join the code depends on today, what it would take to swap that part, and how sure we are from the code. It describes only what is built and switched on (or marked as not switched on) in `main`.

| Part | The join | How sure |
|---|---|---|
| Chat model | HTTP `POST` to `/v1/chat/completions` on a server on the Record machine, read as a server-sent event stream | Swappable today, not yet tried with a second one |
| Engine that does jobs | Agent Client Protocol (JSON-RPC 2.0 over standard input and output) and a row in the profiles table | Swappable by design, not yet tried with a second one |
| Worker link | HTTP JSON with a Bearer token between the Record and the Workshop helper | Swappable by design, not yet tried with a second one |
| The record | The SQLite file `<AGNTI_DATA_DIR>/record.sqlite` and the SQL in the record code | Not swappable yet |
| Phone notices | Outbound HTTPS `POST` with a `Title` header to one topic path | Swappable today, not yet tried with a second one |
| Backups | SQLite's `VACUUM INTO` and the record's own integrity check | Not swappable yet |
| The factory | A folder of plain files: a JSON status file, Markdown task files, diffs and marks; one folder per factory under `AGNTI_FACTORIES` | Swappable by design, tried with the reference factory |

A factory can be swapped or added to: `AGNTI_FACTORY_FILE`, `AGNTI_FACTORY_INBOX` and `AGNTI_FACTORY_CHANGES` set one factory named `factory`, and `AGNTI_FACTORIES` names a folder holding one folder per further factory. See [Connect another factory](/run/another-factory/).

## Chat model

**What it is today.** Chat answers come from a local model reached by `apps/server/src/model/client.ts`. Chat is on when `AGNTI_MODEL` names a model and the other chat settings are valid. The client sends the question and record notes as JSON and reads the answer as streamed `data:` lines. A key can be read from the private file named by `AGNTI_MODEL_KEY_PATH`; extra headers come from `AGNTI_MODEL_HEADERS`. `AGNTI_MODEL_TIMEOUT_MS` caps the wait, `AGNTI_MODEL_MAX_TOKENS` the answer length, and `AGNTI_CONTEXT_WORDS` the notes sent with the question.

**The join.** An HTTP `POST` to `<AGNTI_MODEL_URL>/v1/chat/completions` in chat-completions shape (a JSON body with `model`, `messages`, `stream`, `max_tokens` and `reasoning_effort: "none"`, answered with server-sent `data:` lines ending in `[DONE]`), and the address must be on the Record machine: `http`, host `127.0.0.1`, `localhost` or `[::1]`, a port, and no user, password, path, query or fragment.

**To swap it.** Point `AGNTI_MODEL_URL` at another server on the Record machine that speaks the same endpoint, set `AGNTI_MODEL` to the model's name, and set `AGNTI_MODEL_KEY_PATH` and `AGNTI_MODEL_HEADERS` if it needs them. A different protocol, a model on another machine or a paid model is not supported yet; that needs changes to `apps/server/src/model/client.ts` and `apps/server/src/chat/settings.ts`.

**How sure.** Swappable today, not yet tried with a second one.

## Engine that does jobs

**What it is today.** `packages/engines` holds a profiles table of two adapters, an ACP client, permission checks, and the build and research helpers. The helper's engine runner is built and tested against a stand-in for one job kind (research from supplied files) and one adapter, and is not switched on yet.

**The join.** The Agent Client Protocol: JSON-RPC 2.0 over the engine's standard input and output, one message per line (`initialize`, `session/new`, `session/prompt`, `session/update`, `session/request_permission`, `session/cancel`), plus a row in the profiles table in `packages/engines/src/profiles.ts` giving the adapter name, ACP command, one-shot command and version command.

**To swap it.** Add a row to the profiles table for the new adapter, name it in `AGNTI_ENGINE_RESEARCH` (research jobs) or `AGNTI_ENGINE_BUILD` (build jobs), and set `AGNTI_ENGINE_VERSION` to the exact version. Add an ACP launch in `packages/engines/src/launch.ts`: today only one adapter is launchable there. The helper's own config names the pinned engine program, its version and its SHA-256. Models a job may use are listed in `AGNTI_JOB_MODELS`, and `AGNTI_JOB_TIME_LIMIT_S` sets the job's time limit.

**How sure.** Swappable by design, not yet tried with a second one.

## Worker link

**What it is today.** When `AGNTI_HELPER_URL` is set, the Record reaches the Workshop helper with `apps/server/src/jobs/dispatch.ts`. It sends `POST /v1/jobs`, `GET /v1/jobs/:id`, `POST` to `/v1/jobs/:id/stop` and `/v1/jobs/:id/redirect`, and `GET /v1/jobs/:id/result`, as JSON, with a Bearer token. The helper checks the token's SHA-256 digest in constant time. The helper is built and unit-tested but not switched on yet.

**The join.** HTTP JSON with `Authorization: Bearer <token>`, where the token is read from the private file named by `AGNTI_HELPER_TOKEN_PATH` (owner-only, 20 to 200 characters). `AGNTI_HELPER_URL` must be `https`, or `http` on `127.0.0.1` or `localhost` with a port. The Record polls every `AGNTI_HELPER_EVERY_MS` and sends at most `AGNTI_HELPER_MAX_RUNNING` jobs at once.

**To swap it.** Point `AGNTI_HELPER_URL` at another helper that serves the same routes with the same JSON shapes and accepts the token in `AGNTI_HELPER_TOKEN_PATH`; adjust `AGNTI_HELPER_EVERY_MS` and `AGNTI_HELPER_MAX_RUNNING` as needed. A different link protocol means changing both `apps/server/src/jobs/dispatch.ts` and `apps/helper/src/api.ts`.

**How sure.** Swappable by design, not yet tried with a second one.

## The record

**What it is today.** The record is one SQLite database at `<AGNTI_DATA_DIR>/record.sqlite`, read and written with Node's built-in `node:sqlite` through `apps/server/src/record/record.ts` and `schema.ts`. Migrations are append-only, and triggers in the database refuse deletion and certain changes.

**The join.** The SQLite file format and the SQL in the record code, including `VACUUM INTO` for backups and the integrity check in `apps/server/src/record/integrity.ts`. The folder is chosen by `AGNTI_DATA_DIR` and must sit outside every repository.

**To swap it.** To take the data out, set `AGNTI_DATA_DIR` to the folder that holds the record and run `node apps/server/src/record/export-all-cli.ts --to <folder>` (add `--as notes` for one note per item, `--include-confidential` to include confidential items); it writes Markdown pages plus `record.json` and never changes the record. To take one project out, run `node apps/server/src/packs/cli.ts export <project> <out folder> <data folder>`. To bring data in, load a Project Pack with `node apps/server/src/packs/cli.ts <pack folder> <data folder>`, or restore a backup with `node apps/server/src/record/restore-cli.ts <backup file> <data folder>` after stopping the server. Nothing imports `export-all-cli.ts` output back, and changing the database engine itself means rewriting `record.ts`, `schema.ts`, `backup.ts` and every query.

For another AI app to read the record in place, the server offers it read-only at `POST /mcp` when `AGNTI_MCP` is `on` and `AGNTI_MCP_KEY_PATH` names a good key file; it is off until the owner turns it on. See [Let another AI app read your record](/run/other-ai-apps/).

**How sure.** Not swappable yet.

## Phone notices

**What it is today.** `apps/server/src/notify/push.ts` sends a fixed notice when an approval is waiting, a job finished or failed, the morning brief is ready, or the factory runs out of work or needs you. The morning brief notice goes out once a day from seven in the morning on the Record machine's own clock, only when the brief has something in it, and carries nothing from the record: no count and no title. A tap opens AGNTI, where Today shows the brief. It waits out quiet hours, is not sent after noon, and a restart never sends it twice. `AGNTI_NOTICE_BRIEF` switches it off, and it needs `AGNTI_PUSH_URL`. The factory notice needs `AGNTI_PUSH_URL` and a status file for any factory (`AGNTI_FACTORY_FILE`, or a folder under `AGNTI_FACTORIES`), and its first reading of each factory only sets the starting point. Each kind can be switched off, and quiet hours hold an approval notice until they end, wait on a brief or factory notice for a later check, and skip a job notice.

**The join.** An outbound HTTPS `POST` to `AGNTI_PUSH_URL`: `https` only, no user, password, query or fragment, and one topic path of 8 to 64 letters, digits, underscores or dashes, sent with a `Title` header (and a `Click` header when it opens a screen) and a plain-text body. The settings are `AGNTI_PUSH_URL`, `AGNTI_NOTICE_APPROVAL`, `AGNTI_NOTICE_JOB_FINISHED`, `AGNTI_NOTICE_BRIEF`, `AGNTI_NOTICE_FACTORY` and `AGNTI_NOTICE_QUIET_HOURS`.

**To swap it.** Point `AGNTI_PUSH_URL` at another HTTPS endpoint with a matching topic path that accepts a `POST` with a `Title` header and a plain-text body. A different request shape means changing `apps/server/src/notify/push.ts`.

**How sure.** Swappable today, not yet tried with a second one.

## Backups

**What it is today.** Two commands on the Record machine: `node apps/server/src/record/backup-cli.ts <data folder> <backup folder>` makes a checked `.sqlite` copy and writes `backup-marker.json` beside the record; `node apps/server/src/record/restore-cli.ts <backup file> <data folder>` checks a backup and puts it back, renaming the old record aside. The backup is never overwritten. The Guard role that would pull backups (with alerts) is **Planned** and not switched on yet.

**The join.** SQLite's `VACUUM INTO` to make the copy and the record's own integrity check in `apps/server/src/record/integrity.ts`. There is no setting for either folder: both are command arguments.

**To swap it.** Choosing another backup folder is just another argument. Another backup method needs changes to `apps/server/src/record/backup.ts` and `backup-cli.ts`, and `restore-cli.ts` still expects a checked SQLite backup.

**How sure.** Not swappable yet.

## The factory

**What it is today.** The Record server and the factory exchange plain files only; the server never runs factory code and never connects to the factory over the network. The server writes task files into the inbox folder named by `AGNTI_FACTORY_INBOX`, and lists, holds and releases them at `/api/factory/tasks`: holding renames a file to `HOLD-`, releasing renames it back, and nothing is ever deleted. The inbox must be an absolute real folder, not a link, owned by the service user. The server reads the status file named by `AGNTI_FACTORY_FILE` on each request to `/api/factory`, read-only, and never writes it; its path never appears in a reply or a log.

**The join.** Three plain-file joins:

- **Tasks in.** Markdown task files named `TA-<yyyymmdd>-<3 digits>-<slug>.md` (held files `HOLD-TA-...md`) with a `# <id>: <title>` line, a goal paragraph, a numbered done list, a `**May touch:**` line and a fenced `**Done when:**` block. The server writes and reads them for queueing, listing, holding and releasing; the factory reads them and skips held files.
- **Status out.** A JSON status file at an absolute path: a plain regular file of at most 256 KB, with required `updatedAt`, `loop`, `today` and `tasks` and the optional fields in [The factory status file](/run/factory-file/). On each request the server reads and checks it with `apps/server/src/factory/status.ts`, drops fields it does not know, drops a malformed optional field on its own (except `idleSince` text over 40 characters, which makes the whole file's shape wrong), and answers `{ "on": true, "status": { … } }` or `{ "on": true, "problem": "<plain words>" }`. The factory side builds it with `tools/factory-status.mjs` from the ledger and task files.
- **Changes out.** The factory writes one `<task>.diff` per passed task and a chain order file. `tools/factory-status.mjs --patches <folder> --chain <file>` counts them into the status file's `waiting` field: totals for files, added and removed lines, and at most the newest 400 changes, each with its task, time, counts, first eight relative paths and `closed`. The server reads and reports `waiting` from the status file; it never applies a diff.

**To swap it.** Point `AGNTI_FACTORY_FILE` and `AGNTI_FACTORY_INBOX` at files and a folder written and read by another tool in the same shapes; no code change is needed for the same file contract. A different status, inbox or task file shape means changing `apps/server/src/factory/status.ts` or `inbox.ts`; a different diff or chain layout means changing the factory and the desk tool. A new factory can write `<task>.diff` files and a chain order file for `tools/factory-status.mjs`, or write the `waiting` field into its status file directly.

**How sure.** Swappable by design, tried with the reference factory.

## Not yet

- The morning brief's headline written by a model: `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `apps/server/src/notify/brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.

*Checked against the code on the 28th of December 2026.*
