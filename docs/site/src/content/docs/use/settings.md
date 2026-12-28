---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

The account sheet shows the model rules in force and the workers, both read-only. On a phone it opens from the person button at the top; on a desk, from **Account** in the side bar. To change either, set it on the Record machine.

## Face ID and Touch ID

The set-up sheet says **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else, and its messages use the same words.

You can keep up to 10 set-ups.

## Model rules

The model rules are read from the file whose path is in `AGNTI_MODEL_RULES` on the Record machine. The file must be at most 16 KB. When it is not set, the account sheet says there are no model rules and each job uses the first allowed model.

If the file has a problem, the account sheet shows the problem. In that case no rule from the file is used.

## Workers

The workers are read from the folder whose path is in `AGNTI_WORKERS` on the Record machine. The folder holds worker profiles, one JSON file each. When it is not set, the account sheet says no workers are set up.

If a worker profile has a problem, the account sheet shows the problem. In that case nothing from that profile is used.

<!-- checked against the code: 18th December -->
