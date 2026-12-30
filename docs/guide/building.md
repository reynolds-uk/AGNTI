# Build software

Say what should change in one of your own products. An AI makes the change on a copy, your own checks run on it, and you decide. Nothing goes into your code until you press **Put it in**.

## Before the first one

You need three things, and AGNTI asks for the last two when they are missing:

1. An AI from a plan you pay for: Claude, OpenCode Go or ChatGPT. [Connect an AI](connect.md) says how.
2. The project's address on GitHub.
3. A key to GitHub. The sheet links to the page where you make one, and says what to choose there. Give it only the projects AGNTI may work on, and only **Contents: Read and write**.

The key is kept in a file on your own computer that only you can read. It is sent to GitHub and nowhere else.

## Ask for a change

1. Open **Work** and press **New change**. In Chat, type it and press **Build this**.
2. Say what should change, as you would to a person: "Add a discount code to the checkout. SAVE10 takes 10% off the whole basket."
3. Press **Build it**. You can close the app. Today tells you when it is ready.

One change is made at a time.

## Look at it

The page of a change answers these, in this order:

- **What is different**, in plain words from the AI that made it.
- **Whether your checks pass.** A check that failed before the change is told apart from one the change broke.
- **The code**, line by line, if you want to read it.

Then choose:

| Press | What happens |
|---|---|
| **Put it in** | It becomes one commit on your main branch. If your site publishes itself from there, it goes live |
| **Ask for a change** | The AI goes on from this change |
| **Put it on a branch** | It goes on a branch of its own, and main stays as it was |
| **Throw it away** | It is gone, and your code was never touched |

If somebody changed the code in the meantime, AGNTI doesn't put yours over it. It says so, and you can use a branch or ask again.

When a change is put in, a note about it goes into the project, so any AI you ask later knows.

## The checks

AGNTI runs the ones your project names itself: types, style and tests, from `package.json`. To choose your own, press **Your code** on Work, pick the project and write one command on a line.

What the checks say goes back to the AI, which gets three tries.

**Checks run without the internet**, and without a network at all. A test that starts a small server on your own computer fails there. Leave such a test out of the list.

## What keeps it safe

- The AI is given your words and this project's code. It is given none of your notes, and it doesn't see your GitHub key.
- It works on a copy in a folder of its own, which goes away afterwards. Each check gets a new copy too.
- It can't change git's own files, `.github` and other build services' folders, the settings files of package programs such as `.npmrc`, or the settings folders of AI tools.
- Packages are fetched with their own install scripts switched off.
- What you see on the page is worked out by AGNTI from your real code, not taken from the AI. A very long file is shown in part, and the page says so before you put it in.

**What this does not do:** it doesn't tell you that the code is good. Checks find what they were written to find. The AI can change `package.json` and the settings of whoever hosts your site, like any other file, so look at those when they are in a change. For anything that takes payments or holds other people's details, have somebody read it.

## What it can't do yet

- Building works on a Mac only.
- ChatGPT keeps its own wall round what it runs. After `setup`, AGNTI tries that wall on your Mac too, and lets ChatGPT build only if it holds. This has not been tried on a real Mac yet. Claude and OpenCode Go don't depend on it.
- AGNTI tries its walls on your Mac each time it starts. If one doesn't hold, nothing is built, and the sheet says why.
- A project that fetches its packages with Bun, or with Yarn 2 or later, can't be built.
- Your code must be on GitHub, and a change is text: no pictures and no renamed files.
- It has been tried with stand-ins. No real project has been changed with it yet.
