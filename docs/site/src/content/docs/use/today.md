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

Each section shows up to five lines, then `and <n> more`. When the brief is more than 12 hours old, the card adds `Written over 12 hours ago`; the server dates each brief with the time it loaded, so a fresh brief does not show it. If the brief cannot load, the card says **The brief did not load** and has **Try again**; the rest of the screen still works.

## What needs you

The rest of the screen lists what needs you, in this order:

- approvals waiting for your answer, soonest to expire first;
- jobs that have run for more than 90 minutes, longest first;
- promises with a date, earliest date first: overdue promises first, then those due today and later;
- jobs that need you, newest first;
- jobs that failed in the last day;
- jobs that are running, newest first;
- jobs that passed in the last day;
- promises without a date.

A promise's date is worked out from the day it was saved, not the day Today is opened, so a promise that was due last week shows as overdue. The server sends at most ten current promises, newest saved first; the screen shows up to seven lines in all, so lines at the end of the list are left out. Select a line to go to Work. **Not switched on yet:** opening Work on its **Needs you** filter when you select an approval line; today Work opens on **Running**.

Each promise row has two quiet controls, **Done** and **Later**. **Done** marks the promise done and the row leaves the list at once; **Later** opens **Tomorrow**, **Next week** and **Choose a day**, and moves the due day to that day. Marking done or moving a due day adds a new fact to the record without superseding the promise. A line says **Marked done.** or **Moved later.** with **Undo** for ten seconds, and Undo puts the promise back. If the change fails, the row stays or comes back with the plain reason. A done promise no longer counts in the brief, the navigation's counts or **Due**, and it shows in **Since you last looked** when that group is drawn. Both controls are reachable by keyboard and named with the promise's title for screen readers.

While the brief or the lines load the screen shows a skeleton at once. If the lines cannot load it shows **Couldn't load Today** with **Try again**. When there are no lines it says **Nothing needs you** and offers **Open Work**. When you are offline the screen says **You're offline**, and its **Try again** button is disabled with **You're offline** as the reason.

## Since you last looked

Today ends with a **Since you last looked** group showing up to five things that changed since you were last on Today, each with its time, and **Show all** opens the rest in a sheet. The time you last looked is kept on this device and moves on only when you leave Today; without it, Today looks back 24 hours. When nothing changed the group is not drawn.

## Schedules and model rules

Schedules are at the bottom of the Work screen, under the jobs. Model rules are in the account sheet (see [Rules and workers](/use/settings/)).

*Checked against the code on the 25th of December 2026.*
