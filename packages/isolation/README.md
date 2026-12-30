# packages/isolation

The settings of the sandbox round a job on a second computer. For macOS only, and not switched on: see [How AGNTI runs an agent](../../docs/ENGINES.md).

The sandbox is [sandbox-runtime](https://github.com/anthropics/sandbox-runtime), at version 0.0.83 and no other. `apps/helper` refuses a job when it finds another version. This package does not hold it: whoever sets the computer up installs it there.

| File | What it does |
|---|---|
| `src/settings.ts` | `buildSettings` makes the settings for one job, and `assertSafe` checks them |
| `src/environment.ts` | The words that start the job's program in the sandbox |
| `src/mask.ts` | `maskCredentials` hides what looks like a key or a password, before it is kept with a job |

What `assertSafe` holds: a job can't open a port of its own, reaches at most two addresses, both ports on `127.0.0.1`, and writes in one folder. `buildSettings` allows the gateway's port, or the gateway's and the search's, or none.

The sandbox leaves `127.0.0.1` out of its own proxy, so a program that goes there directly is refused. `wrappedCommand` clears that, so that it goes through the proxy too.

The walls for building software on one computer are not here but in `packages/engines/src/ai-door/walls.ts`.
