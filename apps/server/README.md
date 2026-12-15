# apps/server

The Record role: the record, attention, chat, jobs, rules, money and the verdict, in one process.

## The server shell (order A2)

`npm start` from the repository root. Settings come from the environment, never from the repository:

| Setting | Default | Meaning |
|---|---|---|
| `AGNTI_DATA_DIR` | none, required | Where the record and the sign-in code live. **Refused if it is inside a git repository** |
| `AGNTI_HOST` | `127.0.0.1` | This machine only |
| `AGNTI_PORT` | `4317` | |

**Sign-in:** on first start the server writes a sign-in code to `sign-in-code.txt` in the data folder, readable by its owner only. Type it once; the session lasts 12 hours. Five wrong tries a minute, then it waits.

**Every change** must carry the app's own header and come from the same address; JSON only, 64 KB at most. The page is served with a strict content security policy. Undo works for five minutes after saving.

| Address | Does |
|---|---|
| `GET /api/health` | Up, and the schema version. No sign-in needed |
| `POST /api/session`, `DELETE /api/session` | Sign in, sign out |
| `POST /api/records` | Keep what was said, at once. Returns when Undo closes |
| `POST /api/records/:id/undo` | Take it back, within five minutes. It is kept and marked, never deleted |
| `GET /api/search?q=` | Find, with sources |
| `GET /api/context?q=&words=` | The context pack a model will read (C2), within a word budget |
| `GET`, `POST /api/projects` | Projects |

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
