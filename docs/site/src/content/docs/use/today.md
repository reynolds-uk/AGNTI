---
title: Today
description: What needs you, and the morning brief
sidebar:
  order: 2
---

Today is the first tab and the screen the app opens on by default. On a phone the morning brief is at the top, then what needs you. On a wide screen they sit side by side, with the brief on the right. If one part cannot load, the other still shows.

## The morning brief

The brief is built from the record when Today loads, not by a model. It lists:

- approvals waiting for your answer;
- jobs that finished in the last day;
- jobs run by a schedule in the last day;
- promises due today or overdue.

Each section shows up to five lines, then a line saying how many more. If the brief cannot load, the card says **The brief did not load** and has **Try again**; the rest of the screen still works. **Not switched on yet:** the line `Written over 12 hours ago`; the server dates each brief with the time it loaded, so the line does not show.

## What needs you

The rest of the screen lists what needs you, in this order:

- approvals waiting for your answer, soonest to expire first;
- jobs that have run for more than 90 minutes;
- promises with a date, earliest date first;
- jobs that need you;
- jobs that failed in the last day;
- jobs that are running;
- jobs that passed in the last day;
- promises without a date.

Up to seven lines show in all; the rest are left out. Select a line to go to Work. **Not switched on yet:** opening Work on its **Needs you** filter when you select an approval line; today Work opens on **Running**.

While the lines load the screen shows a skeleton. If they cannot load it shows **Couldn't load Today** with **Try again**. When there are no lines it says **Nothing needs you**.

## Schedules and model rules

Schedules are at the bottom of the Work screen, under the jobs. Model rules are in the account sheet (see [Rules and workers](/use/settings/)).

*Checked against the code on the 19th of December 2026.*
