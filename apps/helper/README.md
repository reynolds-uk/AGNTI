# apps/helper

The Workshop role: starts jobs inside the sandbox, keeps their leases, stops them and proves they stopped.

## A job, in order

1. **Checks, or refuse** (nothing is made or started if any fails): the manifest; the sandbox runtime is version 0.0.83 and its program matches the sha256 recorded at install; the packet filter is enabled and the job users' anchor holds rules; a free job user exists, is not root and is not an administrator.
2. **One job per job user.** A small pool; a user whose stop was not verified is held out until a person looks.
3. **Run** as the job user, inside the sandbox runtime, with settings built by `packages/isolation`, a short environment, and the lease as a hard time limit.
4. **Evidence** is masked before it is written.
5. **Verified stop**, always, even after a failure: kill every process of the job user, end the user's launchd session, delete the job's `home/`, then check all four points (no process, no socket, no file outside the job folder found by a privileged sweep, `home/` gone). A check that cannot run counts as **not** stopped. Must hold within 10 s.

## The privileged commands it needs

The helper runs these through `sudo -n`. The owner installs a sudo rule for exactly these, on the workshop machine only:

| Command | Why |
|---|---|
| `sudo -u <job user> /usr/bin/env -i … <node> <sandbox runtime> --settings … -c …` | Run the job |
| `/bin/mkdir -p`, `/usr/sbin/chown -R <job user>` under the work folder | Make `home/` and `work/` for the job user |
| `/sbin/pfctl -s info`, `/sbin/pfctl -a <anchor> -s rules` | The firewall check |
| `/usr/bin/pkill -KILL -U <uid>`, `/bin/launchctl bootout user/<uid>` | Stop |
| `/usr/bin/pgrep -U <uid> -l`, `/usr/sbin/lsof -nP -a -u <uid> -i`, `/usr/bin/find <sweep roots> -xdev -user <uid> …`, `/bin/test -e`, `/bin/rm -rf -- <job>/home` | Prove the stop |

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
| `GET /v1/jobs/:id/result` | Returns `{ verdict, reasons, output, pence }`; 409 while running |

## Tests

- `npm test` runs the unit tests against a stand-in for macOS (`test/fake-mac.ts`).
- **On the workshop machine:** `node apps/helper/test/workshop/run.ts <private-config.json> <results-file>`. Shape: `test/workshop/config.example.json` (invented values). Runs the R1 and R2 probe suite three times, R4's ten stops, the firewall backstop and the two refusals; prints `RESULT: PASS` or `RESULT: FAIL (n)`.
