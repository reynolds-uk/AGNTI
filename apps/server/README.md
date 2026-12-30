# apps/server

The server: one Node process that signs the owner in, answers the API, keeps the notes and serves the built web app. No packages beside Node itself. [AGENTS.md](../../AGENTS.md) has a map of its folders and says how to add a route.

`npm start` in the repository's folder starts it, at `src/main.ts`. Settings come from the environment and never from the repository. `deploy/record/record.env.example` lists every one, and so does `node tools/settings.mjs list`. The one it can't do without is `AGNTI_DATA_DIR`, the folder for everything it keeps, which must be outside every git repository.

## The data folder

| In it | What it is |
|---|---|
| `record.sqlite` | Notes, projects, conversations, standing jobs and jobs |
| `sign-in-code.txt`, `sessions.json` | The sign-in code, and the devices that are signed in |
| `ais/`, `calendars/`, `mail/`, `building/` | What is connected, and each key, app password and private address in a file of its own. None of it is in a backup of the notes |

## Every request

- **Signing in.** All of `/api` needs it, but for `/api/health` and signing in itself. A device stays signed in for 60 days after it was last used. After five wrong codes in a minute it waits.
- **Changes.** A request that changes something must carry the header `X-AGNTI: 1` and, when it names an origin, one that is AGNTI's own.
- **Bodies** are JSON, with only the fields that are expected. 64 KB is the most, but for Chat and for bringing notes in.
- **`/mcp`** is for other AI apps, with a key of its own. It is off until the owner switches it on, and only reads.

The list of every route that needs sign-in is in `test/api-signin-all.test.ts`.

## The notes

`src/record/schema.ts` has the tables, and `src/record/record.ts` saves and searches. Each item is a fact, a decision, a promise (`commitment` in the code) or a note. It has a source, and says whether the owner said it, an AI wrote it or it was checked.

The database itself refuses, whoever asks:

- to delete an item or a source;
- to change an item's words, where it came from or its source once it is saved. A correction is a new item that takes the old one's place;
- to replace an item twice;
- to mark an item as checked with no passage to show for it.

A search gives the exact words first and then the best matches. Items that were taken back are left out, and so are replaced and confidential ones unless they are asked for.

A change to the tables is a new entry at the end of `MIGRATIONS`. An old one is never edited. Before a newer version changes a record, it makes a copy of it in the data folder.
