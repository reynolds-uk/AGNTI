---
title: Standing jobs
description: Ask for something once, and have it done again at the time you set
sidebar:
  order: 4
---

A standing job is something you ask for once and AGNTI does again and again. "Every Monday at seven, tell me what changed at these three competitors" is one. So is "Every Friday, what are my latest decisions, and what is outstanding?" You find them at the top of **Work**.

## Make one

1. Open **Work** and press **New standing job**, or press one of the three examples.
2. Say what it should do, in your own words.
3. Choose where it looks: **My notes** or **The web**.
4. Choose when it runs: every day, every weekday, one day a week or one date a month, at a time on the clock of the computer AGNTI runs on. A date goes up to the 28th, so that every month has it.
5. Press **Start it**.

It runs once straight away, so you see what it gives, unless it was made from an answer that counts as its first. If another job is running just then, it waits for you to press **Run it now**. It only takes its place in the week after a run that worked. If the first run fails, the job says why and waits for you to press **Run it now**.

## Make one from an answer in Chat

Under an answer in Chat, **More** holds **Ask this again regularly**. Under the newest answer from the web it stands in words. It opens the same form with the question, the conversation's project, the AI that answered and where it looked filled in. The time is Mondays at 07:00, or what the question says: "every morning", "on Fridays at 4", "this month".

- The answer counts as the job's first when nothing was changed in the question, the project, the AI or where it looks, the same model still answers, and the answer had no file, no earlier turn, and no calendar or mailbox the job would not be told of. It is copied into the job's conversation with the notes it rests on, the job is not run at once, and the next run is told what it said. The copy stays when the first conversation is deleted.
- Otherwise the job runs once straight away, and the form says what the answer had to go on that the job won't have.
- A question that leans on the one before it is not started as it is. When the question before it is the first of the conversation, and the same AI was asked it in the same project and in the same way, the two are asked together. When not, the form asks for the missing words. This is judged by plain rules for English, without an AI.
- When a job with the same words, project and place to look is there already, it opens and no second one is made.

The app reads `GET /api/standing/from/<conversation>/<turn>`, and sends `from` with `POST /api/standing`.

## Read what it wrote

What it wrote waits on **Today**, under what needs you, until you open it. It opens in Chat as a conversation of its own, and you can ask on from there. With phone notices set up, a fixed notice says that a job finished; it does not say which or what.

A job is shown what it said last time, and is asked to say what changed since. When its conversation is full, it begins a new one.

## Who does it, and what it is sent

| Where it looks | What the AI is sent | Which AIs can |
|---|---|---|
| **My notes** | Your question and what bears on it in your notes, never a confidential one | The AI on your own computer, or one you allowed to read your notes |
| **The web** | Your question and none of your notes | One whose own program can search the web. The form says which |

A job on the web is given no notes because what an AI knows can end up in what it searches for.

The AI is the one you chose when you made the job. It does not change when you choose another one for Chat. An AI on your own computer and a plan you already pay for add nothing to a bill. An AI you pay by use stops at your [monthly limit](/run/your-ais/#your-monthly-limit). A plan's tool that is signed in with a key cannot run one, because AGNTI cannot see what that costs. This is looked at again before every run.

## Pause, run now, or end

Press a job to see it. **Run it now** runs it outside its times. **Pause** stops it until you press **Let it run**. **End it** ends it for good, and what it wrote stays in Chat until you delete it there.

- One job runs at a time, and Chat goes on working meanwhile.
- If the computer was off when a job was due, the job runs once when AGNTI starts, however many times it missed.
- If a run fails, the job says why, tries once more an hour later, and then waits for its next time. If the program that runs the AI cannot be reached, it tries every ten minutes. A job that has never worked does neither, and waits for you to press **Run it now**.
- There can be 30 at once.

## Not yet

- Looking at the web has been tested with a stand-in for the AI's program, and not yet with a real account.
- A job cannot use your notes and the web together.
- Standing jobs do not change anything: they read and write an answer. [Schedules](/use/schedules/) are the older kind, which start a job on a second computer.
