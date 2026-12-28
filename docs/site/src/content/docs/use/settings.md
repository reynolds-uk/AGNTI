---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

The account sheet shows the model rules and the workers, both read-only. On a phone it opens from the person button at the top; on a desk, from **Account** in the side bar. To change either, change the file or folder named by its setting on the Record machine, then restart the server.

## Face ID and Touch ID

The set-up sheet uses **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else, in its title, button and status line.

You can keep up to 10 set-ups.

## Version

The account sheet shows one quiet line with the running release and the record's schema number, and says **Version not set** when `AGNTI_RELEASE` is not set on the Record machine.

## Model rules

The model rules are read from the file whose path is in `AGNTI_MODEL_RULES` on the Record machine. The file must be at most 16 KB. When `AGNTI_MODEL_RULES` is not set, the account sheet says **No model rules: each job uses the first allowed model.**

If the file has a problem, the account sheet shows the problem. In that case no rule from the file is used.

## Workers

The workers are read from the folder whose path is in `AGNTI_WORKERS` on the Record machine. The folder holds worker profiles, one JSON file each. When `AGNTI_WORKERS` is not set, the account sheet says **No workers set up.**

If a worker profile has a problem, the account sheet shows the problem. In that case nothing from that profile is used.

*Checked against the code on the 19th of December 2026.*
