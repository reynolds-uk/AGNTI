# Build software

Say what should change in one of your own products. An AI makes the change on a copy, your own checks run on it, and you decide. Nothing goes into your code until you press **Put it in**.

## Before the first one

You need three things, and AGNTI asks for the last two when they are missing:

1. An AI that builds: Claude, OpenCode Go or ChatGPT from a plan you pay for, or [Goose](connect.md#goose-for-building-with-a-model-of-your-own) with a model on your own computer. [Connect an AI](connect.md) says how.
2. The project's address on GitHub. There has to be some code in it already.
3. A key to GitHub. The sheet links to the page where you make one, and says what to choose there. Give it only the projects AGNTI may work on, and only **Contents: Read and write**.

The key is kept in a file on your own computer that only you can read. It is sent to GitHub and nowhere else. AGNTI tries it before any work begins, so you find out at once when it has run out or may only read.

## Add several projects at once

On Work, press the three dots and **Your code and its key**. With a key in, the sheet lists your projects on GitHub that AGNTI doesn't know yet, the one you worked on last first. Tick the ones it may work on, say which project here each belongs to, and add them in one go. Without a key, put in the key alone and the list appears.

One that the key may not change says so, and the others go on. AGNTI reads the list when you open the sheet, and keeps nothing of what you don't tick.

## Begin small

For the first one, choose a small change to words or a colour, in a project that uses npm and has a check or two, or on a site of plain pages, which you can look at first.

## Ask for a change

1. Open **Work**, press **New**, and choose **A change to your code**. After the first one you can also begin in Chat: [see below](#from-a-conversation).
2. Say what should change, as you would to a person: "Add a discount code to the checkout. SAVE10 takes 10% off the whole basket."
3. Choose the project it is for. **A new project** makes one, named after the code.
4. Press **Build it**. You can close the app. Today tells you when it is ready.

Changes to different projects are made side by side: up to three on a computer with 16 GB of memory, and two with 8 GB. Each project has one at a time, so a second change to the same one waits its turn. While one is being made you can pause it, say more or stop it, and put the ones that wait in another order. [Work](work.md) says how.

## A big job

The AI gets 20 minutes for one go at a change, and as much use as 100 questions. When that is over, or the plan's limit is reached, the change waits for you. For something bigger, tick **Keep going by itself** in the sheet:

- **It goes on from where it was cut off:** at once after it ran out of time, after ten minutes when the AI's company has trouble, and after a limit when the plan has room again. What you keep of the plan [for yourself](proof.md#use) stays yours. The page says when it goes on.
- **It stops for you** after nine goes, after about as much use as 300 questions, when a try got no further than the one before, or when the plan opens later than a day from now.
- **Carry on now** and **Leave it paused** are on its page. **Pause all** holds it as well.
- You are told once, when it is ready or needs you.

Your checks still run at the end, and nothing goes in without your yes. A job that you can cut into two changes is easier to look through than one big one.

## Ask before you change

In Chat, press **Code** and [ask about the project](chat.md#ask-about-your-code) first: how something works, or what a change would touch. **Build this** stands under the answer.

## From a conversation

Talk a change through in Chat first, if you like. Then press the three dots under an answer, and **Build this**.

Your question stands in the box. Under it is **From your conversation**, with what the last three answers said, in pieces. Press the headline or the sentence you chose, and it is added to the box. Change it or take it out as you like: only what stands in the box is sent, and nothing is built until you press **Build it**.

If a piece came from an answer that was written from your notes, the sheet says so. Take out what the AI that builds should not read. Answers about a mail, an event or a file you added are not offered.

## Look at it

The page of a change says:

- **What is different**, in plain words from the AI that made it.
- **Whether your checks pass.** A check that failed before the change is told apart from one the change broke.
- **The page itself**, for a site of plain pages (HTML files that need no building). When the project has no checks of its own, it is open already; otherwise press **See the page**. You look at it as it is now and with the change, on a desk's width and a phone's. It is drawn on your own computer. Its links, forms and scripts don't work there, and nothing from other sites is shown.
- **The code**, line by line, if you want to read it.

**The first change to a project goes on a branch.** Your main code stays as it is while you find out what a change sets off there, such as a site that publishes itself. The button says **Put it on a branch**, and the way straight in is behind the three dots. Afterwards press **Put it in** on the same page.

Then choose:

| Press | What happens |
|---|---|
| **Put it in** | It goes into your main code (the main *branch*), as one change (a *commit*). If your site publishes itself from there, it goes live |
| **Ask for a change** | The AI goes on from this change |
| **Put it on a branch**, behind the three dots | It goes into a copy of its own beside your main code, for you or somebody else to look at first. To let it in, press **Put it in** on this page, or open it on GitHub and press **Create pull request**, then **Merge pull request** |
| **Throw it away**, behind the three dots | It is gone, and your code was never touched |

From a branch, AGNTI puts in the change as it was made here. If somebody changed the branch on GitHub, merge it there.

If somebody changed the code in the meantime, AGNTI doesn't put yours over it. It says so, and you can use a branch, or press **Ask again on the newest code**.

Some projects on GitHub take nothing into their main code directly. Then only the branch works, and the page says so.

**Is your site published by a service that follows your code?** Then **Put it in** publishes it. Many of them also build a preview of every new branch, and some count that against your plan. AGNTI's branches all begin with `agnti/`, so you can leave them out there.

When a change is put in, a note about it goes into the project, so any AI you ask later knows.

## The checks

AGNTI runs the ones your project names itself: types, style and tests, from `package.json`. A project with TypeScript that names no check of its types gets TypeScript's own, where that passes on your code as it is. To choose your own, press the three dots at the top of Work and **Your code and its key**, pick the project and write one command on a line.

What the checks say goes back to the AI, which gets three tries.

**Checks run without the internet**, and without a network at all. A test that starts a small server on your own computer fails there. Leave such a test out of the list. A test that needs one of your secrets fails too, because AGNTI has none of them.

A check gets ten minutes. One that never ends, because it keeps watching the files, is not run a second time. Name one that ends.

Where no check can run, the page says that nothing has tried the change out. A site of plain pages often has none: look at the page instead. You can still put it in.

## When something is in the way

| The page says | What to do |
|---|---|
| The key was refused | Make a new one. Its box is under **A change to your code**, and under **Your code and its key** on Work |
| The key may read but not change | On GitHub, open the key and set **Contents** to **Read and write** |
| The project has another name | Press **Your code and its key** on Work, pick the project and change its address |
| It failed, or you stopped it | Press **Do it again**, or **Ask in other words** |
| It is paused, and you did not pause it | Its AI reached a limit or ran out of time, or AGNTI was restarted. Press **Carry on**. For next time, there is [**Keep going by itself**](#a-big-job) |

## What keeps it safe

- The AI is given your words and this project's code. It is given none of your notes, and it doesn't see your GitHub key.
- It works on a copy in a folder of its own, which goes away afterwards. Each check gets a new copy too.
- It can't change git's own files, `.github` and other build services' folders, the settings files of package programs such as `.npmrc`, or the settings folders of AI tools.
- Packages are fetched with their own install scripts switched off.
- What you see on the page is worked out by AGNTI from your real code, not taken from the AI. A very long file is shown in part, and the page says so before you put it in.

**What this does not do:** it doesn't tell you that the code is good. Checks find what they were written to find. The AI can change `package.json` and the settings of whoever hosts your site, like any other file, so look at those when they are in a change. For anything that takes payments or holds other people's details, have somebody read it.

## What it can't do yet

- Building works on a Mac only.
- AGNTI builds behind walls, and tries them on your Mac first. If one doesn't hold, nothing is built, and the sheet says why. ChatGPT brings a wall of its own. On a clean Mac it held, but work on code with ChatGPT's newest program did not get through yet. That is mended, and has not been seen on a Mac again.
- A project that fetches its packages with Bun alone, or with Yarn 2 or later, can't be built.
- When the app is in a folder of its own and there is no `package.json` at the top, its packages are not fetched, so its checks can't run.
- Your code must be on GitHub, and a change is text: no pictures and no renamed files.
- It has been tried with stand-ins, on more than twenty made-up projects that are like real ones. No real project has been changed with it yet.
