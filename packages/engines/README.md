# packages/engines

Engine adapters. The only place an engine is named.

**What runs today:** the helper's engine runner (`apps/helper/src/engine-runner.ts`) starts one engine, Goose, over the Agent Client Protocol (ACP), inside the sandbox, for one job kind: research from files the owner supplied. It is off unless the helper's config says `"runner": "engine"`. Other engines and job kinds are **Planned**. The detail is in [docs/ENGINES.md](../../docs/ENGINES.md) and `apps/helper/README.md`.

What the package holds, by file:

- `src/index.ts`: the package entry point; exports `part`.
- `src/acp/`: the ACP client (`client.ts`), its line protocol (`jsonrpc.ts`, `protocol.ts`) and permission answers (`permissions.ts`; `decideStrict` denies anything the job's authority does not grant). `client.ts` opens every session with no MCP servers and an empty extension selection (`_meta.enabledExtensions: []`, Goose 1.63.0's own name), so the engine starts none of its extensions; no caller can change either.
- `src/launch.ts`: which adapters the helper can start over ACP (`LAUNCHABLE`), and the command for each.
- `src/goose-launch.ts`: Goose's command, pointed at AGNTI's gateway; the job's key is read from its own variable, never put on a command line. It sets approve mode, keyring off, telemetry off and automatic session naming off (`GOOSE_DISABLE_SESSION_NAMING=true`), and passes no flag after `acp`, so it names no extension.
- `src/profiles.ts`: the engine profiles table.
- `src/files-research.ts`: research from supplied files: checking the files, the prompt, and the judge that checks each quote against the file it names.
- `src/research-job.ts`, `src/research-prompt.ts`: research from the web (**Planned**: no search door yet).
- `src/build-job.ts`, `src/build-prompt.ts`, `src/build-report.ts`, `src/frozen.ts`, `src/judge.ts`, `src/touched.ts`: build jobs (**Planned**: code and tests, not run by the helper).
- `src/redirect.ts`: a new instruction for a running job.
- `src/result.ts`: reading a job's result file.

<!-- checked against the code: 18th December -->
