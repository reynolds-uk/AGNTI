---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

The account sheet shows the model rules and the workers, both read-only. On a phone it opens from the person button labelled **Account and theme** at the top; on a desk, from **Account** in the side bar. To change either, change the file or folder named by its setting on the Record machine. The sheet reads the rules and workers from the server, so reload the app to see a change; a changed rules file reaches job dispatch after a restart.

## Face ID and Touch ID

The set-up sheet names the device's own sign-in from the browser: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else. It uses that name in its title (for example **Face ID for approvals**), its set-up button (**Set up Face ID**) and its status lines (**Approving a spend will ask for Face ID on this phone.**).

You can keep up to 10 set-ups.

## Version

The account sheet shows one quiet line with the running release and the record's schema number, in the form `Version <release>, record <schema>`. When `AGNTI_RELEASE` is unset or not a valid release name, the release part says `Version not set`.

## Model rules

The model rules are read from the file whose path is in `AGNTI_MODEL_RULES` on the Record machine. The file must be at most 16 KB. When `AGNTI_MODEL_RULES` is unset, the account sheet says **No model rules: each job uses the first allowed model.**

If the file cannot be read, is over 16 KB or has a line that is not a rule, the account sheet shows the problem and no rule from the file is used.

## Workers

The workers are read from the folder whose path is in `AGNTI_WORKERS` on the Record machine. The folder holds worker profiles, one JSON file each. When `AGNTI_WORKERS` is unset, the account sheet says **No workers set up.**

If a worker profile cannot be read or is not valid, the account sheet shows the problem as not loaded. Nothing from that profile is used.

## Phone notices

When push is set up on the Record machine with `AGNTI_PUSH_URL`, the server sends one phone notice for each event: starting a job that needs your yes (`A spend needs your yes`), a job that passed (`A job finished`) and a job that failed (`A job failed`). Each notice carries only the fixed line `Open AGNTI to see it.` and never includes a job's title, ask, result or verdict, note text, money or anything else from the record. Push is off when `AGNTI_PUSH_URL` is unset or empty.

## Not yet

- Per-phone registration, quiet hours and a notices-off setting: **Planned**. There is no such setting today.
- The morning brief's phone notice: **Planned**. The code builds a brief title and text, but nothing sends a brief notice yet.

*Checked against the code on the 24th of December 2026.*
