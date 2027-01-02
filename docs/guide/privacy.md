# What each AI may see

| | The AI on your computer | An AI you allowed | Any other AI |
|---|---|---|---|
| The question you ask it | Yes | Yes | Yes |
| Your notes and projects | Yes | What bears on the question | No |
| Notes marked confidential | No | No | No |
| [Your calendar](calendar.md), a week of it | Yes | Only an account you switched on for that | No |
| [Your mail](mail.md): who waits, and a few mails you ask about | Yes | Only an account you switched on for that | No |
| [A recording](recordings.md): the words, never the sound | Yes | The one you have it read | No |
| What it said before in the conversation | Yes | Yes | Yes, unless it rests on notes |
| What another AI said before | Yes | No | No |

## Allow one

Open the AI under **Your AIs** and choose **It may read them**. AGNTI asks once more and says how much can go: up to 6,000 words with each question, and up to 20,000 words of a project when it writes where that project stands. It does that for each project with enough in it, one after another, and **Read them all** asks for it at once. Choose **Keep private** to stop. What was sent can't be taken back.

## What it looks up

No AI looks anything up on the web unless you press [**Web**](chat.md#look-something-up-on-the-web) or set a standing job on it. What an AI knows can end up in what it searches for, so such a question goes without your notes, files and project names, also to an AI that may read them.

Later questions without the web can be answered from those pages and your notes together. A page can hold words meant to mislead an AI, so in such an answer the whole address stands beside each link: look at it before you press.

## Your calendar and your mail

Allowing an AI to read your notes doesn't show it these. You switch them on account by account, under **System**, **Mail and calendars**. The AI is then told a little [of the calendar](calendar.md#who-may-see-it) or [of the mail](mail.md#who-may-see-it) with each question. What is marked as private is left out, and Google AI is never told of your mail. When you switch one off again, what was said with it is no longer passed on to that AI either.

## Between one AI and another

What you say to one AI isn't passed to another company's, also not by way of a project's summary: an AI that may not see one of the conversations a summary was made from isn't shown that summary.

In Chat you can [ask a second AI](chat.md#ask-a-second-ai) the same question. It gets the question and its files, not the first AI's answer.

An answer that you [keep as a note](notes.md#keep-an-answer) is a note from then on, and goes to every AI that may read your notes.

## When you have software built

The AI you chose for it is sent the code of that one project and your words. It is sent none of your notes. With Goose, that AI is a model on your own computer, and the code goes nowhere. See [Build software](building.md).

It is the same when you press [**Code**](chat.md#ask-about-your-code) in Chat, with one difference: an AI that may read your notes is given those on that project as well. The answer comes to you alone, and the AI is given nothing to look on the web with.

## What a company does with it

That is between you and the company, under the terms of your plan or key. Some free models keep what you type. AGNTI never moves you from a plan to a free model.

## What AGNTI itself sends

Nothing. There is no usage data and no account with us. It connects to the AIs you chose, to the service that brings your notices if you turned them on, to GitHub and the places your project's packages come from if you have software built, to the addresses of the calendars you added, and to the mail and calendar servers of the accounts you connected. Once a day it fetches the list of facts about AI plans from routes.sh: it asks for one file, the same for everyone, and says nothing of you. `AGNTI_PLAN_FACTS=off` in the settings file turns that off. When you connect ChatGPT or Claude, AGNTI fetches the program [Routes](proof.md#see-what-is-left-with-routes) from routes.sh, unless you leave it out. It asks the programs of your plans what is left, on that computer, and they ask their companies. It is told nothing of your notes. When you install a program or fetch a model, it comes from the address that is shown.

[A notice](phone.md#notices) is carried by the maker of the phone or the browser: Apple for an iPhone, Google for Chrome. It is encrypted on your computer, and only your device can open it. The maker learns that a notice was sent, when, and from which internet connection, and not what it says. Inside is one of a few fixed titles, such as "A job finished", and which page to open. There is never a word of a note, a project or a job.

If you also have notices sent to an address in the settings file, whoever runs that service can read the title and the page.
