---
title: Your first day
description: Five things to try after installing
sidebar:
  order: 5
---

Here are five things to try after a clean install, using an invented garden project as the example. You can do them in any order.

## 1. Sign in on your phone and add it to the home screen

Open AGNTI in your phone's browser and sign in. You land on **Today**, the first tab, with the morning brief at the top and what needs you below. On a phone the tabs sit in a bar at the bottom: **Today**, **Chat**, **Projects** and **Work**.

Use your browser's menu to add AGNTI to your home screen, then open it from there like any other app.

## 2. Say a decision in Chat and keep it

Open **Chat** and type a decision for your garden, for example: "We will grow tomatoes in the raised bed by the shed."

Choose **Decision** with the buttons above the box. On a narrow screen the same choice sits in the **Kind** menu. Press **Keep**.

What you'll see: the decision appears in the list at once, marked **Keeping…**. When it is saved it shows **Kept** with its kind. It is stored in your record with the source **Said in AGNTI**. If you change your mind, press **Undo** within five minutes. You can find it again with **Find in your record** in the top bar. See [Using the Record](/use/record/).

## 3. Ask a question and see its source

Answers need a model set up on the same machine with `AGNTI_MODEL`; see [Using Chat](/use/chat/). Once it is, open **Chat** and leave the kind as **No kind (ask)**. Type a question, for example: "Where are we growing tomatoes this year?" Press **Ask**.

What you'll see: your question appears in the list, then the answer fills in as pieces arrive. Citations such as `[1]` show inline, and the sources the answer used are listed underneath, sorted by number. An answer is not kept in your record. If no model is set, the screen says: "Chat is not set up on this machine yet."

## 4. Start a £0 research job on Work and watch its steps

Open **Work** and press **New job**. Give it a title such as "Plan the spring planting", write what to do, choose the **research** lane under kind of work, and set the most it may spend to **0**. Press **Start job**.

What you'll see: the sheet closes and the job is saved and waits as **queued**. A budget of £0 spends nothing, so it does not ask for approval.

Running a job on the Workshop machine is **Planned**. A job only runs once the workshop link is set; see [the workshop link](/run/helper-link/). Once it runs, press its card on **Work**: the detail sheet shows its state, what it has spent, a progress bar for its budget, and its steps, newest first. See [Work](/use/work/).

## 5. Set up Face ID for approvals

On your phone, open **Account** and choose **Face ID for approvals**. Give the Face ID a name and follow the prompt to save it.

What you'll see: from then on, pressing **Approve** on a spend request in **Work** asks for Face ID and records the answer as coming from a passkey. **Refuse** and approval when no Face ID is set up use your signed-in session instead. Only a job with a budget above £0 asks for approval. Face ID uses the server's relying party and origin settings; see [Approvals](/use/approvals/).

<!-- checked against the code: 17th December -->
