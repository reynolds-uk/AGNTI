# packages/shared

Types shared by every part: the job manifest, its schema, and the stages a job moves through.

| File | What it is |
|---|---|
| `src/index.ts` | The entry point: what the package exports |
| `src/manifest.schema.json` | The job manifest. Anything not declared is denied |
| `src/manifest.ts` | Its type, `manifestSchema`, and `checkManifest()` |
| `src/schema.ts` | A small validator for the schema features AGNTI uses. It refuses any it does not enforce |
| `src/stages.ts` | Job stages and which may follow which |
| `src/approval.ts` | An approval request: a spend that needs the owner's yes |
| `src/build-spec.ts` | Checks a build job's spec with plain software |
| `src/due.ts` | Reads a due date in plain words |
| `src/model-rules.ts` | Reads model rules and picks a model for a job |
| `src/pack.ts` | Checks a Project Pack's manifest |
| `src/research.ts` | The research brief and result schemas, and their checks |
| `src/research-check.ts` | Checks a research result's sources with plain software |
| `src/schedule.ts` | Reads a schedule and works out its next run |
| `src/schedule-cost.ts` | Works out how many runs a month has and what they cost |
| `src/worker-profile.ts` | Checks a worker profile and writes its one-line label |
| `examples/manifest.example.json` | A valid manifest |

<!-- checked against the code: 17th December -->
