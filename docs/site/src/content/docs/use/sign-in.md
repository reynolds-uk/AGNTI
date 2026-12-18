---
title: Signing in
description: The sign-in code, sessions, and staying signed in
sidebar:
  order: 1
---

AGNTI is behind a session sign-in. You type one code to sign in, and each device that signs in gets its own session.

## Where the sign-in code lives

The sign-in code is a file named `sign-in-code.txt` in the data folder. When the file is missing, the server makes a new code and writes it there for you. The file is readable only by the service's user, and the data folder is closed to other users.

Never share the code in a chat or put it in a document. Anyone who has it can sign in to your record. If it is ever seen by someone else, replace the file with a new code and restart the server.

## How long a session lasts

A session lasts 12 hours from sign-in. After that the server treats the device as signed out and you type the code again. Signing out ends the session on that device at once.

## Staying signed in after a restart

Each sign-in is kept on disk in `sessions.json` in the data folder, so restarting the server does not sign every device out. Only a hash of each session token is stored, never the token itself, and the file is readable only by the service's user. The server loads the file when it starts and drops entries that have expired. The 20 most recent sign-ins are kept; older ones must sign in again.

## Tries per minute

The server allows 5 sign-in tries a minute. After that it refuses further tries until the minute has passed. This slows down anyone guessing at the code.

## When the server asks you to sign in again

When the server asks you to sign in again, the app goes to the sign-in screen. Type the code from `sign-in-code.txt` there. The screen has one field for the code; after a correct code the app returns to what you were doing.

## Setting up Face ID

To set up Face ID for approvals, open the account sheet on your phone with the account button in the top bar, then choose **Face ID for approvals**. Give this phone a name from 1 to 40 characters and choose **Set up Face ID**. If the browser cannot use Face ID, the button is disabled and says why.

## Where this is in the code

- `apps/server/src/http/server.ts`
- `apps/server/src/http/sessions.ts`
- `apps/web/src/signed-out.ts`
- `apps/web/src/screens/SignIn.tsx`
- `apps/web/src/App.tsx`
- `apps/web/src/passkey-setup.tsx`
- `apps/web/src/passkey-api.ts`

<!-- checked against the code: 17th December -->
