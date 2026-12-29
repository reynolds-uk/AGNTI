# One computer or several

AGNTI is not a service. You put it on a computer of your own, and everything it knows is kept there in one file.

| | Good for | Know this |
|---|---|---|
| **One computer** | Almost everyone. A Mac mini that stays on is ideal | Agents work on the same machine as your notes, behind a wall |
| **Several** | Heavy work, or a stronger wall: notes on one, jobs on another | The second computer never opens a connection to the first. Built and tested, not switched on yet |
| **A rented Linux server** | When you have no computer that stays on | The company that rents it to you can reach its disk. Plans you pay for need a Mac, so use AIs with a key |

Your phone and laptop are only windows onto it. They keep no notes.

## What it needs

- Node 22.18 or newer, and git.
- Little memory for AGNTI itself. A model on the same computer needs much more, and the page of the model says how much.
- To stay on. When it is asleep, nothing runs and your phone can't reach it.

## Move to another computer

[Back up](backups.md) on the old one, run `setup` on the new one, and restore the backup there. Your AIs' keys and sign-ins don't move with it: put them in again.
