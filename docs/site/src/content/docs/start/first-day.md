---
title: Your first day
description: Five things to try after installing
sidebar:
  order: 5
---

Here are five things to try after a clean install, using an invented garden project as the example. Sign in on the machine AGNTI runs on, at `http://127.0.0.1:4317`, as [Get started](/start/install/) shows. Then do steps 1 and 2. Step 3 starts a job that nothing runs yet, and steps 4 and 5 need a phone, so leave those until later.

## What Today shows first

A new record opens Today on **Welcome to AGNTI**, one sentence on what AGNTI is for, and the few things worth doing first. Once any of them is done, the welcome makes way for the heading **Start here**. The rows, in order, are:

1. **Keep a note** — opens the add a note sheet.
2. **Bring in notes you already have** — opens the sheet that [brings in text or Markdown files](/use/bring-in-notes/).
3. **Look around with the sample** — loads [a made-up garden project](/use/packs/#the-sample-pack) and opens it. Its own page takes it out again.
4. **Ask a question** — opens **Chat** when a chat model answers. When none does, the row says **First choose who answers.** and opens **Your AIs** in **System**.
5. **Set up Face ID or Touch ID** — marked **Optional**, and shown only where the device can do it.

A done row shows a tick and can still be opened. **Hide** puts the whole group away on this device for good. When something of your own is in the record and you have asked a question, one line takes its place for the rest of that day: **The first steps are done. Today will show what needs you.** See [Today](/use/today/#the-start) for what ticks each row.

## 1. Say a decision in Chat and keep it

Open **Chat** from the tab bar and type a decision for your garden, for example: "We will grow tomatoes in the raised bed by the shed."

Choose **Decision** with the buttons below the box. On a narrow screen the same choice sits in the **Kind** menu. Press the arrow button; it is labelled **Keep** once a kind is chosen.

What you should see: your words appear in the list at once, with **Keeping…** beneath them. When the item is saved it shows **Decision** and **Kept**, and a toast says **Kept as a decision**. It is stored in your record with the source **Said in AGNTI**. If you change your mind, press **Undo** within five minutes. You can find it again with **Search** in the side bar on a desk, with the search button labelled **Find in your record** in the top bar on Chat on a phone, or with the command palette (`⌘K` or `Ctrl+K`). See [Using the Record](/use/record/).

If it goes wrong: no kind is chosen, so the arrow button is labelled **Ask**, and pressing it sends your words as a question instead of keeping them. Type your words again, choose **Decision** so the button is labelled **Keep**, then press it.

## 2. Ask a question and see its source

Answers need an AI. If you have not chosen one, open **System**, then **Your AIs**. Until then Chat says "To ask a question, first choose who answers, in Your AIs." and you can still keep notes in it.

Once it is set, open **Chat** and leave no kind chosen. On a narrow screen the **Kind** menu says **No kind (ask)**, and the arrow button is labelled **Ask**. Type a question, for example: "Where are we growing tomatoes this year?" Press **Ask**.

What you should see: your question appears in the list, then the answer fills in as pieces arrive. While the first words are on their way the answer area shows a loading skeleton; while an answer is coming you can press **Stop**. Each citation in the text is a numbered button; pressing it opens its source item, and focusing or pressing it shows the item's kind and day. When the answer finishes, the sources it used are listed underneath, sorted by number. The conversation is kept until you delete it; an answer does not become an item in your record. If no model is set, the screen says what Chat needs, as above, and links to **System**.

If it goes wrong: the answer area says **Couldn't get an answer** with `The model is not running.` and offers **Try again**. If nothing answers at `AGNTI_MODEL_URL`, start your local model server; if you change the address, restart the server. If the screen names a refused setting, fix the setting it names and restart.

## 3. Start a £0 research job on Work

Nothing runs a job today. The part that runs jobs is built and is not switched on, so the job you start here is written down and then waits. This step shows where jobs will appear; skip it if you only want what works now.

Open **Work** and press **New job**. With no workshop set up, the sheet first says **Nothing is switched on to run jobs yet.** and that the job will wait. Under that is a list of starters; choose **Research from my notes**. Fill in the blank in the question, for example: "What do my notes say about tomatoes?" Press **Choose notes**, search for "tomatoes", tick the decision you kept in step 1 and press **Done**. A job may read public notes only, so if you are happy for that note to be public, set **These notes are public** to **On**. Press **Start job**.

What you should see: the sheet closes, a toast says **The job is written down and waiting.**, and Work switches to **Running**. Your job card shows **Queued** with the **research** lane, a budget bar reading £0.00 of £0.00 and the line **It is waiting because nothing is switched on to run jobs yet.** A budget of £0 spends nothing, so it does not ask for approval and does not wait under **Needs you**.

Press the job card to open its detail sheet, titled with the job's title. The job stays **Queued**. The sheet shows a card headed **Waiting** with the same line. A workshop is the part that runs jobs, and none is switched on yet, so the job will not start; see [The helper link](/run/helper-link/). The sheet also has a **Steps** section, which says **No steps yet** when there are no steps, and a **Spend** section with a budget bar reading £0.00 of £0.00. The **Steps** section lists any steps newest first, up to 50, with a line for any earlier steps. See [Work](/use/work/).

If it goes wrong: **Start job** leaves the sheet open and shows the reason under the field or in an error at the top of the sheet. The question, at least one note and your word that the notes are public are all needed. The title may be blank. Put right what it names and press **Start job** again.

## 4. Sign in on your phone and add it to the home screen

By default the server listens on the Record machine only and speaks HTTP. The quickest way to open AGNTI from a phone is `./setup phone`, as [Get started](/start/install/) shows. To do it another way, put AGNTI behind your own HTTPS proxy, set `AGNTI_ORIGINS` to that exact `https://` origin and `AGNTI_SECURE=1`, and restart the server. If the proxy does not run on the Record machine, also set `AGNTI_HOST` to an address it can reach. AGNTI does not set up HTTPS, a certificate or your machine's network and firewall settings for you; see [Configuration](/run/configuration/) and the optional settings in [Set up by hand](/run/by-hand/). You can also skip the phone for now and open `http://127.0.0.1:4317` in the browser on the Record machine.

Open the HTTPS address in your phone's browser and sign in with the code from `sign-in-code.txt`; see [Signing in](/use/sign-in/).

What you should see: you land on **Today**, the first tab. On a phone the morning brief is at the top and what needs you is below it. The tabs sit in a bar at the bottom: **Today**, **Chat**, **Projects** and **Work**. If the connection drops, a line at the top of the app says "You're offline. What you see may be out of date.", and says "Back online." when the connection returns.

To add AGNTI to your home screen, open the account sheet with the person button and choose **Put AGNTI on your home screen** when the row shows; it gives the steps for your phone, or an **Install AGNTI** button when the browser offers one. You can also use your browser's own menu: on an iPhone, open AGNTI in Safari, tap the Share button, then choose **Add to Home Screen**; on Android, open AGNTI in Chrome, tap the three-dot menu, then choose **Add to Home screen** (it may say **Install app**). Adding to the home screen is your phone browser's own feature.

Once it is on your home screen, on Android you can share a page or selected text to AGNTI from another app's share sheet; sharing to AGNTI is not yet on iPhone. What you share opens the share screen with the words filled in and the address it came from. Choose **Note**, **Decision**, **Fact** or **Promise**, choose a project, then press **Keep**; a promise needs a **Due day**. **Don't keep** leaves without saving and says **Nothing was kept**. After **Keep**, the screen says what was kept, with **Undo** and **Open item**.

If it goes wrong: the page does not load in the phone's browser. Check the HTTPS proxy, that `AGNTI_ORIGINS` names the exact `https://` address you opened, that the server listens on an address the proxy can reach, and that the Record machine's firewall allows the connection.

## 5. Set up Face ID

Face ID runs in the phone browser and uses the server's HTTPS origin. The app must be served over HTTPS with that origin listed in `AGNTI_ORIGINS`; AGNTI does not set up HTTPS, a certificate or your phone's Face ID for you. See [Configuration](/run/configuration/) and [Approvals](/use/approvals/).

On your phone, open the account sheet with the account button (**Account and theme**, the person icon) in the top bar, choose **This device and sign out**, then choose the row for the device's own sign-in: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, or **Your device's sign-in** anywhere else. It signs you in from then on, and is asked for when you approve a spend.

The set-up sheet has the same title and uses the same name: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, and **your device's sign-in** anywhere else. Give it a name from 1 to 40 characters in **Name for this device** (it starts as **iPhone**, **iPad** or **Mac**), choose the set-up button (**Set up Face ID**, **Set up Touch ID** or **Set up your device's sign-in**), and follow the browser and phone prompt to save it; see [Rules and workers](/use/settings/).

What you should see: after saving, the sheet says **Face ID is set up. It signs you in, and is asked for when you approve a spend.** (with **Touch ID** or **Your device's sign-in** in place of Face ID on other devices) and closes after a second; **Done** closes it at once. From then on, pressing **Approve** on a spend request in **Work** asks for Face ID when this browser can use it and records the answer as coming from a passkey. **Refuse** uses your signed-in session. On a browser that cannot use Face ID, **Approve** also uses your signed-in session. If a browser that can use Face ID has none set up, **Approve** shows an error and leaves the request waiting. Only a job with a budget above £0 asks for approval; start one to see it under **Needs you**. Face ID uses the server's relying party and origin settings; see [Approvals](/use/approvals/).

If it goes wrong: the set-up button is disabled and the sheet says **This browser can't use Face ID. The sign-in code works here, and approvals go through without it.** (with the device's own name in place of Face ID), which means that browser on that phone cannot use that sign-in at all. Or saving fails and the sheet says **Couldn't set up Face ID**, giving the reason, such as **Could not add this Face ID**. The usual cause of a failed save is that the page is not served over HTTPS at an origin listed in `AGNTI_ORIGINS`. Set `AGNTI_ORIGINS` to that exact `https://` origin and `AGNTI_SECURE=1`, restart the server, and try again.

## Not yet

- Running a job on the Workshop machine is **Planned**. The helper link, helper, sandbox and gateway are built but not switched on; the helper's door runs against a stand-in, one research adapter for files the owner supplied is built but not switched on, and other real engines are **Planned**. See [The helper link](/run/helper-link/).

*Checked against the code on the 28th of December 2026.*
