# packages/shared

Rules that more than one part of AGNTI uses, so that the server, the web app and the programs beside them never disagree. No packages.

| File, in `src` | What it is |
|---|---|
| `day.ts` | A day, on the computer AGNTI runs on |
| `due.ts` | Reads the day a promise is due, out of its words |
| `standing-rule.ts` | When a standing job runs next |
| `bring-in.ts` | The limits for notes that are brought in, and what kind each becomes |
| `source-marks.ts` | The numbers in an answer that name a note |
| `answer-place.ts` | Where a note that was kept from an answer says it came from |
| `same-words.ts` | Whether two questions are the same to a reader |
| `change-rules.ts` | What a change to somebody's code may not touch. Names of companies' files are in `adapters/` |
| `line-diff.ts` | What differs between two versions of a file |
| `pack.ts` | Checks the manifest of a [Project Pack](../../docs/PACKS.md) |

For jobs on a second computer, which are not switched on:

| File, in `src` | What it is |
|---|---|
| `manifest.ts`, `manifest.schema.json` | What one job may do. Anything it does not name is refused. `examples/manifest.example.json` is a valid one |
| `schema.ts` | A small validator. It refuses a schema that uses anything it does not know |
| `research.ts`, `research-check.ts` | The shape of a research answer, and the check of its sources |
| `model-rules.ts`, `worker-profile.ts` | Which model a job uses, and the limits of a named worker |
| `approval.ts` | A spend that needs the owner's yes |
| `schedule.ts`, `schedule-cost.ts` | When a scheduled job runs, and what it costs in a month |
| `stages.ts`, `build-spec.ts` | An older design. Only their tests use them |
