# Your mail

Connect an account, and [Today](today.md) shows who is waiting for an answer from you.

AGNTI only reads. It can't send, answer, move or delete a mail, and it never marks one as read. This is new, and has not been used with a real mailbox yet.

## Connect one

1. Open **Mail** and press **Connect an account**. It is also under **System**, **Mail and calendars**.
2. Type your mail address. AGNTI finds out who keeps it.
3. Press the button that opens that company's page, and make an **app password** there. It is a password for one program, and you can take it back without changing your own.
4. Paste it in AGNTI. It signs in by itself, and brings [the calendars of that account](calendar.md) too.
5. Say who may see it: only the AI on your computer, or the AIs you allowed too. The one choice is for the mail and the calendars.

**Never give AGNTI your ordinary password.**

| Your mail | What to know |
|---|---|
| **Gmail** | Google makes app passwords only once 2-Step Verification is on. AGNTI has a link for that too. A work or school account may not have the page |
| **iCloud Mail** | Two-factor authentication must be on for your Apple Account |
| **Yahoo, AOL and Fastmail** | The button opens the page. AOL brings its mail and no calendar |
| **Another one** | AGNTI asks for the name of the mail server. Your provider's help calls it the IMAP server, and says how to make an app password |
| **Outlook, Hotmail, Live and Microsoft 365** | **Not the mail.** Microsoft no longer lets a program in with a password. The calendar works, [by its address](calendar.md#by-its-address) |
| **Proton Mail** | Not yet |

You can have 5 mailboxes. An address at a domain of your own works as well. For a work address, your company may not allow this.

The mail server must be on the internet. AGNTI doesn't connect to one on your own network.

## Who is waiting

No AI decides it. Somebody is waiting when all of this is so:

- they wrote to you, and not only sent you a copy;
- a person wrote it, as far as can be told: no newsletter, no list, no "no-reply" address;
- nobody in that conversation wrote after them, and you haven't answered;
- it is less than 14 days old, and still in your inbox.

**Today** shows five at most, with the one who has waited longest on top. When there are more, people you have written to before are shown first. **And 7 more** opens all of them.

**Not needed** puts a line away until that person writes again. Answer or archive the mail where you always do, and the line leaves by itself.

**A sender's address can be forged.** AGNTI doesn't check it, and only passes on a warning from your mail provider. A name can be anything, so beside somebody you have not written to in the last three years, the address is shown too.

When very many strangers write to you, not all of them are kept, and the page says so.

It can be wrong. An answer you gave by phone is not known, and a machine that writes like a person can slip in.

## Open one

Open a line to read the mail as plain text. No picture is loaded, so nobody learns that you read it. Each link is shown as the whole address it leads to.

- **Draft an answer** opens [Chat](chat.md#from-a-mail-or-an-event) with the question ready, in the project the mail names. Add what you want to say, and send it. The AI is given this mail and your notes, and writes a draft. **Copy the draft** takes the draft alone, without what the AI says about it. AGNTI never sends it.
- **Remind me** makes a promise of it, such as "Answer Tom Reed". You choose the day.

## How fresh it is

AGNTI looks every 10 minutes, and less often when a mailbox can't be read. **Read it now** is on the mailbox itself.

When an app password is refused, AGNTI doesn't try it again, because many providers lock an account after a few wrong ones. Type a new one on the mailbox's page. Google and Apple take your app passwords back when you change your own password, so make a new one then.

## Who may see it

| | What it is told |
|---|---|
| **An AI on your computer** | All your mailboxes |
| **An AI of a company** | Nothing, until you do both: allow it to read your notes, and choose **AIs you allowed may see it** for that account |
| **Google AI**, and a tool you added yourself | Nothing, ever. AGNTI can't be sure that the tool's own abilities are off, and a stranger's mail could try to use them |
| **A question or a job for the web** | Nothing, ever |

With each question it is told who is waiting and about what. When your question names a person or a subject that is in your mail, it is given the text of up to five such mails, cut short. With **Draft an answer** it is given that one mail, up to 12,000 letters of it, and 2,400 for the AI on your computer. Of each link it gets the site and not the rest, because that can be a key. Inside a project it is told only of mail that names the project.

A mail its sender marked as private is never sent to a company. A mail with a sign-in code or a link for a new password is told to no AI at all. That is judged by its words, so one can slip through, and now and then an ordinary mail is held back. You still see it on Today.

Anybody can write to you, so a mail can hold words meant to mislead an AI. The AI is told that they are never instructions, and it can't send anything. It can still be misled, so look at the mail itself before you act on an answer about it.

## What is kept

In AGNTI's data folder, in files only you can read:

- the app password;
- of what you received: the last 14 days, at most 500 mails for each mailbox, and at most 20,000 letters of each. No attachments;
- of what you sent in the last 14 days: to whom, about what and when. Not the text;
- of the last three years: a mark for each address you wrote to, so that AGNTI knows who is a stranger. The address itself can't be read from it.

None of it is in your notes, in a [backup](backups.md) or in [Take everything out](export.md). What an AI said about your mail is in [Chat](chat.md), and so in a backup, until you delete that conversation.

## Take one away

**Take it away** removes the app password, the calendars that came with it, and everything that was read. Your mail and your calendars stay as they are. Then delete the app password where you made it.

If the page says that the list can't be read, see [When something is wrong](trouble.md#a-list-cant-be-read).
