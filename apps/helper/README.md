# apps/helper

Runs jobs on a second computer, a Mac: it starts each one in a sandbox, stops it, and checks that it has stopped. **Built and not switched on.** Two jobs have run, with a person watching. [How AGNTI runs an agent](../../docs/ENGINES.md) has the short version.

In the code this computer is still called the *workshop*, and the computer with the notes the *Record machine*. Those are old names.

It does one kind of job: research from files the owner chose, or from web pages when that is switched on. It refuses any other.

## A job, in order

`src/engine-runner.ts`:

1. **It refuses before anything is made** when the job is not one it does, or names another engine, version or model than this computer has; when the budget is not in pence; or when the engine's program is not root's own file, can be written by others, or does not match the sha256 recorded for it.
2. **It checks the computer:** the sandbox runtime is version 0.0.83 and its program matches the recorded sha256; the firewall is on with exactly the recorded rules; and a job user is free, who exists and is neither root nor an administrator. One job has one job user.
3. **`agnti-priv prepare`** makes the job's folders and writes the sandbox settings, which it checks for itself.
4. **`agnti-priv mint`** makes a key at the gateway for this job, with its budget, one model and a life of the job's time limit plus 2 minutes. The key goes into a file only root can read. The helper never holds it, nor the gateway's token.
5. **`agnti-priv run`** starts the engine as the job user, in the sandbox. The engine and the helper talk over its input and output, in the Agent Client Protocol. The session is opened with no outside tool server and no extension.
6. **For a job from the web** the engine first gives search phrases, having seen only the question. The helper searches and reads the pages itself (`src/web.ts`), outside the sandbox: https only, public addresses only, at most three redirects. The engine never reaches the web.
7. **The engine writes its answer** from the words it is handed. Its messages are limited: 256 KB each, 200 in a second, 20,000 in all, and 200,000 characters of answer. Every permission it asks for is refused, and each refusal is a step the owner can see.
8. **Plain software checks the answer** (`packages/engines/src/files-research.ts`): its shape, each quote in the file it names, and each figure. The engine gets one chance to put it right. If at least half of its points hold, those are kept and the answer says what was left out.
9. **`agnti-priv stop`** runs whatever happened, and closes the key first. The job fails when the stop could not be verified, or when what it spent could not be read back; then the whole budget counts as spent.

**The job ends early** at its time limit, when the owner stops it, or when the server has not asked after it for `renewWithinSeconds`. `agnti-priv` has a limit of its own, 15 seconds longer.

**What is kept** goes into the job's `evidence/`: the steps, the engine's error output and the stop report, with whatever looks like a key or a password masked; a sha256 of each file; and for a job from the web the parts of the pages that were used, as they were.

**When the helper starts** it first stops every job that a run before it left behind.

## agnti-priv: the only thing the helper may run as root

The helper runs one program through `sudo`, `agnti-priv` (`priv/`). It is made to be the only one that the helper's user may run as root, by a sudo rule that whoever sets it up writes.

| Command | What it does | What it refuses |
|---|---|---|
| `check` | Checks the sandbox runtime against the hash recorded at install, the Node that runs jobs, the firewall, the folders in `sweepPrune`, and that the gateway takes its token | Any difference |
| `firewall-check` | The part about the firewall | The same |
| `prepare <user> <job>` | Reads `{ settings, env }` on its input. Makes the job's folder, `evidence/`, `home/` and `work/`, and writes the settings and the variables | A user not on its list, a job that has a folder already, settings that allow more than its config does, and any variable whose name does not start with `AGNTI_` |
| `mint <user> <job>` | Reads `{ budgetPence, model, seconds }`. Makes one key and writes it only into the job's variables. Prints `minted` | Anything over the limits in its config, and a job that has a key or has run |
| `run <user> <job> <seconds> -- <program> [args]` | Reads the variables, removes their file, and runs the program as the job user in the sandbox. When the time is up it ends every process of that user, and exits 124 | A job that was not prepared for that user, and a program that is not a full path |
| `stop <user> <job>` | Closes the key. Ends every process of the user, deletes `home/` and `work/`, then checks four things: no process, no network connection, no file outside the job's folder, and both folders gone. Prints a report, and exits 0 when all is so and 3 when not | A job it did not prepare, and another user's job |

A check that can't be run counts as **not** stopped. A job user whose stop was not verified gets no more jobs until a person has looked.

**Its config** is `/etc/agnti-priv/config.json`. The file and its folder must be root's, and nobody else's to write. Nothing on the command line points it elsewhere. With invented values:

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

- **`gateway`** can be left out, and then `mint` is refused. Its token file must be root's, with mode 600.
- **`sweepRoots`** are searched for files that the job user left. The user's own macOS folders are passed over, as entries only, and only while each is a real folder of that user that nobody else can write in. What is in them still counts.
- **`sweepPrune`** names folders that macOS keeps even root out of, because one of them would make every search fail. An entry is taken only while root itself can't list it, or while nothing is there, so it can never hide a file that the search would have found. `core.ts` has the exact rule.

It is made to be installed as root's own, with the files of `priv/` beside it, and started by a small script at `/usr/local/sbin/agnti-priv`. That is why nothing in `priv/` imports from outside that folder.

## The door to the helper

The server on the other computer calls the helper; the helper never calls back. Each request needs `Authorization: Bearer <token>`.

```
node apps/helper/src/serve.ts <config.json>
```

```json
{
  "host": "127.0.0.1",
  "port": 4318,
  "helperTokenPath": "/srv/agnti/helper-token",
  "runner": "dry"
}
```

- `host` is the address to listen on. `0.0.0.0` and `::` are refused.
- `helperTokenPath` is a file of this user's own that nobody else can read, with 20 to 200 characters.
- `runner` is `"dry"`, which goes through the steps and runs nothing, or `"engine"`. The second also needs `helper` (`src/config.ts`) and `engine` (`src/engine-config.ts`). `engine.web` must be `true` for jobs from the web. `heldUsersPath` keeps the users who get no more jobs over a restart.

| Route | What it does |
|---|---|
| `POST /v1/jobs` | Starts a job from `{ manifest, prompt }`, with either `files`, 1 to 10 of `{ name, text }` with 20,000 characters each and 40,000 in all, or `web: true` |
| `GET /v1/jobs/<id>` | Says how it goes, and lets it go on: see `renewWithinSeconds` |
| `POST /v1/jobs/<id>/stop` | Stops it. 500, with what was left, when the stop could not be verified |
| `POST /v1/jobs/<id>/redirect` | Takes a new instruction. Only the dry runner can: the real one answers 501 |
| `GET /v1/jobs/<id>/result` | The verdict, the reasons, the answer and what it spent. 409 while it runs |

Jobs are kept in memory, so a restart forgets them.

## Send one job by hand

On the computer with the notes, with the settings for the helper that `deploy/record/record.env.example` names:

```
node apps/server/src/jobs/first-job.ts <folder of files> "<question>"
```

Its budget is 0 pence. It prints each step, the verdict and the answer, and exits 0 only when the job passed.

## Tests

`npm test` runs the tests here against a stand-in for macOS (`test/fake-mac.ts`). `test/workshop/run.ts` tries the walls themselves, on a Mac that is set up for jobs, and is not part of `npm test`. Its config has the shape of `test/workshop/config.example.json`.
