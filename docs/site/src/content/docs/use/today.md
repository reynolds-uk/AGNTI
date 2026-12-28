---
title: Today
description: What needs you, the morning brief, and what changed
sidebar:
  order: 2
---

Today is the first tab and the screen the app opens on by default. On a phone the morning brief is at the top, then what needs you. On a wide screen they sit side by side, with the brief on the right. If one part cannot load, the other still shows. Amounts are written as `£64.00`, times as `14:00` on a 24-hour clock, and dates as `the 19th` or `15th December`.

## The morning brief

The brief is built from the record when Today loads, not by a model. It has a headline counting waiting approvals and promises due today or overdue, such as `2 things need you this morning.`, `1 thing needs you this morning.` or `Nothing needs you this morning.` The time of day in the headline follows the clock when it is read: morning, afternoon or evening. One line under the headline says once when the brief was written: `Written <day, time>`, such as `Written 26th December, 08:00`. More than 12 hours after it was written, that same line adds its age, `, over 12 hours ago`: `Written 26th December, 08:00, over 12 hours ago`. Its sections are:

- **Needs your yes**: waiting approvals, as `£64.00 for Order the bathroom tiles, by 13:00`.
- **Finished since yesterday**: jobs that ended in the last day, as `Title: passed` or `Title: failed, reason`.
- **Ran by schedule**: jobs a schedule ran in the last day, as `Title: <status>`.
- **Due today** and **Overdue**: promises due today or overdue.

On Today, a brief section that repeats a group shown below is left out of the brief card. Each section shows up to five lines, then `and <n> more`. The server dates each brief with the time it loaded, so a fresh brief shows only the writing time. If the brief cannot load, the card says **The brief did not load** and has **Try again**; the rest of the screen still works.

## What needs you

The rest of the screen has up to six groups, in this order, each with its count and only drawn when it has a line:

- **Needs your yes**: approvals waiting for your answer, soonest to expire first. Each shows the job's title, the amount as a figure, such as `£64.00`, and `By 14:00`.
- **Stuck**: jobs that have run for more than 90 minutes, longest first, with `Running for 2 hours`.
- **Due**: promises due today or overdue, earliest due day first. An overdue promise shows an **Overdue** tag; the detail says `Due today` or `Due ...`.
- **Factory**: one row, with count 1. With one factory it says `3 tasks need you` (or `1 task needs you`) when tasks will not run again by themselves, or `The factory has run out of work` with `Since 11:00` (or the full date and time the status gives) when it is idle. With two or more factories it names the one that needs you, has stopped or needs a look (such as `<name> needs you` with `1 task failed`), or says `2 factories need a look` with the first one's line. Needing you wins over idle. Choosing it opens `/factory` on that factory. It shows only when the factory status can be read and one of those applies; it is left out when no factory is set up, when it is working with nothing needing you, when the status cannot be read, or when Today has no other lines. It sits after **Due** and before **Coming up**; when **Coming up** is not drawn it sits before **No date**, and when neither is drawn it sits after the last group.
- **Coming up**: promises due in the next seven days, earliest first, with `Due ...`.
- **No date**: promises with no due day, each with `No due day`. This group starts folded, with **Show** and **Hide**.

A promise's due day is worked out from the day it was saved, not the day Today is opened. The server takes at most ten current, non-confidential promises, newest saved first, and sorts them by due day; Today groups them.

Selecting an approval or stuck job opens Work at that card. A promise row opens a sheet titled **Promise actions** with **Open**, which opens the promise as an item, and **Later**.

Each promise row also has a check button named for screen readers `Mark done: <title>`. Pressing it marks the promise done and the row leaves the list at once. **Later** opens **Move this promise later** with **Tomorrow**, **Next week** and **Choose a day**, a date field with **Move**. A chosen day must be today or later, and **Move** is disabled until a day is chosen with `Choose a day.` as the reason; an earlier day is refused with `Choose today or a later day.` **Tomorrow**, **Next week** or **Move** changes the due day and updates the row's place, or leaves it out of the groups if the new day is more than seven days away. Marking done or moving a due day adds a new fact to the record without superseding the promise. A notice says **Marked done.** or **Moved later.** with **Undo** for ten seconds, and Undo puts the promise back. If the change fails, the row stays or comes back, or the **Move this promise later** sheet stays open, with the plain reason. While offline or changing, the action buttons do not act and give **You're offline** or **Changing the promise.** as the reason. The record stores the actions at `POST /api/records/<id>/done` and `POST /api/records/<id>/due`. A done promise no longer counts in the brief, the navigation counts or the Today groups, and it shows in **Since you last looked** when that group is drawn. The check button and the promise row are reachable by keyboard; the **Later** button is named `Later: <title>` for screen readers.

While the brief or the lines load, the screen shows a skeleton. If the lines cannot load it shows **Couldn't load Today** with **Try again**. When there are no lines it says **Nothing needs you** and offers **Open Work**, unless **Start here** is showing in its place. When you are offline, a saved copy shows with `As of <time>. You are offline.`; with no saved copy the screen says **You're offline**, and its **Try again** button is disabled with **You're offline** as the reason.

## Start here

Until the first three steps are done, Today shows a **Start here** group below what needs you, unless it has been hidden. It says **These are the first things to try in AGNTI. They are a short list of their own.**, and has a progress line such as `1 of 3 first steps done` and a quiet **Hide** button. Its rows, in order, are:

1. **Add your first note** — opens the add a note sheet.
2. **Load the sample project** — with the line **Made-up notes to try things with. They are loaded with a command on the Record machine, not from this screen. The command is node apps/server/src/packs/cli.ts and this row opens the instructions.**; opens [Knowledge packs](/use/packs/) in a new tab.
3. **Ask a question** — opens Chat.
4. **Set up Face ID or Touch ID** — opens the set-up sheet; it is marked **Optional** under its title and does not count towards the three.

Below the rows, **Open the set-up checklist** opens the **Set-up checklist** in **System**, which is a separate list.

The next step to do is marked as next; a done step shows a tick. **Add your first note** ticks when the server reports at `GET /api/first-day` that the record holds at least one item saved from a conversation (not an import or a pack) that was not taken back; Today asks once when it loads and again after you keep a note from Today. **Load the sample project** ticks when at least one pack is loaded. **Ask a question** ticks when this device has a kept conversation with at least one question in it; the server keeps no list of questions, and starting a new conversation clears this device's, while a device with no kept conversation leaves the step open. **Set up Face ID or Touch ID** ticks from the same `GET /api/first-day` reply when it says a passkey is set up, asked once when Today loads and again after a passkey is set up. A reply that is missing, late or the wrong shape changes nothing and shows no error, so the steps stay as they were and the welcome never shows done and then undoes it. **Hide** hides the group on this device for good. When all three counted steps are done, the rows are replaced by one line, **The first steps are done. Today will show what needs you.**, with the same **Hide** and **Open the set-up checklist** buttons; the line shows for that day, and from the next day the welcome is gone on this device.

## Since you last looked

After the groups, Today shows a **Since you last looked** group when things changed since you were last on Today. It shows up to five changes newest first, each with its title, what happened (such as **Added**, **Imported**, **Job finished**, **Job stopped** or **Approval asked**), its project when it has one, and its time. Choosing a row opens Projects or Work. **Show all** opens the rest in a sheet when there are more than five. The server looks back to the time you last looked, or 24 hours before when there is none, and returns at most 30 changes. The time you last looked is kept on this device and moves on only when you leave Today. A confidential item appears as **A confidential item** with nothing from its words and does not open. A row new since the previous read carries a **New** tag. When nothing changed, the group is not drawn.

## Navigation counts

The Today and Work tabs in the navigation can carry a small count. Today counts promises due today or overdue; Work counts waiting approvals and jobs that need you. Counts of 1 to 9 show the number, more shows `9+`, and zero or unknown shows nothing. Screen readers hear `Today, 3 need you`, `Work, 1 needs you` and `current tab` on the current tab. The counts are read from Today's reply when signed in, at once and again about once a minute, and when the window becomes visible or focused. A failed read clears the badges.

## Keeping screens fresh

Today, Work and an open job detail sheet read again by themselves: at once when they open or come back online or into view, then every 30 seconds while open and visible. They do not read while hidden or offline, and only one read runs at a time. After a failed read the wait doubles, up to five minutes; a good read returns it to 30 seconds. A first failure shows the error, while a later failure keeps what is on screen. Each shows its last read as `Updated just now`, `Updated 2 minutes ago`, `Updated 3 hours ago` or `Updated on the 5th`. Rows new since the previous read carry a **New** tag.

## Schedules and model rules

Schedules are at the bottom of the Work screen, under the jobs, and also open from the account sheet. Model rules are in the account sheet (see [Rules and workers](/use/settings/)).

*Checked against the code on the 28th of December 2026.*
