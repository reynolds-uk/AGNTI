---
title: Signing in
description: The sign-in code, sessions, and staying signed in
sidebar:
  order: 1
---

You sign in once on each device, and it stays signed in while you use it. There are three ways in:

| Way | When |
|---|---|
| **Face ID or Touch ID** | Once you have set it up. One press |
| **A short code from another device** | When one of your devices is signed in already |
| **The sign-in code** | The first time, or when nothing else is to hand |

## Sign in another device

On a device that is signed in, open **Account**, then **This device and sign out**, then **Sign in another device**. It shows a code of eight letters and digits. Type it in **Sign-in code** on the other device; capitals and the hyphen do not matter. It works once, for five minutes, and a new one ends the last. It is kept in the server's memory as a hash, so a restart forgets it.

## Where the sign-in code lives

The sign-in code is kept in a file named `sign-in-code.txt` in the data folder. The server reads the file once when it starts. When the file is missing, or holds no letter or digit, it makes a new code (20 letters and digits in four groups of five, separated by hyphens), writes it there, and uses it. The server creates the file readable only by the service's user, and creates the data folder closed to other users. The app never shows this code: the sign-in screen says where to find one.

Never share the code in a chat or put it in a document. Anyone who has it can sign in to your record. If it is ever seen by someone else, stop the server, replace `sign-in-code.txt` with a new code (or delete it so the server makes one), and start the server again. A new code ends every sign-in made with the old one and takes away every Face ID and Touch ID set up here, so each device types the new code once.

## How long a session lasts

A device stays signed in for 60 days after it was last used. Using the app pushes the 60 days on, once a day at most. A device left alone for 60 days has to sign in again.

You sign out a device with **Sign out**, inside **This device and sign out** in the Account sheet. Open the Account sheet with the person button labelled **Account and theme** at the top on a phone, or **Account** in the side bar on a desk. Signing out ends that device's session at once and clears what that browser kept from your record: the conversation, the saved copies shown when you are offline, the last search and recent searches, a draft note and the last project used.

## Staying signed in after a restart

Each sign-in is kept on disk in `sessions.json` in the data folder, so restarting the server does not sign every device out. Only a hash of each session token is stored, never the token itself, and the file is readable only by the service's user. The server loads the file when it starts and drops entries that have expired. The file also holds a mark of the sign-in code it was made with, so a changed code ends them all. When the file is missing, damaged or has no mark, nothing shows which code it belongs to, so the server treats it as a changed code: every device signs in again, every Face ID and Touch ID is taken away, and the server says so in its log. A restart or an update never does this. A [restore](/run/restore/) always does. At most 20 devices are kept signed in: one more signs out the one that was left alone the longest.

## A lost device

In the same sheet, **Sign out the other devices** ends every sign-in but the one you are using, and says how many there were. A short code that is waiting to be used is forgotten too. It does not take away Face ID or Touch ID, which could sign the lost device in again for anybody who can unlock it. So remove that too: under **These devices sign in without a code**, press **Remove** beside the lost one. It will need a code to sign in again. Each row says when it was added and when it was last used.

If a sign-out cannot be written to the disk, the app says so, because the sign-in may come back after a restart.

## Tries per minute

The server allows 5 tries in any minute that are wrong or use a short code from another device. The next one within the same minute is refused with HTTP `429` and the message `too many tries; wait a minute`, until the oldest is a minute old. The count is shared by everybody who can reach the server, so the sign-in code from the data folder works whatever others try: at 16 letters and digits or more it is too long to guess. With a shorter code of your own, every try counts. Face ID and Touch ID have no count, because there is nothing to guess. The count is kept in the server's memory, so restarting the server clears it, and changing the computer's clock does not touch it.

## When the server asks you to sign in again

When the app is opened before the private network is up, it cannot tell whether this device is signed in, and shows the sign-in screen. It asks again every few seconds, and when the network or the page comes back, and lets a signed-in device straight through.

When the server asks you to sign in again, the app goes to the sign-in screen. Where Face ID or Touch ID is set up and this browser can use it, **Use Face ID** comes first, with **Type a code instead** under it. Otherwise it has one **Sign-in code** field, one **Sign in** button, and **Where to find a code**. While a try is in flight the button waits, and the screen announces `Signing in` to screen readers. After a correct code the app returns to the app on the same address.

When something was typed and not kept yet, the sign-in screen says **You were signed out. What you typed is kept here, and is there when you sign in.** This is so for a note, a question in Chat, a correction, a standing job and a change to code. The words are in the memory of the open page alone, never on the device, and are gone when the page is closed or when you press **Sign out** yourself.

## What the sign-in screen says when it fails

When a sign-in try does not work, the screen says why and what to do next. The message is announced to screen readers and the code field keeps focus.

- `That code isn't right. Check it and try again.` The server refused the code. The field is cleared so you can type it again from `sign-in-code.txt`.
- `That didn't work. Try again, or type a code.` The server did not take what Face ID or Touch ID gave it. Putting its prompt away says nothing.
- `Too many tries. Wait a minute, then try again.` 5 wrong tries, or short codes, came in the last minute. Wait a minute, then try again; the code is kept in the field.
- `Can't reach your AGNTI. Check you're on your private network.` The browser did not get an answer from the server: it could not reach it or it took too long. Check that you are on the private network and the Record machine is running, then try again.
- `Sign-in didn't work. Try again.` The server gave some other answer, such as a server error. Try again; if it keeps happening, check the server log on the Record machine.

The **Sign in** button is disabled while the field is empty, while a try is in flight, and while the device is offline. Its reason is `Enter the sign-in code first.`, `Signing in. Wait for this try to finish.` or `You're offline`; the reason shows under the button and is read with it by a screen reader. When the device is offline, the screen says `You're offline. Sign-in can't be tried until you're back online.`, the button gives `You're offline` as the reason, and the screen reader hears `You're offline.`

## Setting up Face ID or Touch ID

Open the account sheet with the person button labelled **Account and theme** at the top on a phone, or **Account** in the side bar on a desk, then choose **This device and sign out** and the row for the device's own sign-in: **Face ID** on iPhone and iPad, **Touch ID** on a Mac, or **Your device's sign-in** anywhere else. The app also offers it once by itself, after a code was typed on a secure (`https`) address. It signs you in and is asked for when you approve a spend. The set-up sheet has the same title and uses the same name in the set-up button (**Set up Face ID**, **Set up Touch ID** or **Set up your device's sign-in**) and in its status lines, such as **Signs you in, and is asked for when you approve a spend.** On Today's **Start here** group, **Set up Face ID or Touch ID** is marked **Optional** and does not count towards the three; it ticks when `GET /api/first-day` reports that a passkey is set up.

While it checks the browser the sheet shows loading rows labelled **Checking this browser**. Give it a name in **Name for this device** (it starts as **iPhone**, **iPad**, **Mac** or what else it is). A name is 1 to 40 characters after trimming spaces; an empty name or one over 40 shows **Enter a name from 1 to 40 characters.** You can keep up to 10 set-ups.

When the browser cannot use the device's sign-in, the sheet shows **Can't use Face ID** (with the device's own name) and says **This browser can't use Face ID. The sign-in code works here, and approvals go through without it.** The set-up button is disabled with the reason **This browser cannot use Face ID.** When offline, the sheet says **You're offline** and **Face ID can't be added until you're back online.**, and the set-up button is disabled with that reason **You're offline**. After a set-up is saved, the screen reader hears **Face ID is set up. It signs you in, and is asked for when you approve a spend.** and the sheet closes after a second; **Done** closes it at once. If saving fails, the sheet is titled **Couldn't set up Face ID**, gives the reason and offers **Try again**.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/sign-in.ts`
- `apps/server/src/http/sessions.ts`
- `apps/server/src/http/passkey-routes.ts`
- `apps/server/src/auth/passkey.ts`
- `apps/server/src/auth/passkeys.ts`
- `apps/server/src/auth/challenges.ts`
- `apps/server/src/auth/cbor.ts`
- `apps/web/src/signed-out.ts`
- `apps/web/src/typed-words.ts`
- `apps/web/src/screens/SignIn.tsx`
- `apps/web/src/sign-in-model.ts`
- `apps/web/src/App.tsx`
- `apps/web/src/passkey-setup.tsx`
- `apps/web/src/passkey-api.ts`
- `apps/web/src/passkey-offer.ts`
- `apps/web/src/device-sheet.tsx`
- `apps/web/src/device-words.ts`

*Checked against the code on the 29th of December 2026.*
