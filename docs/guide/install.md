# Install

You need:

- a Mac or a Linux computer that stays on;
- git, and [Node](https://nodejs.org) 22.18 or newer.

Open Terminal and run these two lines:

```
git clone https://github.com/reynolds-uk/AGNTI ~/agnti
~/agnti/setup
```

On a Mac without git, the first line offers to install it. Say yes, wait until it has finished, and run both lines again.

On a Mac, keep the folder out of Documents, Desktop and Downloads. macOS stops background programs from running there.

## What the second line does

It takes a few minutes the first time and never asks for your password.

1. It builds the app from the code you fetched.
2. It makes a private folder for your notes, `~/.agnti-data`.
3. It starts AGNTI, and has it start again whenever you sign in to the computer. On a Linux server it also asks for it to go on after you sign out, and tells you if you have to say so yourself.
4. On a Mac, it starts the part that can use an AI plan you already pay for.
5. It opens AGNTI in your browser and puts your sign-in code on the clipboard.

If something is in the way, it stops and says what to do. You can run it again safely.

## Sign in

Paste the code into the sign-in page. Anyone who has the code can open your notes, so paste it nowhere else. To get it again, run `~/agnti/setup code`.

After that you can sign in with Face ID, Touch ID or a passkey: AGNTI offers it once you are in.

## Look first, with made-up notes

```
cd ~/agnti
npm ci
npm run build:web
node tools/try-it.mjs
```

This opens a copy with a made-up owner and made-up projects. It keeps nothing.

Next: [Your first day](first-day.md).
