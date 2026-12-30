# One computer or several

AGNTI is not a service. You put it on a computer of your own, and what it knows is kept there.

| | Good for | Know this |
|---|---|---|
| **One computer** | Almost everyone. A Mac mini that stays on is ideal | Agents work on the same machine as your notes, behind a wall |
| **Several** | Heavy work, or a stronger wall: notes on one, jobs on another | The second computer never opens a connection to the first. Built and tested, not switched on yet |
| **A rented Linux server** | When you have no computer that stays on | The company that rents it to you can reach its disk. Plans you pay for need a Mac, and so do building software and looking at the web. Use AIs with a key |

Your phone and laptop are only windows onto it. They hold what they showed last, so that you can read it without a connection, until you sign out there.

## What it needs

- Node 22.18 or newer, and git.
- Little memory for AGNTI itself. A model on the same computer needs much more, and the page of the model says how much.
- To stay on. When it is asleep, nothing runs and your phone can't reach it.

## Keep a Mac awake

Open **System Settings**, **Energy**, and turn on **Prevent automatic sleeping when the display is off**. On a laptop it is under **Battery**, **Options**, and works only while the laptop is plugged in. A laptop that you close goes to sleep, unless it is plugged in and has a screen connected.

After a restart, AGNTI starts when you sign in on the Mac itself. Until then your phone can't reach it, so look after a power cut or an update of macOS.

## Move to another computer

[Back up](backups.md) on the old one, run `setup` on the new one, and [restore](backups.md#restore) the backup there. Keys, sign-ins, calendars and mailboxes don't move with it: put them in again.
