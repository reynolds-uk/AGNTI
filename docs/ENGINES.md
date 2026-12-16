# How AGNTI runs an engine

An engine does the work of a job. This page explains how AGNTI starts it,
talks to it, keeps it within the job's authority, and stops it.

## What an engine is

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

## The result

When the work is done, the engine writes `work/RESULT.md`. AGNTI reads at
most 200 KB of this file and uses that text as the job's result. Anything
beyond that limit is not read.

## Stop

Redirect sends the engine a new prompt for the same job. Stop ends the work
in two steps: first AGNTI sends `session/cancel`, then the helper performs
its verified stop. The verified stop makes sure the process has really
ended and that no child process is left running.

## Adding an engine

To add an engine, add one row to the profiles table with its command and
protocol. Pin its version exactly, and add the tests that cover its start,
permissions, result and stop. An engine that speaks ACP uses the steps
above; an engine without ACP uses one-shot mode.
