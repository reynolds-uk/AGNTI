# packages/isolation

Isolation adapters: run a process tree under limits, stop it, and prove it stopped.

## macOS: the pinned sandbox runtime

- **Pinned at exactly 0.0.83** (`SANDBOX_RUNTIME_VERSION`). It is pre-1.0: any upgrade re-runs the isolation tests (R1, R2) before use.
- **Settings are built by code** (`buildSettings`), in the runtime's own format, and checked by `assertSafe` before every write:
  - `allowLocalBinding` is always `false`; a settings object without it, or with it on, is refused.
  - The only network doors are the gateway port and the search port, on `127.0.0.1`. A job with `network: "none"` gets none.
  - The job writes one folder: its own.
- **Loopback goes through the runtime's proxy.** The runtime puts loopback in `NO_PROXY`; `wrappedCommand` clears it inside the sandbox, so every client sends loopback through the proxy.
- **Evidence is masked** (`maskCredentials`): URL user and password, bearer tokens, job keys, secret-named values, long opaque strings.

`linux`: planned.

<!-- checked against the code: 17th December -->
