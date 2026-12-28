# Security

## Status

AGNTI is in development. There is no packaged release; it is installed from the source.
No version is supported yet.

The boundaries below describe the design. Some of them are built: the sandbox settings, credential masking and the spending key store are in the code. This page will say when each one is tested.

## Reporting a problem

**Do not open a public issue for a security problem.**

Report it privately: open this repository's **Security** tab and choose **Report a vulnerability**.
Say what you found, how to reproduce it, and what it could let someone do.

AGNTI is run by one person and comes with no support.
You will get a reply, but there is no fixed response time.

Problems in a program AGNTI borrows belong to that program's own project.
They are listed in [THIRD-PARTY.md](THIRD-PARTY.md). If you are not sure, report it here.

## What is a boundary

AGNTI does not trust the agent. The operating system is the boundary.

| Boundary | What it is meant to stop |
|---|---|
| A separate user for jobs, which owns nothing | An agent reading the owner's files |
| A sandbox on files and network | Writing outside the job's folder; reaching anything except the local model gateway and the local search service |
| A firewall, on a Mac | Traffic the sandbox missed |
| A spending key per job, held outside the sandbox | Spending past the job's budget; using a model that was not allowed |
| A lease | A job running on after the program that started it has stopped |
| A verified stop | Processes that escape when a job is stopped |
| Checks run outside the agent | An agent passing its own work |
| Test files the agent cannot change | An agent editing the tests |
| No route from the machine that runs jobs to the machine that holds the record | A job reaching the owner's data, even if everything else fails |

<!-- FAULT: apps/gateway/src/keys.ts charges the actual cost on settle even above the hold, so a job can spend past its budget before the key closes. -->

Credential-shaped text is masked before it is written to the job's evidence.

## What is not a boundary

- **The agent.** Its instructions and promises are not a security control. Assume it will try anything its permissions allow.
- **Anything an agent reads,** including web pages and files. It is untrusted input.
- **Dependencies.** Every borrowed program is pinned. None is trusted.
- **Hosted models.** Anything sent to a hosted model leaves your machine.
- **The web reader.** It runs in the helper, outside the sandbox, and opens public `https` addresses only. A job that reads the web is given its question and nothing from the record.
- **Subscription plans.** The spending key cannot cap them. **Planned:** their use is shown beside the money.

## Known weak points

- **On one machine,** user separation and the firewall do the work a second machine would. That is weaker.
- **Desktop control** could do anything the signed-in user can. It is not in the first version.

<!-- checked against the code: 17th December -->
