---
title: Rules and workers
description: What the account sheet shows
sidebar:
  order: 9
---

On a phone, the account sheet shows the model rules in force and the workers, both read-only. To change either, set it on the Record machine.

## Model rules

The model rules are set in the file named by `AGNTI_MODEL_RULES` on the Record machine.

If the file has a problem, the account sheet shows the problem. In that case no rule from the file is used.

## Workers

The workers are set in the file named by `AGNTI_WORKERS` on the Record machine.

If a worker profile has a problem, the account sheet shows the problem. In that case nothing from that profile is used.
