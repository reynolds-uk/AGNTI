---
title: Connect another factory
description: How to add a second factory to the Record machine, one folder with an inbox, changes and a status file.
sidebar:
  order: 7
---

A factory is one folder that holds the parts of [the factory contract](/build/factory-contract/): task files in `inbox/`, the status file `factory-status.json`, changes out in `changes/` (`<task>.diff` and `order.txt`), and the marks file `review-marks.json` kept in the inbox. The Record server reads the status file, writes tasks and marks into the inbox, and reads changes. It never runs factory code and never connects to the factory over the network.

## On one machine with the reference factory

1. Choose an absolute path for the factories folder on the Record machine and make it. Only whoever runs the server should be able to write there: anyone who can make a folder there adds a factory to the list.

   ```
   mkdir -p <factories folder>
   ```

2. Make one folder inside it for the new factory. Its name is its factory name: small letters, digits and hyphens, at most 41 characters, not starting with a hyphen. Inside it make `inbox/` and `changes/`. Also make `tasks/` if you will use `tools/factory-reference.mjs`, which reads task files from `tasks/`.

   ```
   mkdir -p <factories folder>/desk-two/inbox <factories folder>/desk-two/changes <factories folder>/desk-two/tasks
   ```

   The inbox must be a real folder, not a link, owned by the server's user. Links, files and folders with any other kind of name in the factories folder are passed over. At most 20 factories are listed, in name order; `more` counts the rest.

3. Set `AGNTI_FACTORIES` in the Record service's environment file to the absolute path of the factories folder, then restart the Record service. The setting cannot be changed in the app. If `AGNTI_FACTORY_FILE`, `AGNTI_FACTORY_INBOX` or `AGNTI_FACTORY_CHANGES` is also set, that factory is named `factory` and is first in the list; a folder named `factory` in the factories folder gives way to it.

4. Put a task file in `tasks/` and run the reference factory on it. A task written through `POST /api/factory/tasks?factory=desk-two` lands in `inbox/`; copy the `TA-...md` file into `tasks/` first because the reference factory reads `tasks/`. Give it a git repository and a command to run:

   ```
   node tools/factory-reference.mjs --dir <factories folder>/desk-two --repo <path to a git repository> --run '<command>'
   ```

   For each waiting task it makes a temporary clone of the repository under the system temp folder, runs the command there, and removes the clone. When the command exits 0 and changes something, it writes `changes/<task>.diff`, adds the task to `changes/order.txt`, and rewrites `factory-status.json`. It also writes `factory-status.json` when there are no waiting tasks. [A reference factory](/build/factory-contract/#a-reference-factory) describes what it does.

5. Check the factory folder with the conformance tool, first alone and then across the whole factories folder:

   ```
   node tools/factory-conformance.mjs --dir <factories folder>/desk-two
   node tools/factory-conformance.mjs --all <factories folder>
   ```

   `--dir` prints one line per rule and ends with `Conforms to contract 1` or `Does not conform to contract 1: ...`, exiting 1 on a fault. `--all` checks each real factory folder in name order under its own `== name ==` heading, notes links, files, badly named folders and folders beyond the twentieth that the server passes over, ends with `Factories checked: <n> sound, <m> with faults`, and exits 1 if any has a fault. Add `--json` to either for the same as data. `--all` never follows a link, and both only read.

6. Sign in and open `GET /api/factories`. It answers `{ "factories": [...], "more": 0, "problem": null }`: one item per factory with its `name` and `on`; when `on` is true it has either `loop`, `updatedAt`, `running`, `waiting` and `needsYou`, or `problem` when its status file cannot be read. A factory folder without `factory-status.json` is still listed and has a problem. `problem` at the top says why the factories folder itself could not be used. Every factory route takes `?factory=<name>`, for example `GET /api/factory?factory=desk-two`; a name that is not listed answers 404, "no such factory", and with no name a route speaks to the first factory.

## In the app

With two or more factories, a picker sits under the **Factory** sheet's title showing the chosen factory's name and its one plain line. Choosing it opens a list labelled **Factories** with each factory's name and line and a tick on the chosen one. Choosing a factory remembers it on this device, and the sheet shows that factory's status, tasks, changes and marks. When the list leaves factories out, a quiet line under it says **1 more factory.** or **3 more factories.**

The command palette has a **Factory: <name>** command for each factory, up to eight, with that factory's one plain line; choosing one opens `/factory` on that factory. On Today, the **Factory** row speaks for every factory: it names the one that needs you, has stopped or needs a look, and choosing it opens `/factory` on that factory. [Factory](/use/factory/) describes the screen.

## Phone notices

Every connected factory is watched, including one added to the factories folder while the server runs: it is watched from its next reading, with no restart.

A notice names a kind only: **The factory has run out of work** or **The factory needs you**. It never names which factory, a task or a count, and a tap opens the Factory, where the person sees which one. The same news from two factories at one reading makes one notice. A factory's first reading after it appears, or after the server starts, is a starting point: old news is not repeated. Quiet hours and the one switch in Settings, **When the factory needs you**, apply to every factory alike.

## When the factory is on another machine

AGNTI sends nothing over the network. The desk or a person copies the files between machines:

- Task files written by the server land in the factory's `inbox/` on the Record machine. Copy them to the other machine for the factory to read (the reference factory reads `tasks/`).
- Copy the factory's `factory-status.json` back into its folder on the Record machine, and copy its `changes/` folder (`<task>.diff` files and `order.txt`) back so the server can show the changes and read them for review.
- Copy `review-marks.json` from the inbox to the factory side if the factory reads marks.

The server reads the folder names in the factories folder on each request and never writes there except for task files and `review-marks.json` inside a factory's own `inbox/`. The shapes and limits are on [The factory contract](/build/factory-contract/) and [Configuration](/run/configuration/).

## Not yet

- **Pass or hold fields.** Any pass or hold field in the status file itself is dropped; the only marker there is `waiting[].closed`, which the desk tool sets from the changed paths.
- **Applying changes.** AGNTI does not apply `<task>.diff` files or edit task files; a person applies them in chain order.
- **Contacting the factory.** Nothing is sent over the network; files are copied by the desk or a person.

*Checked against the code on the 27th of December 2026.*
