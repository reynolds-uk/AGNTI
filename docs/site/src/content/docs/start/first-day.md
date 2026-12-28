---
title: Your first day
description: Five things to try after installing
sidebar:
  order: 5
---

Here are five things to try after a clean install, using an invented garden project as the example. Do step 1 first so you are signed in; after that you can do the rest in any order.

## 1. Sign in on your phone and add it to the home screen

The server listens on the Record machine only and speaks HTTP by default. To open AGNTI from a phone, first put it behind your own HTTPS proxy, set `AGNTI_ORIGINS` to that exact `https://` origin and `AGNTI_SECURE=1`, and restart the server. AGNTI does not set up HTTPS, a certificate or your Mac's network and firewall settings for you; see [Configuration](/run/configuration/) and the optional settings in [Get started](/start/install/). You can also skip the phone for now and open `http://127.0.0.1:4317` in the browser on the Record machine.

Open the HTTPS address in your phone's browser and sign in with the code from `sign-in-code.txt`; see [Signing in](/use/sign-in/).

What you should see: you land on **Today**, the first tab, with the morning brief at the top and what needs you below. On a phone the tabs sit in a bar at the bottom: **Today**, **Chat**, **Projects** and **Work**.

Use your browser's menu to add AGNTI to your home screen, then open it from there like any other app. Adding to the home screen is your phone browser's own feature; AGNTI cannot do it for you.

If it goes wrong: the page does not load in the phone's browser. Check the HTTPS proxy, that `AGNTI_ORIGINS` names the exact `https://` address you opened, and that the Mac's firewall allows the connection.

## 2. Say a decision in Chat and keep it

Open **Chat** from the tab bar and type a decision for your garden, for example: "We will grow tomatoes in the raised bed by the shed."

Choose **Decision** with the buttons above the box. On a narrow screen the same choice sits in the **Kind** menu. Press **Keep**; the arrow button is labelled **Keep** once a kind is chosen.

What you should see: your words appear in the list at once, with **Keeping…** beneath them. When the item is saved it shows **Decision** and **Kept**, and a toast says **Kept as a decision**. It is stored in your record with the source **Said in AGNTI**. If you change your mind, press **Undo** within five minutes. You can find it again with **Find in your record** in the top bar on Chat, or the search button there on a phone. See [Using the Record](/use/record/).

If it goes wrong: pressing the button asks a question instead of keeping your decision. No kind is chosen, so the button says **Ask**; choose **Decision** so it says **Keep**, then press it again.

## 3. Ask a question and see its source

Answers need a local model on the Record machine, named by `AGNTI_MODEL`. AGNTI does not install, start or provide a model for you: run a model server on the same machine, set `AGNTI_MODEL` to its model name (and `AGNTI_MODEL_URL` if it does not use the default `http://127.0.0.1:11434`), and restart the server. See [Models and providers](/run/models/), [Using Chat](/use/chat/) and the optional settings in [Get started](/start/install/).

Once it is set, open **Chat** and leave no kind chosen. On a narrow screen the kind menu says **No kind (ask)**, and the arrow button says **Ask**. Type a question, for example: "Where are we growing tomatoes this year?" Press **Ask**.

What you should see: your question appears in the list, then the answer fills in as pieces arrive. While the first words are on their way the answer area says **Thinking…**; while an answer is being written you can press **Stop**. When the answer finishes, each citation in the text becomes a source tag showing the item's kind and day, and pressing a tag opens its source card. The sources the answer used are listed underneath, sorted by number. An answer is not kept in your record. If no model is set, the screen says: "Chat is not set up on this machine yet."

If it goes wrong: the answer area says `The model is not running.` and offers **Try again**. Nothing answered at `AGNTI_MODEL_URL`; start your local model server, or correct the address, and restart the server. If the screen names a refused setting, fix the setting it names and restart.

## 4. Start a £0 research job on Work

Open **Work** and press **New job**. Give it a title such as "Plan the spring planting", write what to do, choose **Research** under **Kind of work**, and set **Most it may spend (£)** to `0`. Press **Start job**.

What you should see: the sheet closes, a toast says **Started**, and Work switches to **Running**. Your job card shows **Queued** with the **research** lane and a budget bar reading £0.00 of £0.00. A budget of £0 spends nothing, so it does not ask for approval and does not wait under **Needs you**.

Press the job card to open its detail sheet. Today the job stays **Queued**: running a job on the Workshop machine is **Planned**. A job only leaves the queue once the workshop link is set, and the helper's real engines are **Planned**; see [The helper link](/run/helper-link/). The detail sheet shows the job's status, what it has spent, its budget bar and a **Steps** section, which says **No steps yet.** until a job runs. When jobs run (**Planned**), the same sheet will show the job's steps newest first, up to 50 with a line for any earlier steps. See [Work](/use/work/).

If it goes wrong: **Start job** does nothing but shows a message under a field. The title and what to do are required, and the amount must be a number from £0 to £50 (write `0`, not `£0`). Fix the field and press **Start job** again.

## 5. Set up Face ID for approvals

Face ID runs in the phone browser and uses the server's HTTPS origin. The app must be served over HTTPS with that origin listed in `AGNTI_ORIGINS`; AGNTI does not set up HTTPS, a certificate or your phone's Face ID for you. See [Configuration](/run/configuration/) and [Approvals](/use/approvals/).

On your phone, open the account sheet with the account button in the top bar (the person icon) and choose **Face ID for approvals**. Give this phone a name from 1 to 40 characters in **Name for this phone** (it starts as **This phone**), choose **Set up Face ID**, and follow the browser and phone prompt to save it.

What you should see: the sheet says **Face ID is set up. Approving a spend on this phone will ask for it.** and closes. From then on, pressing **Approve** on a spend request in **Work** asks for Face ID and records the answer as coming from a passkey. **Refuse**, and approval when no Face ID is set up, use your signed-in session instead. Only a job with a budget above £0 asks for approval; start one to see it under **Needs you**. Face ID uses the server's relying party and origin settings; see [Approvals](/use/approvals/).

If it goes wrong: the button is disabled and the sheet says **This browser can't use Face ID, so approvals here go through without it.**, or saving fails with **Could not add this Face ID**. The usual cause of a failed save is that the page is not served over HTTPS at an origin listed in `AGNTI_ORIGINS`. Set `AGNTI_ORIGINS` to that exact `https://` origin and `AGNTI_SECURE=1`, restart the server, and try again. If the button is disabled, this browser on this phone cannot use Face ID at all.

<!-- checked against the code: 18th December -->
