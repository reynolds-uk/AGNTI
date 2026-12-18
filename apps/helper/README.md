# apps/helper

The Workshop role: starts jobs inside the sandbox, keeps their leases, stops them and proves they stopped.

## A job, in order

1. **Checks, or refuse** (nothing is made or started if any fails): the manifest; the sandbox runtime is version 0.0.83 and its program matches the sha256 recorded at install; `agnti-priv firewall-check` (the packet filter is enabled and the job users' anchor holds exactly the recorded rules); a free job user exists, is not root and is not an administrator. `agnti-priv` checks the runtime's whole tree again before it prepares or runs anything.
2. **One job per job user.** A small pool; a user whose stop was not verified is held out until a person looks.
3. **Run**, through `agnti-priv prepare` then `run`: as the job user, inside the sandbox runtime, with settings built by `packages/isolation` and checked again by `agnti-priv`, a short environment (the gateway key goes in on `prepare`'s input, never on a command line), started in the job's own `work/`, and the lease as a hard time limit.
4. **Evidence** is masked before it is written.
5. **Verified stop**, always, even after a failure, done by `agnti-priv stop`: kill every process of the job user, end the user's launchd session, delete the job's `home/` and `work/`, then check all four points (no process, no socket, no file outside the job folder found by a privileged sweep, `home/` and `work/` gone). The sweep passes over exactly four folders of the job user's own, as entries only: its macOS per-user folder (worked out by running `getconf DARWIN_USER_DIR` as that user) and that folder's `0`, `T` and `C`. Each must be a real folder, not a link, owned by that user, with no group or other write and no setuid or setgid bit, with the per-user folder's parent owned by root, checked after the kill on every pass; otherwise the stop is not verified. Anything inside them still counts. A stop that finds files reports how many, and the first three. Nothing reads a job's `work/` after the job; keeping a result is a separate step. A check that cannot run counts as **not** stopped, and so does a report the helper cannot read. Must hold within 10 s.

## agnti-priv: the only thing the helper may run as root

The helper never runs a command through `sudo` itself. It calls **one** program, `agnti-priv` (`priv/`). The sudo rule lets the helper's user run `/usr/local/sbin/agnti-priv` as root, with no password, and **nothing else**; `sudo -l` for that user shows one line.

| Verb | Does | Refuses |
|---|---|---|
| `check` | The sandbox runtime matches the tree hash recorded at install and is root-owned throughout; the Node that runs jobs is a root-owned file; the firewall is on and the job users' anchor holds exactly the recorded rules | Any difference |
| `firewall-check` | The firewall part of `check` | As above |
| `prepare <user> <job id>` | Reads `{ settings, env }` on its input. Checks the settings against its own config (only the two doors on loopback, no local binding, the job's own folder the only writable one, reads only the job and the tools named in its config, every denied folder kept). Makes the job's folder (root's), `evidence/` (the helper's), `home/` and `work/` (the job user's, mode 700); writes a note of whose job it is first (root's), then the settings (root's), and the variables to a root-only file (mode 600). **Only `AGNTI_` variables are accepted:** a job's variables reach the sandbox runtime's own Node, which is not sandboxed, so `NODE_OPTIONS` and the like must never get through | A user not on its list, root or an administrator, a bad job id, a job that already has a folder, bad settings, any variable whose name does not start `AGNTI_` |
| `run <user> <job id> <lease s> -- <program> [args]` | Checks again, reads the variables **once and removes the file**, then runs the program as the job user inside the pinned sandbox runtime, for at most the lease. **The job's input and output are `run`'s own**, so an engine that speaks ACP talks to the helper through them; the helper sends nothing on them otherwise. Exit 124 when the lease runs out | A job it did not prepare for that user, a bad lease, a program that is not an absolute path |
| `stop <user> <job id>` | Kills every process of the user, ends the user's launchd session, deletes the job's `home/`, then checks the four points (R4) within 10 s and prints a JSON report; exit 0 when verified, 3 when not | A user not on its list; a job it never prepared (no folder: "nothing to stop"; a folder without its owner note: refused); another user's job (checked against the owner note, even after `home/` is gone). The helper takes "nothing to stop" after a refused `prepare` as clean, since nothing was made or started |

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
  "stopWithinMs": 10000
}
```

**`sweepPrune`** lists folders, inside `sweepRoots`, that macOS keeps even root out of. Without it, one such folder makes `find` exit 1, so every stop fails and every job user is held. `find` is told to skip each one (`-path <folder> -prune`). The list is narrow by design:
- each entry is one named folder, strictly inside a sweep root; never a sweep root, never one that holds a sweep root or the jobs folder; no pattern characters;
- **`check` and every pass of `stop` (after the kill) list each folder as root and accept it only if the system refuses that listing.** A folder root can list (such as `/private/tmp`), a missing folder or a link is refused by `check`, and makes a `stop` not verified. So a pruned folder is always one the sweep could not have looked inside anyway: pruning never hides a file the sweep would otherwise find.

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
- `runner`: only `"dry"` is accepted for now. The runner is dry until Review passes the engine runner; any other value exits 1 with a message saying real engines come after Review.

The command prints `helper door open at <url>` once, then per request only the method, path and status. It closes cleanly on SIGINT and SIGTERM.

| Route | Does |
|---|---|
| `POST /v1/jobs` | Starts a job from `{ manifest, prompt }`; 400 on a bad manifest or prompt, 409 if the job id is known, 202 `{ jobId }` |
| `GET /v1/jobs/:id` | Returns `{ jobId, state, lastStep, startedAt, endedAt }` |
| `POST /v1/jobs/:id/stop` | Stops the job; the job ends as `stopped`, 202 |
| `POST /v1/jobs/:id/redirect` | Takes a new instruction `{ text }` (1 to 2000 characters, no control characters other than newline and tab) for a running job; 400 on bad text, 404 unknown job, 409 when the job is not running, 501 when the runner cannot take a new instruction, 202 |
| `GET /v1/jobs/:id/result` | Returns `{ verdict, reasons, output, pence }`; 409 while running |

## Tests

- `npm test` runs the unit tests against a stand-in for macOS (`test/fake-mac.ts`).
- **On the workshop machine:** `node apps/helper/test/workshop/run.ts <private-config.json> <results-file>`. Its config also holds `testSudo`, the tester's own sudo for the checks around the jobs; the probe folder must be in `agnti-priv`'s `readOnly` list for the probe runs. Shape: `test/workshop/config.example.json` (invented values). Runs the R1 and R2 probe suite three times, R4's ten stops, the firewall backstop and the two refusals; prints `RESULT: PASS` or `RESULT: FAIL (n)`.
