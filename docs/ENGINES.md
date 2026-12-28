# How AGNTI runs an engine

## Status

The protocol client and permission rules are built and tested. No engine is run by AGNTI yet. Nothing here is switched on.
The sections below describe the design; each says what is built.

An engine does the work of a job. This page explains how AGNTI starts it,
talks to it, keeps it within the job's authority, and stops it.

## What an engine is (**Planned**)

An engine is a program that does a job's work, such as an engine that speaks
the Agent Client Protocol (ACP). AGNTI starts it inside the sandbox, as the
job user, with a capped key. The key can only do what the job allows.

AGNTI starts the engine for one job and stops it when the job ends. The
engine does not run as the service user and does not have its own key.

## How AGNTI talks to it

AGNTI talks to an ACP engine with JSON-RPC 2.0 over standard input and
standard output, one message per line. Both sides send only messages for
this protocol on these streams.

The messages are:

- `initialize`: start the conversation and agree on what each side can do.
- `session/new`: open a working session for the job in the sandbox.
- `session/prompt`: send the job's prompt to the engine.
- `session/update`: report progress, output and other changes.
- `session/request_permission`: ask AGNTI to approve or refuse an action.
- `session/cancel`: ask the engine to stop the current work.

## Permissions

The job's authority decides what the engine may do. When an engine asks for
permission, AGNTI checks the request against that authority and answers
either "allow once" or "reject". AGNTI never answers "always". Each request
is decided on its own, so one approval never widens what comes next.

## The fallback

Some engines do not speak ACP. For them AGNTI uses one-shot mode: it sends
one prompt to the command and waits for it to exit. One-shot mode has no
session and no live permission requests, so the sandbox and the job user
still limit what the engine can reach.

## The result (**Planned**)

When the work is done, the engine writes `work/RESULT.md`. AGNTI reads at
most 200 KB of this file and uses that text as the job's result. Anything
beyond that limit is not read.

## Stop (**Planned**)

Redirect sends the engine a new prompt for the same job. Stop ends the work
in two steps: first AGNTI sends `session/cancel`, then the helper performs
its verified stop. The verified stop makes sure the process has really
ended and that no child process is left running.

## Adding an engine

To add an engine, add one row to the profiles table with its adapter name,
its ACP command (or `null`), its one-shot command and its version command.
Pin its version exactly, and add the tests that cover its start,
permissions, result and stop. An engine that speaks ACP uses the steps
above; an engine without ACP uses one-shot mode.

## A build job, step by step

A build job gives an engine a change to make and then checks the result
with code, not with a model.

**What the engine is told.** The build prompt is assembled from the job's
title and goal, the list of files the job may change, the list of fixed
tests (when there are any), the Done-when commands, and the time limit in
whole minutes. It also tells the engine not to commit, push, install
anything or reach the internet, and ends with the instruction to write
`work/RESULT.md`. Any Markdown heading in the goal is indented so it does
not blend into the prompt's own headings.

**Fixed tests and how that is proved.** Before the engine starts, AGNTI
computes a SHA-256 fingerprint of each fixed test file. After the engine
finishes, it computes the fingerprints again and compares them. A fixed
test that was changed, removed or added is reported as a changed fixed
test and fails the job.

**Files and permissions.** The patch is read back after the run, and the
files it touched are compared with the job's May-touch list. Every touched
file outside that list is reported and fails the job.

**What the judge looks at.** The judge runs only when the engine did not
time out and did not go over budget. It checks: the engine did not time
out or go over budget, the engine changed at least one file, no file
outside May touch was changed, no fixed test changed, at least one
Done-when command was run, and each Done-when command exited 0 and did
not time out. The job passes only when there are no reasons to fail; every
reason is kept in the result. When the engine timed out or went over
budget, the Done-when commands are not run.

**What the report holds.** The build report is Markdown. It records the
verdict, the reasons why, the files the patch touched, the fixed tests,
the checks that ran, the cost and the time taken.

These build-job pieces exist as code with tests. Wiring the helper to run
a build job through them, including writing the report for a live job, is
**Planned**.

## A research job, step by step

Two paths are in the code. The one the helper's engine runner uses is described
in the [jobs page](site/src/content/docs/build/jobs.md): the engine is handed
words, from files the owner supplied or from pages the helper read on the web,
and it has no tools and no web. The one below was written first, for an engine
that would search for itself; nothing runs it, and nothing is planned to while
the first path does the work.

**What the engine is told.** The research prompt states the question, the
source limit, that each source must be quoted, and that the result must be
written as JSON in `work/RESULT.md`.

**How the result is checked.** The job first checks the engine verdict:
a timeout or an over-budget run fails immediately. It then reads the
result file; a missing file fails the job. The text must parse as JSON;
text that is not valid JSON fails the job. The parsed value is checked
against the research result shape; shape problems fail the job, and the
answer is kept when one can be read. For a well-formed result, plain
software fetches each source URL and checks the sources against the
fetched page text. Failures in that check fail the job; warnings do not
fail it but send the job to the "needs-you" verdict. Otherwise the job
passes with the answer.

The pieces of this older path exist as code with tests only.

Files: `packages/engines/src/acp/`, `packages/engines/src/build-job.ts`,
`packages/engines/src/build-prompt.ts`, `packages/engines/src/build-report.ts`,
`packages/engines/src/frozen.ts`, `packages/engines/src/index.ts`,
`packages/engines/src/judge.ts`, `packages/engines/src/profiles.ts`,
`packages/engines/src/redirect.ts`, `packages/engines/src/research-job.ts`,
`packages/engines/src/research-prompt.ts`, `packages/engines/src/result.ts`,
`packages/engines/src/touched.ts`.

<!-- checked against the code: 17th December -->
