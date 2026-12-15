# apps/server

The Record role: the record, attention, chat, jobs, rules, money and the verdict, in one process.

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
