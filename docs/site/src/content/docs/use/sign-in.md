---
title: Signing in
description: The sign-in code, sessions, and staying signed in
sidebar:
  order: 1
---

AGNTI is behind a session sign-in. You type one code to sign in, and each device that signs in gets its own session.

## Where the sign-in code lives

The sign-in code is kept in a file named `sign-in-code.txt` in the data folder. The server reads the file once when it starts, and when the file is missing it makes a new code and writes it there. The server creates the file readable only by the service's user, and creates the data folder closed to other users. The app never shows the code: the sign-in screen only tells you to read it from the file.

Never share the code in a chat or put it in a document. Anyone who has it can sign in to your record. If it is ever seen by someone else, stop the server, replace `sign-in-code.txt` with a new code (or delete it so the server makes one), remove `sessions.json` to end any sessions already made with the old code, and start the server again.

## How long a session lasts

A session lasts 12 hours from sign-in, and using the app does not extend it. After that the server treats the device as signed out and you type the code again.

You sign out a device with **Sign out**, in the side bar on a desk or in the account sheet on a phone. Signing out ends that device's session at once and clears the conversation kept in that browser.

## Staying signed in after a restart

Each sign-in is kept on disk in `sessions.json` in the data folder, so restarting the server does not sign every device out. Only a hash of each session token is stored, never the token itself, and the file is readable only by the service's user. The server loads the file when it starts and drops entries that have expired. At most the 20 sessions that expire last are written to the file; any older session is dropped from the file, so after a restart it must sign in again.

## Signing out everywhere

There is no **Sign out everywhere** button in the app and no server route for it. **Sign out** ends only the session on the device you are using. To end every session at once, stop the server, remove `sessions.json` from the data folder, and start the server again; every device must then sign in with the code. Replacing the code and restarting only stops new sign-ins with the old code; it does not end sessions that already exist.

## Tries per minute

The server allows 5 sign-in tries in any minute, counting right and wrong tries alike. A 6th try within the same minute is refused with HTTP `429` and the message `too many tries; wait a minute`, and further tries are refused until the oldest try is a minute old. This slows down anyone guessing at the code. The count is kept in the server's memory, so restarting the server clears it.

## When the server asks you to sign in again

When the server asks you to sign in again, the app goes to the sign-in screen. Type the code from `sign-in-code.txt` there. The screen has one **Sign-in code** field and one **Sign in** button. While a try is in flight the button waits, and the screen announces `Signing in` to screen readers. After a correct code the app returns to what you were doing.

## What the sign-in screen says when it fails

When a sign-in try does not work, the screen says why and what to do next. The message is announced to screen readers and the code field keeps focus.

- `That code isn't right. Check it and try again.` The server refused the code. The field is cleared so you can type it again from `sign-in-code.txt`.
- `Too many tries. Wait a minute, then try again.` The server refused the try because 5 tries happened in the last minute. Wait a minute, then try again; the code is kept in the field.
- `Can't reach your AGNTI. Check you're on your private network.` The browser could not reach the server. Check that you are on the private network and the Record machine is running, then try again.
- `Sign-in didn't work. Try again.` The server gave some other answer, such as a server error. Try again; if it keeps happening, check the server log on the Record machine.

The **Sign in** button is disabled while the field is empty, while a try is in flight, and while the device is offline. Its reason is `Enter the sign-in code first.`, `Signing in. Wait for this try to finish.` or `You're offline`; hover a disabled button, or use a screen reader, to hear it. When the device is offline, the screen says `You're offline. Sign-in can't be tried until you're back online.`, the button gives `You're offline` as the reason, and the screen reader hears `You're offline.`

## Setting up Face ID or Touch ID

Open the account sheet with the person button labelled **Account and theme** at the top on a phone, or **Account** in the side bar on a desk, then choose **Face ID for approvals**. The sheet is titled for the device's own sign-in: **Face ID for approvals** on iPhone and iPad, **Touch ID for approvals** on a Mac, and **Your device's sign-in for approvals** anywhere else. It uses the same name in the set-up button (**Set up Face ID**, **Set up Touch ID** or **Set up your device's sign-in**) and in its status lines, such as **Approving a spend will ask for Face ID on this phone.** and **Face ID is set up. Approving a spend on this phone will ask for it.**

Give this phone a name in **Name for this phone** (it starts as **This phone**). A name is 1 to 40 characters after trimming spaces; an empty name or one over 40 shows **Enter a name from 1 to 40 characters.** You can keep up to 10 set-ups. When the browser cannot use the device's sign-in, the sheet shows **Can't use Face ID** (with the device's own name) and says approvals there go through without it; the set-up button is disabled with the reason **This browser cannot use Face ID.** When offline, the sheet says **You're offline** and the set-up button is disabled with that reason. After a set-up is saved, the sheet says it is set up and closes; **Done** also closes it.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/sessions.ts`
- `apps/server/src/auth/passkey.ts`
- `apps/server/src/auth/passkeys.ts`
- `apps/server/src/auth/challenges.ts`
- `apps/server/src/auth/cbor.ts`
- `apps/web/src/signed-out.ts`
- `apps/web/src/screens/SignIn.tsx`
- `apps/web/src/sign-in-model.ts`
- `apps/web/src/App.tsx`
- `apps/web/src/passkey-setup.tsx`
- `apps/web/src/passkey-api.ts`
- `apps/web/src/device-words.ts`

*Checked against the code on the 24th of December 2026.*
