---
title: What works today
description: What a person can do today in AGNTI, journey by journey, and what is not switched on yet.
sidebar:
  order: 7
---

AGNTI is in development. This page says what a person can do today, one journey at a time, as the journey tests and the use pages show it. Each thing names the test or page that shows it. Under each journey, **Not yet** lists what it does not do. Jobs on a real engine are under **Not yet**: no test runs one.

## Remember

- **Keep what you said.** In Chat, choose a kind (**Note**, **Decision**, **Fact** or **Promise**) and press **Keep**. The item is saved at once with origin `said` and the source **Said in AGNTI**. **Undo** within five minutes keeps the item and marks it taken back; an item is never deleted. Shown by `apps/server/test/journey-remember.test.ts` and [Using the Record](/use/record/).
- **Find it again.** Search treats what you type as plain words: exact matches come newest first, then full-text matches, case and accents match both ways, and two words narrow the results. An undone or superseded item is kept but is not found as current. Confidential items are left out of ordinary search, context, briefs, notices and exports unless asked, and the signed-in owner can still open one by its number. Shown by `apps/server/test/journey-search.test.ts`, `apps/server/test/journey-confidential.test.ts`, and [Using the Record](/use/record/).
- **Keep projects apart.** Make a **Work** or **Personal** project with a unique name of 1 to 80 characters after trimming. See its counts and current items newest first with their sources, and search within one project through the search address. Shown by `apps/server/test/journey-projects.test.ts` and [Using Projects](/use/projects/).
- **Bring your notes in.** Load a knowledge pack or a folder of Markdown notes with a command on the Record machine. Check the pack first, load it into the record, and run it again to skip unchanged files; hidden folders are left out, and each item keeps its file and line as its source. Shown by `apps/server/test/journey-notes-folder.test.ts`, `apps/server/test/journey-pack.test.ts`, [Knowledge packs](/use/packs/) and [Bringing in a folder of notes](/run/notes-folder-import/).
- **Take the record out and put it back.** Back up the record with a checked copy, restore it into an empty folder, and export a project as a pack or the whole record as Markdown pages and `record.json`. Restore refuses a changed backup or a record still open and keeps the old record renamed. Confidential items are left out of exports unless asked. Shown by `apps/server/test/journey-restore.test.ts`, `apps/server/test/journey-round-trip.test.ts`, [Backups](/run/backups/), [Restore](/run/restore/) and [Taking everything out](/run/export/).

### Not yet

- Replacing or superseding an item from the screens is **Planned**. Today only the record store supersedes an item, and there is no screen or server change route for it. See [Using the Record](/use/record/).
- Choosing a project while keeping an item in Chat is **Planned**; the record address accepts a project but the Chat screen does not offer it. See [Using the Record](/use/record/).
- Loading a pack from a screen or over the network, and reloading a pack folder automatically, are **Planned**. The command on the Record machine is the only loader. See [Knowledge packs](/use/packs/).
- Limiting the search sheet to one project is **Planned**; the search address accepts a project but the screen does not ask for one. See [Using the Record](/use/record/).

## Ask

- **Ask your record a question.** When `AGNTI_MODEL` names a model on the same machine and the chat settings are valid, leave the kind unset and press **Ask**. The server chooses notes that bear on the question within a word budget, leaves out taken-back, superseded and confidential items, sends them with the question to the local model, and streams the answer. The question and answer are not kept in the record. Shown by `apps/server/test/journey-ask.test.ts`, [Using Chat](/use/chat/) and [Finding notes for a question](/use/finding-notes/).
- **See where an answer came from.** An answer cites its sources with numbered tags and lists the sources it actually used. A number outside the notes offered is never used or shown, a question with no matching notes sends none, and a model that is unreachable, too slow or gives nonsense shows a plain error and saves nothing. Shown by `apps/server/test/journey-ask.test.ts` and [Using Chat](/use/chat/).
- **Copy an answer and keep the conversation on this device.** Copy an answer as plain text with its sources. Chat keeps the conversation in this browser (the last 50 entries), clears it with **New conversation** or sign-out, and offers up to four questions built from the record without a model. Shown by [Using Chat](/use/chat/).
- **Say an answer was wrong, or keep a note.** **This was wrong** keeps a short feedback note with the start of your question for the miss list, up to 100 notes a day. Choosing a kind in Chat keeps what you typed in the record with **Undo** for five minutes. Shown by [Using Chat](/use/chat/) and [The miss list](/run/miss-list/).

### Not yet

- Paid and remote models are **Planned**. Chat reaches only a model whose address is on the same machine; models on other machines, paid routing through the gateway, and subscription use shown beside the money are **Planned**. See [Using Chat](/use/chat/) and [Models and providers](/run/models/).
- Choosing a model for each question is **Planned**. See [Using Chat](/use/chat/).
- The helper, sandbox and gateway that job models will use are built but not switched on yet. See [Running AGNTI: the three roles](/run/roles/).

## Delegate

- **Start a job.** On Work, or through `POST /api/jobs`, give a title, a lane (**Research** or **Build**), what to do and a budget in whole pence from 0 to 5000. The record keeps every job; at most 20 may wait at once. A budget of £0 queues the job; a budget above £0 moves it to **Needs you**. Shown by `apps/server/test/journey-delegate.test.ts`, `apps/server/test/journey-approve.test.ts` and [Using Work](/use/work/).
- **Answer a spend request.** A job with a budget above £0 asks for one spend approval for its whole budget, which expires after 24 hours. Approving releases the job back to the queue; declining stops it as **Not approved**. An unanswered request expires and stops the job as **Not approved in time**, with nothing spent. Shown by `apps/server/test/journey-approve.test.ts`, `apps/server/test/journey-control-review.test.ts` and [Approvals](/use/approvals/).
- **Put work on a schedule.** A schedule takes a title, lane, ask, budget and a rule (`daily HH:MM`, `weekdays HH:MM` or `every Nh`). A due schedule starts a job with its settings; a budget above £0 still waits for your yes. Pause, resume or end a schedule; ended schedules stay in the record, listed apart. Shown by `apps/server/test/journey-schedules-rules.test.ts` and [Schedules](/use/schedules/).
- **Set model rules.** A model rules file names which model jobs use, one sentence per line. The first matching rule wins among the allowed models; changing a rule and restarting changes the pick. A line that is not a rule is reported with its line and reason, and the server keeps running with rules off. Shown by `apps/server/test/journey-schedules-rules.test.ts`, [Models and providers](/run/models/) and [Rules and workers](/use/settings/).
- **Get a phone notice.** With `AGNTI_PUSH_URL` set, a job waiting for your yes, a job that finished and a job that failed each send one fixed notice saying **Open AGNTI to see it.** They carry no job title, ask, result, money or record text, and none is sent when push is off or the caller is signed out. Shown by `apps/server/test/journey-notices.test.ts` and [Rules and workers](/use/settings/).

### Not yet

- Running jobs on a real engine is **Not yet**. The Workshop helper, its engine runner, the sandbox and the gateway are built and tested against stand-ins, not switched on; the helper's privileged steps are under review, and no test runs a real engine. One built adapter covers research from files the owner supplied and is also not switched on; other engines and build jobs are **Planned**. With the helper link off, queued jobs stay in the record. Shown by [The helper link](/run/helper-link/), [Running AGNTI: the three roles](/run/roles/) and [Models and providers](/run/models/).
- Sending a job to a named worker is **Planned**; a job has no worker field yet. The two-worker journey test is written and skipped. See `apps/server/test/journey-two-workers.test.ts` and [Workers](/run/workers/).
- A monthly spending ceiling is **Planned** and not switched on; the running server starts jobs and schedules without one. See [Approvals](/use/approvals/).
- The morning brief's phone notice is **Planned**; nothing sends one yet. See [Rules and workers](/use/settings/).

## Build

- **Make a project for the work.** A **Work** or **Personal** project keeps its counts and current items apart, and a loaded pack that names a project joins or creates it. Shown by `apps/server/test/journey-projects.test.ts` and [Using Projects](/use/projects/).
- **Start work in the Build lane.** Work and schedules accept **Build** as the kind of work, with a title, ask and budget in the same range as a research job; a budget above £0 still asks for your yes first. Shown by `apps/server/test/journey-schedules-rules.test.ts`, [Using Work](/use/work/) and [Schedules](/use/schedules/).
- **See what the factory is building.** When `AGNTI_FACTORY_FILE` names a valid status file on the Record machine, the account sheet shows **Being built**: the loop state, today's passed and failed counts, and tasks grouped by state. A missing or bad file is reported plainly, and the entry is absent when the setting is unset. Shown by [Being built](/use/factory/), [The factory status file](/run/factory-file/) and `apps/server/test/journey-first-run.test.ts`.

### Not yet

- Running a build job is **Not yet**. The build helpers, build spec check and build report are unit-tested against a stand-in in `packages/engines/test/journey-build.test.ts`, but no real engine runs a build job, no screen or command runs one, and build jobs are **Planned** and not switched on. See [Models and providers](/run/models/) and [Architecture](/build/architecture/).
- A separate build worker cannot take a job by name yet; sending a job to a named worker is **Planned**. See `apps/server/test/journey-two-workers.test.ts` and [Workers](/run/workers/).
- The gateway and its per-job spending keys are built but not switched on, so a build job cannot spend through it yet. See [Gateway and spending caps](/run/gateway/).

## Control

- **Answer a spend request once.** A second answer is refused, and a request that expires or is declined spends nothing. The approved amount is the job's whole budget and spending stays within it. Shown by `apps/server/test/journey-control-review.test.ts` and [Approvals](/use/approvals/).
- **Stop a job.** A queued, running or waiting job can be stopped. A running job stops part-way, what it already spent stays spent, and its recorded steps stay in the record. Shown by `apps/server/test/journey-control-review.test.ts` and [Using Work](/use/work/).
- **Redirect a running job.** Send a new instruction of 1 to 2000 characters to a running job; the server wraps it with the job's last step and sends it through the helper link. An empty instruction is refused, a job that is not running is refused, and with the link off the request says so. Shown by `apps/server/test/jobs-redirect-api.test.ts` and [Using Work](/use/work/).
- **Sign in and end a session.** Sign in with the code from `sign-in-code.txt`. A session lasts 12 hours from sign-in and using it does not extend it; **Sign out** ends only that device's session. Five tries a minute are allowed, every other `/api/` route refuses a caller with no session, and a change from an origin not on the allowed list is refused. The sign-in code never appears in a reply, header or server log. Shown by `apps/server/test/journey-sign-in.test.ts` and [Signing in](/use/sign-in/).
- **Set up the device's own sign-in for approvals.** Add up to 10 Face ID or Touch ID set-ups from the account sheet, then **Approve** asks for it when the browser can use it and records the answer as a passkey; otherwise the answer uses your signed-in session. Shown by [Signing in](/use/sign-in/), [Approvals](/use/approvals/) and [Rules and workers](/use/settings/).

### Not yet

- Stopping or redirecting a job on a real Workshop engine is **Not yet**, because the helper, sandbox and engine runner are built and tested against stand-ins and not switched on. The stop and redirect tests use a stand-in helper door. See [The helper link](/run/helper-link/) and [Running AGNTI: the three roles](/run/roles/).
- A monthly spending ceiling is **Planned** and not checked by the running server. See [Approvals](/use/approvals/).
- Per-phone registration, quiet hours and a notices-off setting are **Planned**. Phone notices carry fixed words and no address of a screen to open. See [Rules and workers](/use/settings/).
- There is no **Sign out everywhere** button or route. To end every session, stop the server and remove `sessions.json` from the data folder. See [Signing in](/use/sign-in/).
- Opening Work on its **Needs you** filter when you select an approval line in Today is not switched on; Work opens on **Running**. See [Today](/use/today/).

## Review

- **Read how a job finished.** A finished job's detail shows its state (**Passed**, **Failed** or **Stopped**), its steps in order with times, its verdict and every reason, what it spent out of its budget in whole pence, and its approval line. A signed-out caller cannot read it. Shown by `apps/server/test/journey-control-review.test.ts` and [Using Work](/use/work/).
- **Read an item's history.** An item's history returns every version oldest first, including superseded and taken-back items; the old item's end is the new item's start, and neither is deleted or shown as current in ordinary search. Shown by `apps/server/test/journey-remember.test.ts` and [Using the Record](/use/record/).
- **Export what the record holds.** Write a project out as a pack folder, or the whole record as Markdown pages and `record.json`, or one note per item. A pack keeps current items' text and kind when read back but not their original date, origin or named source. Confidential items are left out unless asked. Shown by `apps/server/test/journey-round-trip.test.ts`, [Taking everything out](/run/export/) and [Knowledge packs](/use/packs/).
- **Back up and restore the record.** The backup command writes a checked, owner-only copy and a marker the System screen can show. The restore command checks the backup first and refuses a changed backup, a record still open or a folder with an old kept record, then keeps the old record renamed and checks the restored copy again. Shown by `apps/server/test/journey-restore.test.ts`, [Backups](/run/backups/) and [Restore](/run/restore/).

### Not yet

- Reviewing a job that ran on a real engine is **Not yet**, because no real engine job runs; the detail view is exercised against a dry stand-in helper in `apps/server/test/journey-control-review.test.ts`.
- Built-in checks outside the agent are **Planned** and the checks package is empty, so a job's result is judged only by the code paths tested with stand-ins today. See [Security and permissions](/run/security/) and [Architecture](/build/architecture/).
- Backup, restore and export are commands on the Record machine only; no screen runs them. See [Backups](/run/backups/), [Restore](/run/restore/) and [Taking everything out](/run/export/).

## Return

- **Open Today and see what needs you.** Today lists waiting approvals soonest to expire first, promises with a date earliest first (overdue first), jobs stuck past 90 minutes longest first, jobs needing you newest first, jobs that failed in the last day, jobs running and jobs passed in the last day. No job is listed twice, at most ten promises are sent, and the screen shows up to seven lines. Shown by `apps/server/test/journey-return.test.ts` and [Today](/use/today/).
- **Read the morning brief.** The brief is built from the record when Today loads, not by a model: approvals waiting, jobs finished in the last day, jobs run by a schedule in the last day, and promises due today or overdue. Each section shows up to five lines, an error in the brief leaves the rest of Today working, and confidential items never appear. Shown by `apps/server/test/journey-brief.test.ts`, `apps/server/test/journey-a-day.test.ts` and [Today](/use/today/).
- **See what changed since you last looked.** Today shows up to five changes newest first, and **Show all** opens the rest in a sheet; without a saved time it looks back 24 hours. A confidential item appears as **A confidential item** with no text. Shown by `apps/server/test/journey-a-day.test.ts` and [Today](/use/today/).
- **Start on an empty record.** A first sign-in on a new record opens Today with an empty brief and **Start here** offering **Load the sample pack**, which opens the page that says how to load it; the row disappears once a pack is loaded. Shown by `apps/server/test/journey-first-run.test.ts`, `apps/server/test/journey-a-day.test.ts`, [Your first day](/start/first-day/) and [Try it in a minute](/start/try-it/).

### Not yet

- The morning brief with a model and its phone notice are not wired into the running server: Today serves the brief built from the record, and no brief notice is sent. `apps/server/test/journey-brief.test.ts` calls the brief helper directly with a stand-in model and push, and the brief-notice test is skipped in `apps/server/test/journey-notices.test.ts`. See [Today](/use/today/) and [Rules and workers](/use/settings/).
- Selecting an approval line in Today does not open Work on **Needs you**; Work opens on **Running**. See [Today](/use/today/).
- The Guard role is **Planned** and not switched on: nothing pulls backups, checks the other roles or sends alerts yet. See [Running AGNTI: the three roles](/run/roles/).

## See and set the system

- **Open System for the machine's state.** From the account sheet, System shows a one-sentence summary, a six-line set-up checklist, and status rows for the record, chat model, workshop, phone notices, last backup, version, started time and factory. It reads status again every 30 seconds while visible, marks a row that changed since the last check, and shows an attention dot when something known is wrong. Shown by `apps/server/test/journey-settings.test.ts` and [System](/use/system/).
- **Change an editable setting in the app.** Change a chat timeout, token limit, context word budget or job time limit; a good value takes effect in the same run, an out-of-range value is refused in plain words and changes nothing, and a change survives a restart. Putting a setting back to its default restores it; a setting kept in the configuration file is refused; secret values are never shown in any reply or export. Shown by `apps/server/test/journey-settings.test.ts`, [System](/use/system/) and [Configuration](/run/configuration/).
- **Read model rules and worker profiles.** The account sheet shows the rules loaded from the model rules file and the worker profiles read from the configured folder, read-only. A bad rule is reported with its line and the server still runs with rules off; a bad worker profile is reported and left out while the others still show. Reload the app to see a change, and restart for a changed rules file to reach job dispatch. Shown by `apps/server/test/journey-schedules-rules.test.ts`, `apps/server/test/journey-first-run.test.ts`, [Rules and workers](/use/settings/), [Models and providers](/run/models/) and [Workers](/run/workers/).
- **See the version, record schema and factory state.** The account sheet shows the running release and record schema number, or that no release is set, and the factory entry when a status file is configured. The System screen shows the last backup time from the backup marker, or none yet. Shown by `apps/server/test/journey-first-run.test.ts`, [Being built](/use/factory/) and [Backups](/run/backups/).

### Not yet

- Editing model rules or worker profiles from the app is not available; change the file or folder on the Record machine. Sending a job to a named worker is **Planned**, and the two-worker journey test is written and skipped. See [Rules and workers](/use/settings/), [Workers](/run/workers/) and `apps/server/test/journey-two-workers.test.ts`.
- The Guard role is **Planned** and not switched on; it will pull backups, check the other roles and send alerts. The nightly backup template is an example you must install and load yourself. See [Running AGNTI: the three roles](/run/roles/) and [Nightly backup](/run/nightly-backup/).
- Backups, restore and export are commands on the Record machine, not screens, and AGNTI does not install a service for you. See [Backups](/run/backups/), [Restore](/run/restore/), [Taking everything out](/run/export/) and [Get started](/start/install/).
- Linux isolation and built-in checks are **Planned**; the Workshop helper, sandbox, engine runner and gateway are built but not switched on. See [Running AGNTI: the three roles](/run/roles/) and [Security and permissions](/run/security/).

*Checked against the code on the 25th of December 2026.*
