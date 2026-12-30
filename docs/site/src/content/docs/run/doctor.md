---
title: The install doctor
description: Checking a machine before asking for help with a first install
sidebar:
  order: 11
---

The install doctor checks the things a new person most often gets wrong before they ask for help. Run it from the repository root on the Record machine:

```
npm run doctor
```

If `./setup` set AGNTI up, that is all: it checks the settings file that `./setup` wrote. Otherwise pass the data folder as an argument, or set `AGNTI_DATA_DIR`:

```
npm run doctor -- <data folder>
```

An argument takes precedence over `AGNTI_DATA_DIR`.

Pass a settings file to check that file's settings instead of the service environment:

```
npm run doctor -- --env-file <path>
```

The settings file uses one `NAME=value` line per setting, with comments and blank lines allowed. An `export ` prefix and surrounding quotes are allowed. A line that is not `NAME=value` is reported as a problem and exits 1. If the path is missing or the file cannot be read, the doctor prints a `problem:` line and exits 1.

It prints one `ok:` or `problem:` line for each check. A `problem:` line says what to do next. The last line is `ok: Ready` when there is nothing to fix, or `problem: N things to fix` when there are problems (`problem: 1 thing to fix` for one). The command exits 1 only for a fatal problem (listed under Settings below); any other problem still prints its `problem:` line and counts toward the last line, but the command exits 0.

The doctor never prints a setting's value, a secret, a key, a path or a home-folder path, a file's content or the sign-in code. It reads the record read-only and never creates or changes it. When a check fails, the line says what to do next and never prints a stack trace.

## What it checks

| Check | An `ok:` line means | A `problem:` line means and its fix |
|---|---|---|
| Node version | The running Node version meets the first version number in `engines.node` in `package.json` (22 or newer; the manifest asks for 22.18 or newer). | The Node version is too old. Install a newer Node version and run the doctor again. |
| `node_modules` | The folder exists. | The folder is missing. Run `npm ci`. |
| Web build | The built web app's `index.html` exists in `apps/web/dist`. | The built app is missing. Run `npm run build:web`. |
| Data folder set | A data folder was passed as an argument or `AGNTI_DATA_DIR` is set and not empty. | The data folder is not set. Pass it as an argument or set `AGNTI_DATA_DIR` to a folder outside every repository. |
| Data folder exists | The data folder exists and is a folder. | It is missing, unreadable or is not a folder. For a missing folder, create it with `mkdir -p`; for a file, point `AGNTI_DATA_DIR` at a folder; then run `chmod 700` on it. |
| Data folder outside git | No folder at or above the data folder holds `.git`, both as it is written and with every link followed. | The data folder is inside a git repository, or is a link that leads into one. Choose a folder outside every repository; the server refuses to start otherwise. |
| Data folder mode | The data folder does not exist yet, or its mode is exactly `700`, so other users cannot read it. | The folder exists and is not private to your user. Run `chmod 700` on the data folder. |
| Record soundness | The data folder exists and `record.sqlite` is absent (it will be created on first start), or it can be read and passes the soundness check in `apps/server/src/record/integrity.ts`. The check adds nothing to the data folder and changes nothing in it. | The record could not be opened or failed the soundness check, such as a schema version this code does not know, a failed integrity check, a broken foreign key, or a missing table. A record from a newer schema says to update AGNTI or restore a backup. Back up the data folder before starting the server; restore from a backup if needed. |
| Port | The chosen port (`AGNTI_PORT`, default `4317`) is free on `127.0.0.1`, or it is already held by an AGNTI server answering on `/api/health`. | Another program holds the port, or the port setting is not a whole number from 1 to 65535. Stop the other program or set `AGNTI_PORT` to a free port. |
| Chat settings | The chat settings parse, or chat is off and the line says `AGNTI_MODEL` is not set. | Chat is off because one of its settings or the key file is wrong. The line names the setting or gives a plain reason without showing the value. Fix it or unset `AGNTI_MODEL` to leave chat off; see [Configuration](/run/configuration/) for the limits. |
| Local model | When `AGNTI_MODEL` is set and the chat settings parse, the local model at `AGNTI_MODEL_URL` answers one short test question. | The local model did not answer, refused the request, took too long, or sent a reply the doctor could not read. Start the local model server or fix `AGNTI_MODEL_URL` or `AGNTI_MODEL`, or unset `AGNTI_MODEL` to leave chat off. |
| Workshop role | Either `AGNTI_HELPER_URL` is unset or empty and the line says the Workshop role is not set up, or all helper link settings parse and the helper token file can be read. | A helper link setting is wrong, or the token file cannot be read, is not a regular file or is a symbolic link, is not owned by your user, has group or other permission bits, or holds fewer than 20 or more than 200 characters. The line names the setting or the token file without printing its path or value. Fix it or unset `AGNTI_HELPER_URL` to leave the Workshop role off. |
| Settings | Every `AGNTI_` setting that is set in the environment or `--env-file` matches the registry: names are known, values have the right type and numbers are in range. Secret settings show only `set` or `not set`. | An unknown name is reported with the nearest known name suggested, or a value has the wrong type or is out of range, without printing the value. Fix the setting or see [Configuration](/run/configuration/). An invalid `AGNTI_DATA_DIR`, `AGNTI_HOST`, `AGNTI_PORT` or `AGNTI_ORIGINS` stops AGNTI starting and exits 1; a malformed settings file line also exits 1; the other settings leave the exit code at 0. |

The chat settings the doctor checks are `AGNTI_MODEL`, `AGNTI_MODEL_URL`, `AGNTI_MODEL_KEY_PATH`, `AGNTI_MODEL_HEADERS`, `AGNTI_MODEL_TIMEOUT_MS`, `AGNTI_MODEL_MAX_TOKENS` and `AGNTI_CONTEXT_WORDS`. The doctor reads its settings from the environment, or from the file given with `--env-file`, only; values changed in the app are not checked. The local model test request sends no key and no extra headers.

The helper link settings the doctor checks are `AGNTI_HELPER_URL`, `AGNTI_HELPER_TOKEN_PATH`, `AGNTI_HELPER_EVERY_MS`, `AGNTI_HELPER_MAX_RUNNING`, `AGNTI_ENGINE_RESEARCH`, `AGNTI_ENGINE_BUILD`, `AGNTI_ENGINE_VERSION`, `AGNTI_JOB_MODELS` and `AGNTI_JOB_TIME_LIMIT_S`.

When the data folder is not set, the other data folder checks are skipped and no other data folder line is shown. When the data folder is missing, unreadable or not a folder, the record soundness check is skipped. A setup with only the Record role works: chat and the Workshop role are optional, and the doctor reports them with `ok:` when they are off or not set up.

## Settings

The Settings section reads every `AGNTI_` setting that is set in the environment, or from the file given with `--env-file`, and checks it against the same registry the Settings screen uses (`apps/server/src/settings/registry.ts`). An unknown name gets a line suggesting the nearest known name. A value of the wrong type, or a number outside the setting's minimum or maximum, gets a `problem:` line naming the setting without printing its value. A secret setting, `AGNTI_MODEL_KEY_PATH` or `AGNTI_HELPER_TOKEN_PATH`, is shown only as `set` or `not set`.

The section also lists a short set of things worth setting when they are not set up, each with what to do and the page to read:

- `AGNTI_MODEL_URL` (and `AGNTI_MODEL`) for a local chat model when the model address is not set; see [Models and providers](/run/models/) and [Configuration](/run/configuration/#chat).
- A backup folder outside every repository when no backup marker is present; see [Backups](/run/backups/) and [Nightly backup](/run/nightly-backup/).

Those lines start with `ok:` because they are suggestions, not failures. The last line of the doctor is `ok: Ready` when no check is a problem, or `problem: N things to fix` (`problem: 1 thing to fix` for one) when any check is. It exits 1 only for a fatal problem: an unreadable or malformed settings file, a Node version older than `engines.node`, an unset, missing or unusable data folder, a data folder inside a repository, a record that fails its soundness check, an invalid or busy port, or an invalid startup setting (`AGNTI_DATA_DIR`, `AGNTI_HOST`, `AGNTI_PORT` or `AGNTI_ORIGINS`).

## What each fix does

- `mkdir -p` creates the data folder if it is missing; `chmod 700` makes it readable and writable by your user only.
- A data folder inside a repository is refused because the record and the sign-in code would land in the project files. Move it outside every repository.
- If the record fails its soundness check, do not start the server on it. Make a copy first, and see [Backups](/run/backups/) and [Restore](/run/restore/).
- If the port is held by another program, stop that program or set `AGNTI_PORT` to a free port before starting AGNTI.
- Chat is optional. With `AGNTI_MODEL` unset, chat stays off and the server runs normally. A bad chat setting keeps chat off and the Chat screen says why.
- If the local model does not answer, start the local model server at `AGNTI_MODEL_URL`, correct the address or model name, or unset `AGNTI_MODEL` to leave chat off.
- The Workshop role is optional on one machine. With `AGNTI_HELPER_URL` unset or empty, the doctor reports it as not set up and the server runs without the helper link. A bad helper setting or token file keeps the link off and prints `helper link off: <reason>` at server start; fix that setting or file, or unset `AGNTI_HELPER_URL` to leave the Workshop role off.

## Where this is in the code

- `tools/doctor.mjs` runs the checks, reads the Settings section and prints the lines.
- `tools/settings.mjs` checks settings against the registry and suggests the nearest known name.
- `apps/server/src/settings/registry.ts` holds the list of settings the Settings section checks.
- `apps/server/src/record/integrity.ts` holds the record soundness check.
- `apps/server/src/chat/settings.ts` reads and checks the chat settings.
- `apps/server/src/model/client.ts` sends the local model check's one test request.
- `apps/server/src/jobs/link.ts` reads and checks the helper link settings and token file.

*Checked against the code on the 27th of December 2026.*
