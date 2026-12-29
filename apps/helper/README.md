# apps/helper

The Workshop role: starts jobs inside the sandbox, keeps their leases, stops them and proves they stopped.

## A job, in order

1. **Checks, or refuse** (nothing is made or started if any fails): the manifest; the sandbox runtime is version 0.0.83 and its program matches the sha256 recorded at install; `agnti-priv firewall-check` (the packet filter is enabled and the job users' anchor holds exactly the recorded rules); a free job user exists, is not root and is not an administrator. `agnti-priv` checks the runtime's whole tree again before it prepares or runs anything.
2. **One job per job user.** A small pool; a user whose stop was not verified is held out until a person looks.
3. **Run**, through `agnti-priv prepare` then `run`: as the job user, inside the sandbox runtime, with settings built by `packages/isolation` and checked again by `agnti-priv`, a short environment (the gateway key goes in on `prepare`'s input, never on a command line; the job's temp folder is its own `home/tmp`, set in `TMPDIR` and in the sandbox runtime's own variables for it, because the runtime ignores `TMPDIR` and would otherwise give the job a folder that does not exist: `priv/runtime-env.ts`), started in the job's own `work/`, and the lease as a hard time limit.
4. **Evidence** is masked before it is written.
5. **Verified stop**, always, even after a failure, done by `agnti-priv stop`: kill every process of the job user, end the user's launchd session, delete the job's `home/` and `work/`, then check all four points (no process, no socket, no file outside the job folder found by a privileged sweep, `home/` and `work/` gone). The sweep passes over exactly five folders of the job user's own, as entries only: its macOS per-user folder (worked out by running `getconf DARWIN_USER_DIR` as that user) and that folder's `0`, `T`, `C` and `X` (`X` only where macOS has made it; a missing `X` is not a problem). Each must be a real folder, not a link, owned by that user, with no group or other write and no setuid or setgid bit, with the per-user folder's parent owned by root, checked after the kill on every pass; otherwise the stop is not verified. Anything inside them still counts. A stop that finds files reports how many, and the first three. Nothing reads a job's `work/` after the job; keeping a result is a separate step. A check that cannot run counts as **not** stopped, and so does a report the helper cannot read. Must hold within 10 s.

## agnti-priv: the only thing the helper may run as root

The helper never runs a command through `sudo` itself. It calls **one** program, `agnti-priv` (`priv/`). The sudo rule lets the helper's user run `/usr/local/sbin/agnti-priv` as root, with no password, and **nothing else**; `sudo -l` for that user shows one line.

| Verb | Does | Refuses |
|---|---|---|
| `check` | The sandbox runtime matches the tree hash recorded at install and is root-owned throughout; the Node that runs jobs is a root-owned file; the firewall is on and the job users' anchor holds exactly the recorded rules | Any difference |
| `firewall-check` | The firewall part of `check` | As above |
| `prepare <user> <job id>` | Reads `{ settings, env }` on its input. Checks the settings against its own config (only the two doors on loopback, no local binding, the job's own folder the only writable one, reads only the job and the tools named in its config, every denied folder kept). Makes the job's folder (root's), `evidence/` (the helper's), `home/` and `work/` (the job user's, mode 700); writes a note of whose job it is first (root's), then the settings (root's), and the variables to a root-only file (mode 600). **Only `AGNTI_` variables are accepted:** a job's variables reach the sandbox runtime's own Node, which is not sandboxed, so `NODE_OPTIONS` and the like must never get through | A user not on its list, root or an administrator, a bad job id, a job that already has a folder, bad settings, any variable whose name does not start `AGNTI_` |
| `run <user> <job id> <lease s> -- <program> [args]` | Checks again, reads the variables **once and removes the file**, then runs the program as the job user inside the pinned sandbox runtime, for at most the lease. **The job's input and output are `run`'s own**, so an engine that speaks ACP talks to the helper through them; the helper sends nothing on them otherwise. **When the lease runs out it ends the whole job:** every process of the job user is killed and its launchd jobs ended (one job per job user), not only the first process, then exit 124 | A job it did not prepare for that user, a bad lease, a program that is not an absolute path |
| `mint <user> <job id>` | Reads `{ budgetPence, model, seconds }` on its input; refuses anything above root's caps (`gateway.maxKeyPence`, `gateway.mintModels`, `gateway.maxKeySeconds`). Reads the gateway's admin token from its root-only file (mode 600), mints one key at the admin door on loopback, writes the key's id to a root-only file and the key **only** into the job's variables file. Prints `minted`; **never the key, and never to the helper** | No `gateway` in its config; a job it did not prepare for that user; a job already minted or already run; a token file that is not root's mode 600 |
| `stop <user> <job id>` | **Closes the job's key first,** if `mint` made one, and puts what it spent (`spent`, `requests`, `overshoots`) in its report; a key it cannot close makes the stop not verified. Then kills every process of the user, ends the user's launchd session, deletes the job's `home/`, then checks the four points (R4) within 10 s and prints a JSON report; exit 0 when verified, 3 when not | A user not on its list; a job it never prepared (no folder: "nothing to stop"; a folder without its owner note: refused); another user's job (checked against the owner note, even after `home/` is gone). The helper takes "nothing to stop" after a refused `prepare` as clean, since nothing was made or started |

**Its config** is fixed at `/etc/agnti-priv/config.json`; it and its folder must be owned by root and writable by no one else. Nothing on its command line or in its environment can point it elsewhere. Shape (invented values):

```json
{
  "workRoot": "/srv/agnti/work",
  "jobUsers": ["jobuser1", "jobuser2"],
  "runtimeDir": "/srv/agnti/sandbox-runtime",
  "runtimeCli": "/srv/agnti/sandbox-runtime/<the runtime's program, as packages/isolation names it>",
  "runtimeTreeSha256": "<treeHash of runtimeDir, recorded at install>",
  "node": "/opt/agnti-node/bin/node",
  "firewallAnchor": "agnti/jobs",
  "firewallRulesSha256": "<rulesHash of the anchor's rules, recorded at install>",
  "doors": { "gatewayPort": 4320, "searchPort": 8888 },
  "deny": ["/Users", "/srv/agnti", "/Volumes", "/private/tmp"],
  "readOnly": ["/srv/agnti/engines"],
  "sweepRoots": ["/Users", "/private/tmp", "/private/var/folders", "/srv/agnti"],
  "sweepPrune": ["/private/var/folders/<..>/<..>/0/<a folder macOS protects>"],
  "stopWithinMs": 10000,
  "gateway": {
    "adminUrl": "http://127.0.0.1:4321",
    "adminTokenPath": "/etc/agnti-priv/gateway-admin-token",
    "mintModels": ["<the local model's name at the gateway>"],
    "maxKeyPence": 0,
    "maxKeySeconds": 7200,
    "maxTokensPerRequest": 4096
  }
}
```

**`gateway`** is optional; without it `mint` is refused. Its door must be on `127.0.0.1` and never one of a job's two doors. The token file must be root's own, mode 600: the helper's user cannot read it. `check` proves the token works (a read of a key that cannot exist must answer 404, not 401).

**`sweepPrune`** lists folders, inside `sweepRoots`, that macOS keeps even root out of. Without it, one such folder makes `find` exit 1, so every stop fails and every job user is held. `find` is told to skip each one (`-path <folder> -prune`). The list is narrow by design:
- each entry is one named folder, strictly inside a sweep root; never a sweep root, never one that holds a sweep root or the jobs folder; no pattern characters;
- **`check` and every pass of `stop` (after the kill) look at each entry as root.** It is accepted only as one of three things, and `check` prints which, one line each before `ok`:
  - **present (protected):** a folder whose listing the system refuses to root;
  - **refused (EPERM or EACCES):** the system refuses root's `lstat` of it (macOS does this for some of its own folders) and its listing too; counted as present and protected. This holds for `sweepPrune` entries only: anywhere else (own folders, sweep roots, the jobs folder, `readOnly`) a refused `lstat` is a problem;
  - **missing:** nothing is there, so there is nothing to hide.
- Anything else is refused by `check` and makes a `stop` not verified: a folder root can list (such as `/private/tmp`), a link or a file, or a listing or `lstat` that fails for another reason (its error code is printed). A folder made at a missing entry's path is caught at the next pass.
- macOS's `find` reports an entry it cannot even `lstat` as an error, `-prune` or not. So `stop` accepts `find` exiting 1 only when every one of its error lines is exactly `find: <entry>: Operation not permitted` (or `Permission denied` for `EACCES`) for an entry found **refused** in that same pass; any other error line fails the stop. So a pruned folder is always one the sweep could not have looked inside anyway: pruning never hides a file the sweep would otherwise find.

**Installed** root-owned, with its files beside it (`priv/*.ts`), run by a root-owned Node, through a root-owned two-line wrapper at `/usr/local/sbin/agnti-priv` (`exec <root-owned node> <folder>/agnti-priv.ts "$@"`). The helper's config names it: `"privileged": ["/usr/bin/sudo", "-n", "/usr/local/sbin/agnti-priv"]`. **Not switched on** until Review has read it and Hardware's batch has proved it on the workshop machine.

## The door for the Record machine

The helper listens on a small HTTP endpoint that only the Record machine calls. Every request needs `Authorization: Bearer <token>`; the helper compares the sha256 of the token with its stored hash. The token lives in a file only the helper's user can read, and is never typed on a command line.

On the workshop machine, open the door with:

```
node apps/helper/src/serve.ts <config.json>
```

The config is JSON with these fields (invented example):

```json
{
  "host": "127.0.0.1",
  "port": 4318,
  "helperTokenPath": "/srv/agnti/helper-token",
  "runner": "dry"
}
```

- `host`: the address to listen on. `0.0.0.0` and `::` are refused.
- `port`: the port to listen on (0 picks a free port).
- `helperTokenPath`: the token file. It must be a regular file, owned by this user, with no group or other permission bits, holding 20 to 200 characters. Only its sha256 is kept in memory.
- `runner`: `"dry"` (steps and a verdict, nothing runs) or `"engine"`, the real runner below. Anything else exits 1.
- With `"engine"` only: `helper` (the helper's settings, `src/config.ts`), `engine` (`src/engine-config.ts`) and, optionally, `heldUsersPath` (job users whose stop was not verified are written there, so a restart keeps them out). The helper reads no gateway setting and no admin token: keys are `agnti-priv`'s (`mint`). The command exits 1 on any bad setting.

The command prints `helper door open at <url>` once, then per request only the method, path and status. It closes cleanly on SIGINT and SIGTERM.

| Route | Does |
|---|---|
| `POST /v1/jobs` | Starts a job from `{ manifest, prompt }`, and for research from files `files`: 1 to 10 of `{ name, text }` (plain names, 20,000 characters each, 40,000 in all); 400 on a bad manifest, prompt or files, 409 if the job id is known, 202 `{ jobId }` |
| `GET /v1/jobs/:id` | Returns `{ jobId, state, lastStep, startedAt, endedAt }` |
| `POST /v1/jobs/:id/stop` | Stops the job; the job ends as `stopped`, 202. When its stop could not be verified: 500 with what was left, and the same again each time it is asked |
| `POST /v1/jobs/:id/redirect` | Takes a new instruction `{ text }` (1 to 2000 characters, no control characters other than newline and tab) for a running job; 400 on bad text, 404 unknown job, 409 when the job is not running, 501 when the runner cannot take a new instruction, 202 |
| `GET /v1/jobs/:id/result` | Returns `{ verdict, reasons, output, pence }`, and `usage` `{ requests, overshoots, known }` from the engine runner; 409 while running |

## The engine runner (order R1)

`src/engine-runner.ts`. **Today it runs one kind of job: research from files the owner supplied** (stage 0's check 2, now through AGNTI). In order:

1. **Refuses before anything is made, minted or started:** no files or bad files; a job id the gateway would not take (8 to 64 characters); an engine or version this workshop does not run (`engine.adapter`, `engine.version`); **an engine program that is not a root-owned file no one else can write, or whose sha256 is not `engine.sha256`** (checked before every job); any network but the gateway door (no web, no search); a budget not in pence; none of the job's models offered here (`models`).
2. **The checks every job gets**, as above, and a free job user.
3. **`agnti-priv prepare`.** No key goes on its input.
4. **`agnti-priv mint`, a key for this job alone** (Review's J5): the job's budget, the first of its models offered here and no other, a life of the lease plus 2 minutes. `agnti-priv` checks each against root's caps, mints the key at the gateway's admin door as root, and writes it only into the job's root-only variables file (`AGNTI_GATEWAY_KEY`). It does not ask for tools, so on this key the gateway removes any the engine offers. **The helper never holds the admin token or the key.**
5. **`agnti-priv run`** starts the engine over ACP inside the sandbox (`packages/engines/src/launch.ts` builds the command). The engine reads the key from its own variable at run time; the key is never on a command line. The files go into the prompt (`packages/engines/src/files-research.ts`), so the engine needs no tool: its session is opened with every extension switched off and no outside tool server (`packages/engines/src/acp/client.ts`), its automatic session naming is off, and every permission it asks for is answered from an empty authority.
6. **Steps come back** as the engine reports them, plus the runner's own (key, sandbox ready, engine started, writing the answer, checked). **The engine's messages are untrusted:** at most 256 KB a message, 200 a second, 20,000 in all, an answer of 200,000 characters; past any limit the session is closed and the job fails. **Every permission it asks for is denied unless the manifest grants it** (strict: reading needs `authority.read`, and so on), and each denial is a step. **The lease:** the Record side renews it each time it asks after the job (`GET /v1/jobs/:id`); with no renewal for `renewWithinSeconds`, the job ends and is stopped. The time limit and `agnti-priv run`'s own limit still hold: the runner cancels the engine at the time limit, and `agnti-priv`'s lease, 15 seconds longer, ends anything still running. The owner's stop cancels the engine and returns only once the verified stop has run.
7. **Always:** the engine's input is closed, then **`agnti-priv stop`**, the verified stop, which **closes the key first** (no more spending) and reports what it spent. A user whose stop was not verified is held.
8. **The verdict, by plain software:** the answer must be JSON in the research result's shape, every source one of the supplied files, every quote found in the file it names. A source no claim cites needs the owner (failed, `needs you: …`). The run fails on a stop not verified, the time limit, an engine error, or a spend that could not be read back (then it counts as the whole budget).
9. **Returns** the answer as plain text, the reasons, `pence` (what the key spent, from `stop`'s report) and `usage`.

Evidence (`steps.txt`, the engine's error output, the stop report) is masked, including the job's key, before it is written to the job's `evidence/`. `frozen.txt` holds the sha256 of each supplied file, taken before the job started: the check uses that copy, never anything the job made.

**On start,** before its door opens, `serve.ts` stops every job a previous run left prepared (a job folder that still has `home/` or `work/`), through `agnti-priv stop`. A user whose stop is not verified is held. A left job whose owner note names no job user stops the start: a person must look.

**Not switched on** until Review has read it and Hardware's check on the workshop machine has shown: the engine runs inside the sandbox runtime as a job user, ACP passes through `sudo` and the sandbox runtime unchanged, the engine reaches the gateway through the sandbox's proxy, and its requests carry `max_tokens` (the gateway refuses them otherwise).

**The first job, from the Record machine:** `node apps/server/src/jobs/first-job.ts <folder of files> "<question>"`, with the server's helper link settings. Budget 0 pence, the gateway door only. It prints each step, the verdict, the spend and the answer, and exits 0 only when the job passed.

## Tests

- `npm test` runs the unit tests against a stand-in for macOS (`test/fake-mac.ts`).
- **On the workshop machine:** `node apps/helper/test/workshop/run.ts <private-config.json> <results-file>`. Its config also holds `testSudo`, the tester's own sudo for the checks around the jobs; the probe folder must be in `agnti-priv`'s `readOnly` list for the probe runs. Shape: `test/workshop/config.example.json` (invented values). Runs the R1 and R2 probe suite three times, R4's ten stops, the firewall backstop and the two refusals; prints `RESULT: PASS` or `RESULT: FAIL (n)`.
