# Third-party software

AGNTI is built on other people's open-source work. This page lists every outside program and library the repository uses, the exact version it is pinned to, and its licence.

## The rules

1. **Nothing is used unless it is listed here.**
2. **Every entry is pinned** to an exact version or commit. No ranges, no "latest".
3. **The entry is added in the same commit that adds the dependency.**
4. **A pin moves only with a passing test run.** The old pin is kept in the history so it can be rolled back.

## Current list

The code has **no dependencies.** The only outside programs are the two steps the CI workflow uses, and Node itself.

| Name | Pinned version | Licence | Source | Used for | Used in |
|---|---|---|---|---|---|
| actions/checkout | v7.0.1, commit `3d3c42e5aac5ba805825da76410c181273ba90b1` | MIT | https://github.com/actions/checkout | Fetches the repository in CI | `.github/workflows/ci.yml` |
| actions/setup-node | v7.2.0, commit `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | MIT | https://github.com/actions/setup-node | Installs Node in CI | `.github/workflows/ci.yml` |
| Node.js | Newest 26.x in CI (exact version to be pinned from the first run); 22.18 or newer to develop | MIT | https://nodejs.org | Runs the checks, tests and build | Whole repository |

## What each column means

| Column | Meaning |
|---|---|
| **Name** | The program or library |
| **Pinned version** | The exact release or commit in use |
| **Licence** | Its licence, as stated in its own repository at that version |
| **Source** | Where it is published |
| **Used for** | What it does here, in a few words |
| **Used in** | The folder that depends on it |

AGNTI's own licence is in [`LICENSE`](../LICENSE). Its copyright notice is in [`NOTICE`](../NOTICE).
