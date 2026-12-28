---
title: Today
description: What needs you, the morning brief, and what changed
sidebar:
  order: 2
---

Today is the first tab and the screen the app opens on by default. On a phone the morning brief is at the top, then what needs you. On a wide screen they sit side by side, with the brief on the right. If one part cannot load, the other still shows.

## The morning brief

The brief is built from the record when Today loads, not by a model. It has a headline counting waiting approvals and promises due today or overdue, such as `2 things need you this morning.`, `1 thing needs you this morning.` or `Nothing needs you this morning.`, and a line `Written <day, time>`. Its sections are:

- **Needs your yes**: waiting approvals, as `£64.00 for Order the bathroom tiles, by 13:00`.
- **Finished since yesterday**: jobs that ended in the last day, as `Title: passed` or `Title: failed, reason`.
- **Ran by schedule**: jobs a schedule ran in the last day, as `Title: <status>`.
- **Due today** and **Overdue**: promises due today or overdue.

On Today, a brief section that repeats a group shown below is left out of the brief card. Each section shows up to five lines, then `and <n> more`. When the brief is more than 12 hours old, the card adds `Written over 12 hours ago`; the server dates each brief with the time it loaded, so a fresh brief does not show it. If the brief cannot load, the card says **The brief did not load** and has **Try again**; the rest of the screen still works.

## What needs you

The rest of the screen has up to six groups, in this order, each with its count and only drawn when it has a line:

- **Needs your yes**: approvals waiting for your answer, soonest to expire first. Each shows the job's title, the amount as a figure, such as `£64.00`, and `By 14:00`.
- **Stuck**: jobs that have run for more than 90 minutes, longest first, with `Running for 2 hours`.
- **Due**: promises due today or overdue, earliest due day first. An overdue promise shows an **Overdue** tag; the detail says `Due today` or `Due ...`.
- **Factory**: when the factory is set up, one row saying `3 tasks need you` (or `1 task needs you`) when tasks will not run again by themselves, or `The factory has run out of work` with `Since 11:00` when it is idle, which opens `/factory`; it is not shown on an empty record or when the status cannot be read.
- **Coming up**: promises due in the next seven days, earliest first, with `Due ...`.
- **No date**: promises with no due day, each with `No due day`. This group starts folded, with **Show** and **Hide**.

A promise's due day is worked out from the day it was saved, not the day Today is opened. The server sends at most ten current promises, newest saved first; Today groups and sorts them by due day.

Selecting an approval or stuck job opens Work at that card. A promise row opens a sheet titled **Promise actions** with **Open**, which opens the promise as an item, and **Later**.

Each promise row also has a check button named for screen readers `Mark done: <title>`. Pressing it marks the promise done and the row leaves the list at once. **Later** opens **Move this promise later** with **Tomorrow**, **Next week** and **Choose a day**, a date field with **Move**; a chosen day must be today or later, and **Move** is disabled until a day is chosen with `Choose a day.` as the reason. Choosing a day moves the due day and updates the row's place, or leaves it out of the groups if the new day is more than seven days away. Marking done or moving a due day adds a new fact to the record without superseding the promise. A notice says **Marked done.** or **Moved later.** with **Undo** for ten seconds, and Undo puts the promise back. If the change fails, the row stays or comes back, or the **Move this promise later** sheet stays open, with the plain reason. While offline or changing, the action buttons do not act and give **You're offline** or **Changing the promise.** as the reason. The record stores the actions at `POST /api/records/<id>/done` and `POST /api/records/<id>/due`. A done promise no longer counts in the brief, the navigation counts or the Today groups, and it shows in **Since you last looked** when that group is drawn. The check button and the promise row are reachable by keyboard; the **Later** button is named `Later: <title>` for screen readers.

While the brief or the lines load the screen shows a skeleton at once. If the lines cannot load it shows **Couldn't load Today** with **Try again**. When there are no lines it says **Nothing needs you** and offers **Open Work**. When no knowledge pack is loaded, a **Start here** group at the bottom offers **Load the sample pack**, which opens [Knowledge packs](/use/packs/); with no lines it takes the place of **Nothing needs you**. When you are offline, a saved copy shows with `As of <time>. You are offline.`; with no saved copy the screen says **You're offline**, and its **Try again** button is disabled with **You're offline** as the reason.

## Since you last looked

After the groups, Today shows a **Since you last looked** group when things changed since you were last on Today. It shows up to five changes newest first, each with its title, what happened (such as **Added**, **Imported**, **Job finished**, **Job stopped** or **Approval asked**), its project when it has one, and its time. Choosing a row opens Projects or Work. **Show all** opens the rest in a sheet when there are more than five. The server looks back to the time you last looked, or 24 hours before when there is none, and returns at most 30 changes. The time you last looked is kept on this device and moves on only when you leave Today. A confidential item appears as **A confidential item** with no words and does not open. A row new since the previous read carries a **New** tag. When nothing changed, the group is not drawn.

## Navigation counts

The Today and Work tabs in the navigation can carry a small count. Today counts promises due today or overdue; Work counts waiting approvals and jobs that need you. Counts of 1 to 9 show the number, more shows `9+`, and zero or unknown shows nothing. Screen readers hear `Today, 3 need you`, `Work, 1 needs you` and `current tab` on the current tab. The counts are read from Today's reply when signed in, at once and again about once a minute, and when the window becomes visible or focused. A failed read clears the badges.

## Keeping screens fresh

Today, Work and an open job detail sheet read again by themselves: at once when they open or come back online or into view, then every 30 seconds while open and visible. They do not read while hidden or offline, and only one read runs at a time. After a failed read the wait doubles, up to five minutes; a good read returns it to 30 seconds. A first failure shows the error, while a later failure keeps what is on screen. Each shows its last read as `Updated just now`, `Updated 2 minutes ago`, `Updated 3 hours ago` or `Updated on the 5th`. Rows new since the previous read carry a **New** tag.

## Schedules and model rules

Schedules are at the bottom of the Work screen, under the jobs. Model rules are in the account sheet (see [Rules and workers](/use/settings/)).

*Checked against the code on the 26th of December 2026.*
