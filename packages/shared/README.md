# packages/shared

Types shared by every part: the job manifest, its schema, and the stages a job moves through.

| File | What it is |
|---|---|
| `src/manifest.schema.json` | The job manifest. Anything not declared is denied |
| `src/manifest.ts` | Its type, and `checkManifest()` |
| `src/schema.ts` | A small validator for the schema features AGNTI uses. It refuses any it does not enforce |
| `src/stages.ts` | Job stages and which may follow which |
| `examples/manifest.example.json` | A valid manifest |
