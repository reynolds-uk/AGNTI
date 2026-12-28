---
title: Today
description: What needs you, the morning brief, and what changed
sidebar:
  order: 2
---

Today is the first tab and the screen the app opens on by default. On a phone the morning brief is at the top, then what needs you. On a wide screen they sit side by side, with the brief on the right. If one part cannot load, the other still shows.

## The morning brief

The brief is built from the record when Today loads, not by a model. It has a headline counting waiting approvals and promises due today or overdue, such as `2 things need you this morning.` or `Nothing needs you this morning.`, and a line `Written <day, time>`. Its sections are:

- **Needs your yes**: waiting approvals, as `£64.00 for Order the bathroom tiles, by 13:00`.
- **Finished since yesterday**: jobs that ended in the last day, as `Title: passed` or `Title: failed, reason`.
- **Ran by schedule**: jobs a schedule ran in the last day, as `Title: <status>`.
- **Due today** and **Overdue**: promises due today or overdue.

On Today, a brief section that repeats a group shown below is left out of the brief card. Each section shows up to five lines, then `and <n> more`. When the brief is more than 12 hours old, the card adds `Written over 12 hours ago`; the server dates each brief with the time it loaded, so a fresh brief does not show it. If the brief cannot load, the card says **The brief did not load** and has **Try again**; the rest of the screen still works.

## What needs you

The rest of the screen has up to three groups, in this order, each with its count and only drawn when it has a line:

- **Needs your yes**: approvals waiting for your answer, soonest to expire first. Each shows the job's title, the amount as a figure, such as `£64.00`, and `By 14:00`.
- **Stuck**: jobs that have run for more than 90 minutes, longest first, with `Running for 2 hours`.
- **Due**: promises with a date, earliest first, so overdue promises come first, then those due today and later; promises without a date come last with `No due day`. A promise's date is worked out from the day it was saved, not the day Today is opened. An overdue promise shows an **Overdue** tag; the detail says `Due today` or `Due ...`.

The screen shows up to seven lines in all, so lines at the end are left out. Running, failed and passed jobs are listed on Work, not here. The server sends at most ten current promises, newest saved first. Select a line to go to Work; Work opens on **Needs you** when something waits there, otherwise on **Running**.

Each promise row has two quiet controls, **Done** and **Later**. **Done** marks the promise done and the row leaves the list at once. **Later** opens **Move this promise later** with **Tomorrow**, **Next week** and **Choose a day**, a date field with **Move**; a chosen day must be today or later. Choosing one moves the due day and puts the row in its new place in **Due**. Marking done or moving a due day adds a new fact to the record without superseding the promise. A line says **Marked done.** or **Moved later.** with **Undo** for ten seconds, and Undo puts the promise back. If the change fails, the row stays or comes back, or the **Later** sheet stays open, with the plain reason. While offline or changing, the controls are disabled with **You're offline** or **Changing the promise.** as the reason. The record stores the actions at `POST /api/records/<id>/done` and `POST /api/records/<id>/due`. A done promise no longer counts in the brief, the navigation's counts or **Due**, and it shows in **Since you last looked** when that group is drawn. Both controls are reachable by keyboard and named with the promise's title for screen readers.

While the brief or the lines load the screen shows a skeleton at once. If the lines cannot load it shows **Couldn't load Today** with **Try again**. When there are no lines it says **Nothing needs you** and offers **Open Work**. When no knowledge pack is loaded, a **Start here** group at the bottom offers **Load the sample pack**, which opens [Knowledge packs](/use/packs/); with no lines it takes the place of **Nothing needs you**. When you are offline the screen says **You're offline**, and its **Try again** button is disabled with **You're offline** as the reason.

## Since you last looked

Today ends with a **Since you last looked** group when things changed since you were last on Today. It shows up to five changes newest first, each with what happened (such as **Added**, **Imported**, **Job finished**, **Job stopped** or **Approval asked**), its project when it has one, and its time. Choosing a row opens Projects or Work. **Show all** opens the rest in a sheet when there are more than five. The server looks back to the time you last looked, or 24 hours before when there is none, and returns at most 30 changes. The time you last looked is kept on this device and moves on only when you leave Today. A confidential item appears as **A confidential item** with no words and does not open. A row new since the previous read carries a **New** tag. When nothing changed, the group is not drawn.

## Navigation counts

The Today and Work tabs in the navigation can carry a small count. Today counts promises due today or overdue; Work counts waiting approvals and jobs that need you. Counts of 1 to 9 show the number, more shows `9+`, and zero or unknown shows nothing. Screen readers hear `Today, 3 need you`, `Work, 1 needs you` and `current tab` on the current tab. The counts are read from Today's reply when signed in, at once and again about once a minute, and when the window becomes visible or focused. A failed read clears the badges.

## Keeping screens fresh

Today, Work and an open job detail sheet read again by themselves: at once when they open or come back online or into view, then every 30 seconds while open and visible. They do not read while hidden or offline, and only one read runs at a time. After a failed read the wait doubles, up to five minutes; a good read returns it to 30 seconds. A first failure shows the error, while a later failure keeps what is on screen. Each shows its last read as `Updated just now`, `Updated 2 minutes ago`, `Updated 3 hours ago` or `Updated on the 5th`. Rows new since the previous read carry a **New** tag.

## Schedules and model rules

Schedules are at the bottom of the Work screen, under the jobs. Model rules are in the account sheet (see [Rules and workers](/use/settings/)).

*Checked against the code on the 25th of December 2026.*
