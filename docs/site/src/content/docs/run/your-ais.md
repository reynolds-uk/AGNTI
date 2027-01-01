---
title: Your AIs
description: Connect a plan you already pay for or any AI with a key, choose who answers Chat, and decide what each one may see.
sidebar:
  order: 3
---

Open **System**, then **Your AIs**. Adding an AI is a setting, never code.

## Three kinds

| Kind | What you do | Who bills you |
|---|---|---|
| Local AI | Nothing more, once a model server runs on the computer AGNTI runs on. See [Models and providers](/run/models/) | Nobody, unless you set that server up to pass questions on to a company |
| A plan you already pay for | Put the company's own tool on that computer and sign in to it. AGNTI asks the tool; it never sees or keeps your sign-in | Your plan |
| Any AI with a key | Choose **Add an AI with a key**, pick the company or type an address, and paste the key | The company, for each use |

## Who does what

**Everyday chat** can be answered by any AI you connect. Change it on this page, or press the name at the top of Chat.

**Research** is done by the local AI only, and you choose who does **building software** for each change, on Work.

If the AI you chose cannot answer, Chat says why, in the company's own words when there are any. At a limit it asks another AI in its place only when **Let another AI take over** is on, and only with a plain question.

**A Go plan needs a model.** Without a sign-in, or without a model of the plan, that company's tool turns to free models, and some of those may keep what you type. So AGNTI asks it nothing until you have signed in and chosen one of the plan's models.

## What each one may see

The local AI is told where your projects stand and reads the notes that match your question. Every other AI starts with **Keep private**: it is sent what you type in Chat and nothing from your record.

**It may read them** lets one AI have what AGNTI knows of your work that bears on each question: where your projects stand, what you did lately and notes, up to 6,000 words. It may also [write where a project stands](/use/projects/#where-it-stands), from up to 20,000 words of that project. You are asked first, for each AI. What was sent cannot be taken back.

| Always true | |
|---|---|
| Notes marked confidential | Never sent to any AI |
| What was said before in a conversation | An AI is shown only its own earlier answers, never another's, and those written with your notes only while it may read them. The local AI may read the whole conversation, because nothing leaves your computer |
| The question itself | Sent, always. Do not type what the company should not have |
| Pictures and files you add to a question | Sent to the AI that answers. No other outside AI is given them; the local AI may read them later in the same conversation. They go again with your next questions in that conversation, because an AI keeps nothing between questions |

## Which ones can see a picture

| Who answers | Pictures in Chat |
|---|---|
| The local AI | Yes, when its model can see. Many small ones cannot, and the answer then says so |
| A plan you pay for, through its company's own tool | Some. When the tool takes none from AGNTI, Chat says so before you send |
| An AI with a key | Yes, when its model can see |

Every one of them can be given files of words.

## Your monthly limit

An AI you added with a key is billed for each use. AGNTI keeps one figure for the month and stops before it is passed. It is £10 to begin with. Change it on **Work**: press the line about spending under the title. At £0 nothing that is paid by use is asked.

1. When you add an AI with a key, say what it costs: the two prices for a million tokens on the company's price page. A company that lists its prices fills them in for you. Without a price the AI is not asked, apart from the short question that tries it.
2. Before each question, AGNTI works out the dearest the answer could be and sets that much aside. If it does not fit under the limit, nothing is sent and Chat says so.
3. Afterwards, what the company says was used takes its place. When the company does not say, the dearest stays counted. An AI that thinks at length can cost more than could be worked out before, so one question can pass the limit, and the next is refused.

| | |
|---|---|
| What counts | Every question to an AI with a key: Chat, where a project stands, and standing jobs. What jobs on a second computer spent counts too |
| What does not | Plans you already pay for, the AI on your own computer, and anything you do outside AGNTI with the same key |
| Dollars | Companies charge in dollars. AGNTI counts a dollar as a pound, so it stops a little early |
| When it starts again | On the first of the month, in UTC |

The count is kept in `ais/spent.json` beside your record. If that file cannot be read, nothing that costs money is asked. If it is gone, the limit is £0 until you set it again. A company's own tool that is signed in with a key, not a plan, is not asked at all, because nothing could stop what it costs. The limit rests on the prices you gave, so change them when the company does. Set a limit on the company's own site as well if it has one.

## Where a key is kept

A key is kept in a file of its own in the `ais` folder beside your record, readable only by the user AGNTI runs as. It is not in the record, in a backup of the record, in a reply or in a log, and the app never shows it again. It is not encrypted by AGNTI; the computer's own disk encryption covers it.

A key is only sent to an `https` address, or to the same computer. The address of an AI cannot be changed once it is added: take it away and add it again. A new key replaces the old one only when the AI has answered one short question with it; if no model is chosen yet, it is only checked against the company's list of models. **Take it away** deletes the key from your computer; cancel it on the company's site too.

## Use a plan you already pay for

This needs one more part, the AI door, on the computer AGNTI runs on. On a Mac, `./setup` starts it. It is not ready for Linux yet.

The door runs a company's own tool, installed and signed in by you. If you already use that tool in Terminal, there is nothing more to do. `./setup` runs the door as you, and the door puts the Mac's own sandbox round every tool. The wall keeps the tools it starts out of your record, AGNTI's keys, and private folders such as Documents, Desktop, Downloads and `.ssh`. `./setup` tries the wall first, and leaves the door off if it does not hold.

**What this wall does not do.** The tools can still read other files of yours, as they can when you run them in Terminal. Copies of your record are covered in the data folder, `~/agnti-backups` and `~/.agnti-backups`, and nowhere else. A tool set on getting out might find a way, because it runs as you. AGNTI also turns each tool's own powers off and stops one that uses them. For a stronger wall, run the door as a user of its own.

AGNTI and the door each prove that they hold the same password, and never send it. The tools it knows, what each may still do by itself, how to install and sign in to each, and how to start it are in `packages/engines/AI-TOOLS.md`.

| Setting | What it is |
|---|---|
| `AGNTI_AI_DOOR_URL` | Its address on this computer, such as `http://127.0.0.1:4910` |
| `AGNTI_AI_DOOR_TOKEN_PATH` | A file with its password that only AGNTI's user can read |

The tests run stand-ins in place of the tools. Two of the four plans have also answered on real accounts, and the README says which.

## When the list cannot be read

The list is `ais/ais.json` in the data folder. If any part of it is damaged, or other users could read it, AGNTI leaves it alone, Chat does not answer, and the page says so. Mend the file, or move it away to start a new list, and start AGNTI again.
