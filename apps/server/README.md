# apps/server

The Record role: the record, attention, chat, jobs, rules, money and the verdict, in one process.

## The server shell (order A2)

`npm start` from the repository root. Settings come from the environment, never from the repository:

| Setting | Default | Meaning |
|---|---|---|
| `AGNTI_DATA_DIR` | none, required | Where the record and the sign-in code live. **Refused if it is inside a git repository** |
| `AGNTI_HOST` | `127.0.0.1` | This machine only |
| `AGNTI_PORT` | `4317` | |
| `AGNTI_SECURE` | off | `1` when served over HTTPS: the session cookie gets the Secure flag |
| `AGNTI_ORIGINS` | none | Comma-separated https origins allowed to make changes when a proxy rewrites Host |
| `AGNTI_RP_ID` | the first allowed origin's host name, else `localhost` | Relying party id for Face ID approvals |
| `AGNTI_HELPER_URL` | none | The helper link is off when this is unset or empty; otherwise the helper's address |
| `AGNTI_HELPER_TOKEN_PATH` | none | Absolute path to the helper token file, read once at start |
| `AGNTI_HELPER_EVERY_MS` | `5000` | Milliseconds between runner ticks, 1000 to 60000 |
| `AGNTI_HELPER_MAX_RUNNING` | `1` | Most jobs sent to the helper at once, 1 to 4 |
| `AGNTI_ENGINE_RESEARCH` | none | Adapter name for research jobs |
| `AGNTI_ENGINE_BUILD` | none | Adapter name for build jobs |
| `AGNTI_ENGINE_VERSION` | none | Adapter version, in the form d.d.d |
| `AGNTI_JOB_MODELS` | none | Comma-separated model names allowed for jobs, 1 to 10 |
| `AGNTI_JOB_TIME_LIMIT_S` | `1800` | A job's time limit in seconds, 60 to 7200 |
| `AGNTI_MODEL_RULES` | none | Path of a model rules file, read once at start; optional |
| `AGNTI_WORKERS` | none | Folder of worker profiles, one JSON file each; optional |

**Sign-in:** on first start the server writes a sign-in code to `sign-in-code.txt` in the data folder, readable by its owner only. Type it once; the session lasts 12 hours. Five wrong tries a minute, then it waits.

**Every change** must carry the app's own header and come from the same address; JSON only, 64 KB at most (chat 16 KB). The page is served with a strict content security policy. Undo works for five minutes after saving.

| Address | Does |
|---|---|
| `GET /api/health` | Up, and the schema version. No sign-in needed |
| `GET`, `POST`, `DELETE /api/session` | Whether signed in, sign in, sign out |
| `GET /api/packs` | Packs |
| `GET /api/chat`, `POST /api/chat` | Whether chat is on, and its model; chat with it |
| `POST /api/feedback`, `GET /api/feedback` | Send feedback (answer, job or screen); list open feedback |
| `GET /api/today` | Today |
| `GET /api/brief` | The brief |
| `GET /api/jobs?filter=`, `POST /api/jobs` | Jobs by filter (`running`, `needs-you`, `finished`; default `running`); start a job |
| `GET /api/jobs/:id`, `POST /api/jobs/:id/redirect`, `POST /api/jobs/:id/stop` | One job; redirect a running job; stop a job |
| `GET /api/approvals`, `POST /api/approvals/:id` | Waiting approvals; approve or decline |
| `POST /api/approvals/:id/passkey-options`, `POST /api/approvals/:id/passkey` | Face ID approval options; answer an approval with Face ID |
| `POST /api/passkeys/options`, `POST /api/passkeys` | Face ID registration options; register a passkey |
| `GET /api/schedules`, `POST /api/schedules`, `POST /api/schedules/:id/pause`, `POST /api/schedules/:id/end` | Schedules: list, add, pause, end |
| `GET /api/rules` | Model rules |
| `GET /api/workers` | Worker profiles |
| `GET`, `POST /api/projects` | Projects |
| `GET /api/search?q=&project=` | Find, with sources |
| `GET /api/context?q=&words=` | The context pack a model will read (C2), within a word budget (600 words by default) |
| `POST /api/records`, `GET /api/records/:id` | Keep what was said, at once; returns the item and when Undo closes. Read one item |
| `GET /api/records/:id/history`, `POST /api/records/:id/undo` | An item's history; take it back, within five minutes. It is kept and marked, never deleted |

## The record (order P2)

What the owner knows, decided and promised, each with its source. Plain software: no model saves or finds anything.

| Part | File |
|---|---|
| Tables and the rules the database enforces | `src/record/schema.ts` |
| Save, supersede, history, search | `src/record/record.ts` |
| Tests | `test/record.test.ts` |

**Tables:** `projects`, `sources`, `records`, and `records_fts` for full-text search. Four of the sixteen the build plan allows.

**Each item has** a kind (fact, decision, commitment, note), an origin (said, inferred, checked), a source, the passage it came from, and five dates: the source's own date, when it was imported, when the event happened, when it is valid from and until, and when it was last checked.

**The database refuses**, whoever asks:

- deleting an item or a source; an item is superseded instead
- changing an item's words, origin or source after it is saved
- superseding an item twice
- an item marked "checked" without a passage to show for it

**Search** returns the exact words first, then full-text matches, best first. Superseded and confidential items are left out unless asked for. What a person types is never treated as query syntax.

Uses `node:sqlite`, built into Node. No packages.

<!-- checked against the code: 17th December -->
