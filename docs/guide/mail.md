# Your mail

A hundred mails a day, and a few of them wait for you. Connect a mailbox, and [Today](today.md) shows who.

AGNTI only reads. It can't send, answer, move or delete a mail, and it never marks one as read. This is new, and has not been used with a real mailbox yet.

## Connect one

You need an **app password**: a password you make for one program, and can take back without changing your own. **Never give AGNTI your ordinary password.**

1. Make an app password where you keep your mail.
2. In AGNTI, open **System**, then **Your mail**, and press **Connect a mailbox**.
3. Type your address and the app password.

| Your mail | Where to make an app password |
|---|---|
| **Gmail** | `myaccount.google.com/apppasswords`. Switch on 2-Step Verification first. A work or school account may not have this page |
| **iCloud Mail** | `account.apple.com`: **Sign-In and Security**, then **App-Specific Passwords**. Two-factor authentication must be on |
| **Yahoo Mail** | Your Yahoo account: **Security**, then **Generate app password** |
| **Another one** | Look for "app password" in its settings. If AGNTI doesn't know the provider, it asks for the name of the mail server, which your provider's help calls the IMAP server |

You can have 5 mailboxes. If you have an address at a domain of your own, AGNTI finds out who keeps its mail. For a work address, your company may not allow this.

**It can't be done with Outlook, Hotmail, Live or Microsoft 365.** Microsoft no longer lets a program in with a password. Proton Mail doesn't work yet either.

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
| **An AI of a company** | Nothing, until you do both: allow it to read your notes, and choose **AIs you allowed may see it** on that mailbox |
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

**Take it away** removes the app password and everything that was read. Your mail stays as it is. Then delete the app password where you made it.

If the page says that the list can't be read, see [When something is wrong](trouble.md#a-list-cant-be-read).
