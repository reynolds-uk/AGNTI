---
title: Configuration
description: "Every setting the server reads, with its type, default and limits."
sidebar:
  order: 4
---

```
node tools/settings.mjs list
node tools/settings.mjs explain AGNTI_DATA_DIR
node tools/settings.mjs check --file deploy/record/record.env.example
```

The Record role reads its settings from the environment when it starts, and an editable setting changed in the app is kept in the record. Nothing in the repository holds them. Every setting is plain text; the tables give the type the server expects and the limits it checks.

From a terminal, the same setting list the System screen shows can be listed, explained and checked:

`list` prints every setting in groups with its plain label, name, type, default and one line on what it does; `list --json` prints the same rows as JSON. `explain <NAME>` prints one setting in full, starting with its plain label, including its name, limits, whether it needs a restart and an example line for the configuration file. `check` reads the environment, or a file of `NAME=value` lines with `--file <path>`, and reports unknown names with the nearest known name suggested, values of the wrong type or out of range, and settings that are required together. It exits 1 when anything is wrong. A secret's value is never printed, only `set` or `not set`.

## Seeing the settings in the running server

`GET /api/system`, behind sign-in, reports the server's status and the same list of settings in one place. Each setting gives its plain label, name, group, type, what it does, default, current value, whether it is set, whether it is secret, whether it is editable, where it lives (`file` or `app`) and whether it needs a restart. A secret setting, such as the path in `AGNTI_HELPER_TOKEN_PATH`, never sends its value: `value` is `null` and `isSet` says whether one is set.

Some settings are safe to change while the server runs. They are marked `editable: true` and `livesIn: "app"`: `AGNTI_MODEL`, `AGNTI_MODEL_TIMEOUT_MS`, `AGNTI_MODEL_MAX_TOKENS`, `AGNTI_CONTEXT_WORDS`, `AGNTI_JOB_TIME_LIMIT_S`, `AGNTI_NOTICE_JOB_FINISHED`, `AGNTI_NOTICE_APPROVAL`, `AGNTI_NOTICE_BRIEF`, `AGNTI_NOTICE_FACTORY` and `AGNTI_NOTICE_QUIET_HOURS`. `PUT /api/system/settings/<name>` with a JSON body `{ "value": "..." }`, behind sign-in and the app's same-origin check, checks the value against the setting's type and limits, keeps it in the record's `settings` table and answers the changed setting. `AGNTI_MODEL` is a choice whose choices on `GET /api/system` are the models the model server lists at the time of asking plus the current value; a `PUT` accepts only a model the server lists, and an empty list answers 400 with words that name the address where AGNTI looked and ask for a model server to be started there `AGNTI_NOTICE_QUIET_HOURS` is a choice of `none`, `22:00-07:00` or `20:00-08:00`. `DELETE /api/system/settings/<name>` removes the kept value, putting the setting back to its environment value or default. A bad value answers 400 with a plain reason and changes nothing; a setting that is not editable answers 403; an unknown name answers 404; without sign-in the route answers 401. Each change is written to the server's log as one line with the setting's name and never its value. Code reads an editable setting as the app's kept value if there is one, else the environment's value, else its default. `AGNTI_MODEL_URL`, `AGNTI_MODEL_KEY_PATH` and `AGNTI_MODEL_HEADERS` stay in the service's environment file and changing them needs a restart; all other settings do too.

## Server

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_DATA_DIR` | Record folder | folder path | none | Yes | Where the record and the sign-in code live. Created when it does not exist. The server refuses to start without it, when the path is a file, when the folder cannot be written, or when the folder is inside a repository. |
| `AGNTI_HOST` | Listening address | address | `127.0.0.1` | No | The address the server listens on. The default serves this machine only. |
| `AGNTI_PORT` | Port | number | `4317` | No | The port the server listens on: a whole number from 1 to 65535, or 0 to pick a free port. A missing or empty value uses 4317. A wrong value, or a port already in use, stops the server with a plain message saying what to do. |
| `AGNTI_SECURE` | Secure connection only | `1` or unset | unset (off) | No | Set to `1` when the server is reached over HTTPS: the session cookie gets the Secure flag. Any other value leaves it off. |
| `AGNTI_ORIGINS` | Extra allowed addresses | comma-separated list of origins | empty | No | Extra origins allowed to make changes, used when a proxy rewrites the Host header. Each entry is trimmed, empty entries are dropped, and each remaining entry must be exactly `https://host[:port]` with no path, query or fragment. |
| `AGNTI_RP_ID` | Site name for Face ID | host name | first allowed origin's host name, else `localhost` | No | Relying party id for Face ID approvals. When empty it is treated as unset, so the default applies. See [Approvals](/use/approvals/). |
| `AGNTI_RELEASE` | Release name | text: up to 40 letters, digits, `.`, `-` or `_` | the first line of the `VERSION` file beside `package.json`, when there is one | No | The release name shown in the account sheet. When it is unset or not of that form, the `VERSION` file is read, and with no such file no release is known; a wrong form is not an error at start. `GET /api/about`, behind sign-in, answers `release` and the record's `schema` number. |

When the built web app's folder (`apps/web/dist`) is missing, the server still starts and prints one line saying the pages are not there. Requests for pages answer `The app is not built. Run: npm run build:web`.

## Chat

Chat is built and on when `AGNTI_MODEL` names a model and the other chat settings are valid. The server reads the chat settings when it starts and again when an editable chat setting is changed in the app. It serves `GET` and `POST /api/chat` behind sign-in; a `POST` also passes the same-origin check. The Chat screen calls it and shows the answer. The model address must point at this machine, so `AGNTI_MODEL_URL` must name a local address. When `AGNTI_MODEL` is empty or missing, Chat is off; its other chat settings are not checked at start, though the System screen reads them to list models for the choice.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_MODEL` | Chat model | model name (choice) | empty (chat off) | No | Names the chat model. Setting it turns chat on when the other chat settings are valid. Can also be changed in the app to a model the model server lists at the time of asking; the current value stays among the choices, and an empty list refuses the change and says where AGNTI looked |
| `AGNTI_MODEL_URL` | Chat model address | web address (`http://` only) | `http://127.0.0.1:11434` | No | Address of the model on this machine. It must start with `http://`, name one of the hosts `127.0.0.1`, `localhost` or `[::1]`, and include a port from 1 to 65535. It must carry no user, password, path (a single trailing slash is allowed), query or fragment. The server stores the origin without a trailing slash. |
| `AGNTI_MODEL_KEY_PATH` | Chat model key file | file path, secret | none (no key) | No | Absolute path of a plain file owned by the service user that holds the model key. Read at each server start, when an editable chat setting changes in the app and when the model list is asked for, with surrounding white space removed; the key is sent as `Authorization: Bearer <key>`. The file must be readable only by its owner (mode 600 or stricter), not a symbolic link, not missing, empty, over 16 KB or more than one line; otherwise Chat stays off with a plain message that does not print the key or its path. |
| `AGNTI_MODEL_HEADERS` | Extra chat model headers | list of `Name: value` pairs | empty | No | Extra headers sent to the model, separated by `;`, up to 20. `Authorization`, `Content-Type`, `Host` and `Content-Length` are refused when the settings are read, and names or values with line breaks are refused. |
| `AGNTI_AI_DOOR_URL` | Address for paid plans | web address (`http://` only) | none (off) | No | Address, on this computer, of the part that runs the tools of the AI plans you already pay for. It must be `http://127.0.0.1` or `http://localhost` with a port; anything else counts as not set. See [Your AIs](/run/your-ais/). |
| `AGNTI_AI_DOOR_TOKEN_PATH` | Private file for paid plans | file path, secret | none (off) | No | Absolute path of a plain file, readable only by the service user, with the AI door's password. |
| `AGNTI_MODEL_TIMEOUT_MS` | Answer time limit | whole number (milliseconds) | `60000` | No | How long a request to the model may take, from 1000 to 300000. |
| `AGNTI_MODEL_MAX_TOKENS` | Answer length limit | whole number | `800` | No | The most tokens the model may return, from 16 to 4000. |
| `AGNTI_CONTEXT_WORDS` | Record words sent with a question | whole number | `600` | No | How many words of record context go with a chat question, from 100 to 3000. |

For the chat number settings, a missing or empty value falls back to the default. At start, a wrong chat setting does not stop the server when `AGNTI_MODEL` names a model: the server prints one line `chat off: <reason>`, keeps running with Chat off, and the Chat screen shows the plain reason it was refused. The key never appears in an error, a log line, `GET /api/about` or `GET /api/system`. The model, timeout, reply size and context words can also be changed in the app while it runs and take effect on the next chat. The job time limit, `AGNTI_JOB_TIME_LIMIT_S`, is also editable and is read when a job is dispatched.

A made-up example for a hosted provider behind a local address:

```
AGNTI_MODEL=example-chat-model
AGNTI_MODEL_URL=http://127.0.0.1:8787
AGNTI_MODEL_KEY_PATH=/Users/example/.agnti/model-key
AGNTI_MODEL_HEADERS=X-Example-Project: demo-project; X-Example-Region: eu-west
```

The key file holds only the key, is owned by the service user and has mode 600. A hosted model sees whatever Chat sends it: the question, the words chosen from your record and the source list. Do not send a hosted model records or text you would not share with that provider. See [Models and providers](/run/models/).

## Model rules

`AGNTI_MODEL_RULES` is the path of a model rules file. It is optional. The setting is read at start. At start the server reads the file once and parses its rules for the helper link's job dispatch; it does not check the 16 KB limit there. If the file cannot be read or a line is not a rule, the server prints one line `model rules off: <reason>` and keeps running without rules. `GET /api/rules` reads the file on each call and reports whether a rules file is set, its rules and any errors, including a file over 16 KB. See [Models and providers](/run/models/).

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_MODEL_RULES` | Model rules file | file path | none (rules off) | No | Path of the model rules file, read at start for job dispatch and on each `GET /api/rules`. |

## Workers

`AGNTI_WORKERS` is the folder that holds worker profiles, one JSON file each. It is optional. Only files ending `.json` directly in the folder are read. When set, `GET /api/workers` reads the folder on each call and reports `set: true`, the profiles and any errors; the response never includes the folder's path. When it is unset, the route reports `set: false`, no profiles and no errors.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_PLAN_FACTS` | Newer plan facts | text | none | No | Set to off to stop fetching newer facts about AI plans once a day. |
| `AGNTI_WORKERS` | Worker profiles folder | folder path | none | No | Folder of worker profiles, one JSON file each. |

## Factory status

`AGNTI_FACTORY_FILE` is the absolute path of a factory status file on the Record machine. It is optional. When it is set, `GET /api/factory`, behind sign-in, reads the file on each request and reports the status, dropping any other fields. When the file is missing, not absolute, not a regular file, over 256 KB, not valid UTF-8 or JSON, or the wrong shape, the route reports a plain problem message instead of the status. The server never writes the file, and the path never appears in a reply or a log. See [The factory status file](/run/factory-file/).

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_FACTORY_FILE` | Factory status file | absolute file path | empty (off) | No | Absolute path of the JSON file the desk copies onto the Record machine, read on each request. When unset or empty, `GET /api/factory` answers `{ "on": false }`. |

## Factory inbox

`AGNTI_FACTORY_INBOX` is the absolute path of a folder on the Record machine where tasks queued for the factory wait. It is optional and lives in the service's environment file; it cannot be changed in the app. When it is unset or empty, queuing is off and `GET /api/factory/tasks`, `POST /api/factory/tasks`, `POST /api/factory/tasks/<name>/hold` and `POST /api/factory/tasks/<name>/release` all answer 409 with `The factory inbox is not set up.` The folder must exist, must be a real folder rather than a link, and must be owned by the server's user; otherwise the same 409 answer is given and the reason is written to the server's log.

`AGNTI_FACTORY_CHANGES` is the absolute path of a folder on the Record machine that holds the changes waiting to be applied, one `<task>.diff` each. It is optional and lives in the service's environment file; it cannot be changed in the app. The server never writes to it. When it is unset or empty, `GET /api/factory/changes/<task>` answers 409 with "Reviewing changes is not set up."

`AGNTI_FACTORIES` is the absolute path of a folder on the Record machine that holds one folder for each further factory. It is optional and lives in the service's environment file; it cannot be changed in the app. Each folder inside it whose name is small letters, digits and hyphens (at most 41 characters, not starting with a hyphen) is one factory, with its parts in fixed places: `factory-status.json`, `inbox/` and `changes/`. Links, files and folders with other names are passed over; at most 20 factories are listed. `GET /api/factories` lists them, and every factory route takes `?factory=<name>` to speak to one of them. See [Connect another factory](/run/another-factory/) and [More than one factory](/build/factory-contract/#more-than-one-factory).

`POST /api/factory/tasks`, behind sign-in, writes one `TA-<yyyymmdd>-<3 digits>-<slug>.md` file exclusively (never over an existing file, mode 644). `GET /api/factory/tasks` lists the `TA-` files with their name, title, when written and whether they are held. Holding renames one to `HOLD-<name>` and releasing renames it back; nothing is ever deleted. See [The factory status file](/run/factory-file/#queuing-a-task-for-the-factory) for the task file shape and what is refused.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_FACTORY_INBOX` | Factory inbox folder | absolute folder path | empty (queuing off) | No | Folder where tasks queued through `POST /api/factory/tasks` wait for the factory to collect them. The marks put on waiting changes are kept there too, in `review-marks.json`. |
| `AGNTI_FACTORY_CHANGES` | Factory changes folder | absolute folder path | empty (reviewing off) | No | Folder of changes waiting to be applied, one `<task>.diff` each. The server only reads it, one change at a time, for `GET /api/factory/changes/<task>`. |
| `AGNTI_FACTORIES` | Factories folder | absolute folder path | empty (one factory, set by the three settings above) | No | Folder that holds one folder for each further factory, each with `factory-status.json`, `inbox/` and `changes/`. The server reads the folder names on each request and never writes there, except task files and the marks file inside a factory's own `inbox/`. |

## Other AI apps

AGNTI can offer the record, read-only, to another AI app through the Model Context Protocol at `POST /mcp`. It is off unless `AGNTI_MCP` is `on` and `AGNTI_MCP_KEY_PATH` names a good key file. All three settings live in the service's environment file and cannot be changed in the app. A confidential item, an item taken back and an older version of a corrected item are never offered, whatever these say.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_MCP` | Other apps may read the record | `on` or `off` | `off` | No | Turns the address on. With anything but `on`, `/mcp` answers `404`. |
| `AGNTI_MCP_KEY_PATH` | Key file for other apps | absolute file path, secret | none (the address stays off) | Yes, when `AGNTI_MCP` is `on` | Path of a private file holding the key an app must send as `Authorization: Bearer …`: one line, at least 32 characters, no spaces, at most 4 KB. The file must be a plain file, not a link, owned by the service user, with mode 600 or stricter. Read once at start; a bad file leaves the address off with a plain reason. |
| `AGNTI_MCP_OFFERS` | What other apps are offered | `work`, `personal` or `all` | `work` | No | Which projects may be read. An item in no project is offered only under `all`. |

## Helper link

The helper link reads its own settings: `AGNTI_HELPER_URL`, `AGNTI_HELPER_TOKEN_PATH`, `AGNTI_HELPER_EVERY_MS`, `AGNTI_HELPER_MAX_RUNNING`, `AGNTI_ENGINE_RESEARCH`, `AGNTI_ENGINE_BUILD`, `AGNTI_ENGINE_VERSION`, `AGNTI_JOB_MODELS` and `AGNTI_JOB_TIME_LIMIT_S`. The link is off when `AGNTI_HELPER_URL` is unset or empty. Otherwise all of them and the token file are checked at start; a wrong value keeps the link off and prints one line `helper link off: <message>`, and the server keeps running. See [The helper link](/run/helper-link/) for each setting, its type, default and limits.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_HELPER_URL` | Workshop address | web address | empty (link off) | No | Address of the helper's door; the link is off when this is empty. |
| `AGNTI_HELPER_TOKEN_PATH` | Workshop key file | absolute file path, secret | none | Yes, when `AGNTI_HELPER_URL` is set | Path of the private token file, read once at start. |
| `AGNTI_HELPER_EVERY_MS` | How often jobs are checked | whole number (milliseconds) | `5000` | No | How often the runner ticks, from 1000 to 60000. |
| `AGNTI_HELPER_MAX_RUNNING` | Jobs at once | whole number | `1` | No | The most jobs sent to the helper at once, from 1 to 4. |
| `AGNTI_ENGINE_RESEARCH` | Research engine | adapter name | none | Yes, when `AGNTI_HELPER_URL` is set | Adapter for research jobs. |
| `AGNTI_ENGINE_BUILD` | Build engine | adapter name | none | Yes, when `AGNTI_HELPER_URL` is set | Adapter for build jobs. |
| `AGNTI_ENGINE_VERSION` | Engine version | version | none | Yes, when `AGNTI_HELPER_URL` is set | Adapter version in the form `d.d.d`. |
| `AGNTI_JOB_MODELS` | Models jobs may use | comma-separated list | none | Yes, when `AGNTI_HELPER_URL` is set | Model names allowed for jobs. |
| `AGNTI_JOB_TIME_LIMIT_S` | Job time limit | whole number (seconds) | `1800` | No | How many seconds a job may take, from 60 to 7200. Editable in the app. |

## Push

Notices go to every device they were turned on for in the app, under System, Status, and what is said here of when they are sent holds for those too. The setting below sends them to an address as well.

Push to that address is on when `AGNTI_PUSH_URL` is set to a valid address. The server reads the push setting once at start. It sends a push when a job started with `POST /api/jobs` creates a spend approval, when the helper link's tick finishes a job as passed, and when that tick finishes a job as failed. A job started by a schedule does not send an approval notice. When phone notices are set up and a factory status file is set, by `AGNTI_FACTORY_FILE` or in a factory folder under `AGNTI_FACTORIES`, it also reads every factory's status about once a minute and sends a notice when a factory has run out of work or more tasks need a person; each factory's first reading only sets the starting point. A push is sent without holding up the request or tick that caused it.

From seven in the morning on the Record machine's own clock, once a day, the server sends the fixed notice `Your morning brief is ready`, and only when the brief has something in it. The notice holds nothing from the record: no count and no title. A tap opens AGNTI, where Today shows the brief. It waits out quiet hours, is not sent after noon, and a restart never sends it twice. `AGNTI_NOTICE_BRIEF` switches it off, and it needs phone notices set up with `AGNTI_PUSH_URL`.

A job or approval notice carries a fixed title (`A spend needs your yes`, `A job finished` or `A job failed`), the fixed body line `Open AGNTI to see it.` and a `Click` header naming the approval or job in Work (`/work?approval=<id>` or `/work?job=<id>`). The morning brief notice carries the fixed title `Your morning brief is ready` and the same fixed body line. A factory notice carries `The factory has run out of work` or `The factory needs you`, the same fixed body and a `Click` header naming `/factory`. A notice never carries a job's title, ask, verdict, spend or any note text.

When `AGNTI_PUSH_URL` is set, `POST /api/notify/test`, behind sign-in and the app's same-origin check, sends one test notice titled and reading `AGNTI can reach this device.` to that address, at most once every 30 seconds.

When `AGNTI_PUSH_URL` is wrong, the server prints one line `push off: <reason>` and keeps running with push off.

Each notice is then checked against five editable notice settings kept in the app under the **notices** group; the four switches are on by default and quiet hours defaults to `none`:

- `AGNTI_NOTICE_JOB_FINISHED`, on by default, allows a notice when a job finishes or fails.
- `AGNTI_NOTICE_APPROVAL`, on by default, allows a notice when a job needs your yes.
- `AGNTI_NOTICE_BRIEF`, on by default, allows a notice when the morning brief is ready. It needs `AGNTI_PUSH_URL` to be set.
- `AGNTI_NOTICE_FACTORY`, on by default, allows a notice when the factory runs out of work or a task needs you. It needs `AGNTI_PUSH_URL` and a factory status file to be set.
- `AGNTI_NOTICE_QUIET_HOURS` chooses when notices are held in the record's own time: `none` (the default), `22:00-07:00` or `20:00-08:00`.

A notice switched off or inside quiet hours is not sent. An approval asked during quiet hours is still shown in the app; its notice is held until quiet hours end and sent then only if that approval is still waiting. A job notice is not sent later, while a brief or factory notice waits and is sent on a later check if it still applies. When an approval or job notice is not sent, the server writes one log line `notice not sent: <kind> (<reason>)` with the notice's kind and never its words.

| Setting | Label | Type | Default | Required | What it does |
|---|---|---|---|---|---|
| `AGNTI_PUSH_URL` | Notice address | web address (`https://` only) | empty (push off) | No | Address of the push service: one `https://` address with a single topic path of 8 to 64 letters, digits, `_` or `-`. No user or password, no other path, no query or fragment, and no spaces or other whitespace. |
| `AGNTI_NOTICE_JOB_FINISHED` | When a job finishes | `true` or `false` | `true` | No | Sends a phone notice when a job finishes or fails. Editable in the app. |
| `AGNTI_NOTICE_APPROVAL` | When a job needs your yes | `true` or `false` | `true` | No | Sends a phone notice when a job needs your yes. Editable in the app. |
| `AGNTI_NOTICE_BRIEF` | When the morning brief is ready | `true` or `false` | `true` | No | Sends a phone notice when the morning brief is ready. Editable in the app. |
| `AGNTI_NOTICE_FACTORY` | When the factory needs you | `true` or `false` | `true` | No | Sends a phone notice when the factory runs out of work or a task needs you. Editable in the app. |
| `AGNTI_NOTICE_QUIET_HOURS` | Quiet hours | choice: `none`, `22:00-07:00` or `20:00-08:00` | `none` | No | Holds phone notices during these hours in the record's own time. Editable in the app. |

## When a setting is wrong

For these, the server refuses to start:

- Missing `AGNTI_DATA_DIR`: the server prints a message asking for a folder outside every repository and exits with status 1.
- A data folder inside a repository: the server refuses to start and says the data folder must be outside any repository.
- A data folder that is a file, cannot be created, or cannot be written: the server says so and asks for a folder you can write to outside every repository.
- An `AGNTI_PORT` that is not a whole number from 0 to 65535: the server says so and asks for a free port, or for the setting to be left unset to use 4317.
- A port already in use: the server says the port is in use and asks you to stop the other program or set `AGNTI_PORT` to a free port.
- An `AGNTI_HOST` that is not an address on this machine: the server says so and stops.
- A record made by a newer AGNTI: the server names the record's schema and this version's schema and says to use that version or a newer one.
- An `AGNTI_ORIGINS` entry that is not a URL, or not exactly an `https://` origin: the server shows the bad entry and stops.

Each start failure prints one or two plain sentences saying what is wrong and what to do, with no stack trace. A value of a setting whose name holds `KEY`, `TOKEN`, `SECRET` or `PASSWORD` never appears in the message.

When `AGNTI_MODEL` names a model, a bad `AGNTI_MODEL_URL`, `AGNTI_MODEL_KEY_PATH` or `AGNTI_MODEL_HEADERS`, or a chat number out of range, does not stop the server. The server prints `chat off: <reason>` at start and keeps running, Chat stays off, and the Chat screen shows the plain reason it was refused. The key itself is never printed. See [Using Chat](/use/chat/).

A bad `AGNTI_PUSH_URL` does not stop the server either. It prints `push off: <reason>` at start and keeps running with push off.

## What is on today

- The Record role serves the built app, the record and, when `AGNTI_MODEL` names a model and the chat settings are valid, chat. It offers the record read-only at `POST /mcp` when `AGNTI_MCP` is `on` and the key file is good. It sends push notices when `AGNTI_PUSH_URL` is set to a valid address. It reads its settings from the environment at start; the editable ones can also be changed in the app and kept in the record. The model rules file is read again on each `GET /api/rules`, the worker profiles folder on each `GET /api/workers`, each factory's status file on each `GET /api/factory` request, its waiting changes on each change route, and the factory inbox on each task route.
- The model gateway, the Workshop helper, its engine runner and the sandbox are built and tested, but not switched on yet. See [Not yet](#not-yet), `/run/gateway/` and `/run/models/`.

## Where this is in the code

- `apps/server/src/main.ts` reads the server settings from the environment, checks the data folder and port, and starts the server with plain messages on failure.
- `apps/server/src/settings/registry.ts` is the one list of every setting, with its plain label, group, type, plain description, limits and default.
- `apps/server/src/settings/store.ts` keeps changed editable settings in the record's `settings` table and reads them as app value, then environment value, then default.
- `apps/server/src/settings/status.ts` builds the status report and the short reachability checks for the System route.
- `apps/server/src/chat/settings.ts` reads and checks the chat settings; an empty `AGNTI_MODEL` returns no settings and chat stays off.
- `apps/server/src/notify/push.ts` reads and checks the push setting and sends a fixed-title push notice.
- `apps/server/src/notify/notice-rules.ts` asks the editable notice settings first and holds an approval notice through quiet hours until they end if it is still waiting.
- `apps/server/src/factory/status.ts` reads and checks the factory status file without writing it or revealing its path.
- `apps/server/src/factory/inbox.ts` validates the factory inbox, writes one task file or lists, holds and releases tasks in it.
- `apps/server/src/jobs/link.ts` reads and checks the helper link settings.
- `apps/server/src/http/server.ts` checks the allowed origins, serves the app, the API and `/api/chat`, reports `/api/system` and changes editable settings, and sends push notices.

## Not yet

- Models at remote addresses for jobs: **Planned**; paid routing through the gateway is not switched on yet. In Chat, a company's AI is connected under [Your AIs](/run/your-ais/), not in this file.
- The morning brief's headline written by a model: **Planned**. `runMorningBrief` in `apps/server/src/http/stage4-routes.ts` and `brief-push.ts`'s text with counts are still called by nothing. The hour cannot be changed in the app.
- The Workshop helper and sandbox are built and tested against a stand-in, and the gateway is built and tested; none of them is switched on yet. The helper's privileged steps are under review. Its engine runner runs one job kind today, research from files the owner supplied, through one engine adapter; other engines and build jobs are **Planned**. The workshop probe suite has run on one of the project's own Macs, and so has the sandbox.
- Linux isolation and built-in checks: **Planned**.
- The Guard role: **Planned** and not switched on yet. When built, it will pull backups, check the other two roles and send alerts. It runs no agents and no models.

*Checked against the code on the 28th of December 2026.*
