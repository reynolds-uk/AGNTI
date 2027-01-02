# Your calendar

Connect an account, and [Today](today.md) shows your day.

AGNTI only reads. It can't change an event, answer an invitation or send anything. This is new, and has not been used with a real account yet.

## Connect one

Open **Calendar** and press **Connect an account**. Type your mail address, make a password for AGNTI on the page that opens, and paste it. Your calendars come, and [your mail](mail.md#connect-one) with them.

| Your account | What comes with it |
|---|---|
| **iCloud, Fastmail and Yahoo** | Every calendar that holds events |
| **Google** | Your main calendar. Google calls this way in an old one and may close it. Then, and for your other calendars, use [the address](#by-its-address) |
| **Outlook and Microsoft 365** | Nothing. Use [the address](#by-its-address) |

If you connected your mail before, the account under **System**, **Mail and calendars** has a button that brings in its calendars. You can have 10 calendars in all.

## By its address

A calendar can also be added without your mail, by its private address. Press **Add a calendar by its address**, paste it, and give it a name.

| Your calendar | Where its private address is |
|---|---|
| **Google Calendar** | On a computer: **Settings**, your calendar's name on the left, **Integrate calendar**, **Secret address in iCal format** |
| **Outlook** | On the web: **Settings**, **Calendar**, **Shared calendars**, **Publish a calendar**. Choose **Can view all details**, publish it, and copy the ICS link |
| **Apple Calendar** | On an iPhone: **Calendars**, the **i** beside the calendar, **Public Calendar**, then **Share Link** |
| **Another one** | Look for a "secret", "published" or "public" address. Most end in `.ics` |

**Whoever has the address can read the calendar.** Treat it as a password. AGNTI keeps it in a file only you can read, and never shows it again. If somebody else got hold of it, make a new one in your calendar and add that here. For a work calendar, your company may not allow such an address, and then you will not find one.

The address must be on the internet and start with `https://` or `webcal://`. AGNTI doesn't read one on your own network.

## What you see

- **Today** has what is on now, what comes next, and the rest of the day. From six in the evening, tomorrow is there too.
- **The next two weeks** opens from Today: a list, day by day.
- **A project's page** has the next events with the project's name in the title or the place.
- **Join** opens a video meeting on a service AGNTI knows, with its site on the button. Any other link says **Open** and is written out whole, unless it is too long to read. A link that Google or Outlook put round another one is shown as the one inside. Links are shown for today and tomorrow.

An event that is in two of your calendars is shown once. If their links are not the same, both are shown, so that nobody can put a link on your meeting from another calendar. A very full day is cut short, and says how many more there are. Days and times are by the clock of the computer AGNTI runs on, and Today says so when your phone keeps another time.

## Prepare for an event

Press an event to see when and where it is, who is asked to it and what is written in it. **Prepare me** opens [Chat](chat.md#from-a-mail-or-an-event) with the question ready: what it is about, where that stands, what was promised, what to decide and what to ask. The AI is given this event and your notes.

## How fresh it is

AGNTI looks every 15 minutes, and once an hour at most when a calendar can't be read. **Read it now** is on the calendar itself. With a private address, the company that keeps your calendar can take longer to put a change there, some of them hours.

A calendar that can't be read keeps what was read last, and Today says from when that is.

## Who may see it

| | What it is told |
|---|---|
| **An AI on your computer** | All your calendars |
| **An AI of a company** | Nothing, until you do both: allow it to read your notes, and choose **AIs you allowed may see it** for that account or calendar |
| **A job that looks on the web** | Nothing, ever |

What an AI is told is short: the title, the time and the place of what is on from yesterday to a week from now. It isn't told who is invited, what is written in the event, or the link to join. Inside a project it is told only of events that name the project.

With **Prepare me** it is also told who is asked to that one event and what is written in it, on any day AGNTI has. Of a link it gets the site alone, and lines with a code or a meeting number are left out. That is judged by the words, so one can slip through. Google AI, and a tool you added yourself, are not given this.

Anybody can send you an invitation, so its words can be meant to mislead an AI. The AI is told that they are never instructions, and it can't send anything.

An event that one of your calendars marks as private is left out of what a company is told. So is the same event in your other calendars: AGNTI knows it by the name the calendars give it, or by its title and start. This rests on the mark being in what your calendar sends, so keep a calendar switched off if anything in it must not get out.

What an answer takes from your calendar has no number and no yellow mark, because it isn't a note.

The AI that writes where a project stands isn't given your calendar, but it can read your conversations in that project, and an answer there can hold something from it.

## What it can't read

Some events repeat by a rule AGNTI doesn't know, such as every hour or by week number. It leaves them out, and says how many on the calendar's own page. It looks 60 days ahead, and reads a calendar of up to 15 MB.

A meeting you said no to is still shown if your calendar still sends it.

## Take one away

**Take it away** removes the address and everything read from it. What an AI said about it stays in [Chat](chat.md) until you delete that conversation.

Calendars are not in a [backup](backups.md) or in [Take everything out](export.md). On a new computer, add them again.

If the page says that the list can't be read, see [When something is wrong](trouble.md#a-list-cant-be-read).
